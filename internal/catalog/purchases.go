package catalog

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
)

const purchaseColumns = "p.id, p.name, p.query, p.destination, p.quantity, p.unit, p.created_at, p.updated_at, COALESCE((SELECT j.status FROM purchase_dispatch_jobs j WHERE j.owner_key=p.owner_key AND j.purchase_id=p.id), '')"

func (p *Purchase) scanFields() []any {
	return []any{&p.ID, &p.Name, &p.Query, &p.Destination, &p.Quantity, &p.Unit, &p.CreatedAt, &p.UpdatedAt, &p.DispatchStatus}
}

func (s Store) ListPurchases(ctx context.Context, owner string) ([]Purchase, error) {
	rows, err := s.Pool.Query(ctx, `SELECT `+purchaseColumns+`,
		(SELECT count(*) FROM purchase_candidates c WHERE c.owner_key = p.owner_key AND c.purchase_id = p.id)
		FROM purchases p WHERE p.owner_key = $1 ORDER BY p.updated_at DESC, p.id`, owner)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (Purchase, error) {
		var p Purchase
		err := row.Scan(append(p.scanFields(), &p.CandidateCount)...)
		return p, err
	})
}

func readPurchase(ctx context.Context, tx pgx.Tx, owner, id string, lock bool) (Purchase, error) {
	query := "SELECT " + purchaseColumns + " FROM purchases p WHERE p.owner_key = $1 AND p.id = $2"
	if lock {
		query += " FOR UPDATE"
	}
	var p Purchase
	err := tx.QueryRow(ctx, query, owner, id).Scan(p.scanFields()...)
	return p, err
}

const candidateColumns = "supplier_snapshot, offer_snapshot, status, note, version"

func readCandidate(row pgx.Row, purchase Purchase) (Candidate, error) {
	c := Candidate{Quantity: purchase.Quantity, Unit: purchase.Unit, Destination: purchase.Destination}
	err := row.Scan(&c.Supplier, &c.Offer, &c.Status, &c.Note, &c.Version)
	return c, err
}

func purchaseDetail(ctx context.Context, tx pgx.Tx, owner string, p Purchase) (PurchaseDetail, error) {
	rows, err := tx.Query(ctx, "SELECT "+candidateColumns+` FROM purchase_candidates
		WHERE owner_key = $1 AND purchase_id = $2 ORDER BY supplier_id`, owner, p.ID)
	if err != nil {
		return PurchaseDetail{}, err
	}
	candidates, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Candidate, error) {
		return readCandidate(row, p)
	})
	p.CandidateCount = int64(len(candidates))
	return PurchaseDetail{Purchase: p, Candidates: candidates}, err
}

func (s Store) GetPurchase(ctx context.Context, owner, id string) (PurchaseDetail, error) {
	var detail PurchaseDetail
	err := pgx.BeginTxFunc(ctx, s.Pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		p, err := readPurchase(ctx, tx, owner, id, false)
		if err != nil {
			return err
		}
		detail, err = purchaseDetail(ctx, tx, owner, p)
		return err
	})
	return detail, err
}

func (s Store) CreatePurchase(ctx context.Context, owner string, input PurchaseInput) (PurchaseDetail, error) {
	var detail PurchaseDetail
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		result, err := tx.Exec(ctx, `INSERT INTO purchases (owner_key, id, name, query, destination, quantity, unit)
			VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (owner_key,id) DO NOTHING`,
			owner, input.ID, input.Name, input.Query, input.Destination, input.Quantity, input.Unit)
		if err != nil {
			return err
		}
		p, err := readPurchase(ctx, tx, owner, input.ID, true)
		if err != nil {
			return err
		}
		// A repeated create returns the current purchase, even if its first offer was later removed.
		if result.RowsAffected() == 1 && input.OfferID != "" {
			if _, err := saveOffer(ctx, tx, owner, p, "", input.OfferID); err != nil {
				return err
			}
		}
		detail, err = purchaseDetail(ctx, tx, owner, p)
		return err
	})
	return detail, err
}

var ErrRepeatIDConflict = errors.New("purchase ID already used by another operation")

// Copy the header and candidate snapshots in one statement. Even a concurrent catalog
// import or candidate edit cannot mix snapshots. Contact state and dispatch start anew.
func (s Store) RepeatPurchase(ctx context.Context, owner, sourceID, targetID string) (bool, error) {
	var created bool
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `WITH draft AS (
			INSERT INTO purchases (owner_key,id,repeat_source_id,name,query,destination,quantity,unit,candidate_revision)
			SELECT owner_key,$3,id,left(regexp_replace(name, ' · повтор$', ''), 120 - length(' · повтор')) || ' · повтор',
				query,destination,quantity,unit,1
			FROM purchases WHERE owner_key=$1 AND id=$2
			ON CONFLICT (owner_key,id) DO NOTHING RETURNING owner_key,id,repeat_source_id
		), candidates AS (
			INSERT INTO purchase_candidates (owner_key,purchase_id,supplier_id,supplier_snapshot,offer_snapshot)
			SELECT d.owner_key,d.id,c.supplier_id,c.supplier_snapshot,c.offer_snapshot FROM draft d
			JOIN purchase_candidates c ON c.owner_key=d.owner_key AND c.purchase_id=d.repeat_source_id
		)
		SELECT EXISTS (SELECT FROM draft)`, owner, sourceID, targetID).Scan(&created)
		if err != nil || created {
			return err
		}
		// A fresh statement sees the winner of a concurrent insert with the same target ID.
		var sameSource bool
		err = tx.QueryRow(ctx, `SELECT repeat_source_id IS NOT DISTINCT FROM $3::uuid
			FROM purchases WHERE owner_key=$1 AND id=$2`, owner, targetID, sourceID).Scan(&sameSource)
		if err != nil {
			return err
		}
		if !sameSource {
			return ErrRepeatIDConflict
		}
		return nil
	})
	return created && err == nil, err
}

// Allocate edit versions within this purchase. A removed and re-added supplier must
// reject edits made against its former candidate, including edits from another tab.
const nextRevision = `WITH revision AS (
	UPDATE purchases SET candidate_revision = candidate_revision + 1
	WHERE owner_key = $1 AND id = $2 RETURNING candidate_revision
) `

// Read the supplier and its offer from the same catalog snapshot, including terms and price tiers.
func saveOffer(ctx context.Context, tx pgx.Tx, owner string, p Purchase, supplierID, offerID string) (Candidate, error) {
	var offer Offer
	var supplier Supplier
	err := tx.QueryRow(ctx, "SELECT "+offerColumns+", "+supplierColumns+`
		FROM offers o JOIN suppliers s ON s.id = o.supplier_id
		WHERE o.id = $1 AND ($2 = '' OR s.id = $2)`, offerID, supplierID).
		Scan(append(offer.scanFields(), supplier.scanFields()...)...)
	if err != nil {
		return Candidate{}, err
	}
	return readCandidate(tx.QueryRow(ctx, nextRevision+`INSERT INTO purchase_candidates
		(owner_key, purchase_id, supplier_id, supplier_snapshot, offer_snapshot, version)
		SELECT $1,$2,$3,$4,$5, candidate_revision FROM revision
		ON CONFLICT (owner_key,purchase_id,supplier_id) DO UPDATE SET
			supplier_snapshot = excluded.supplier_snapshot, offer_snapshot = excluded.offer_snapshot,
			version = excluded.version
		RETURNING `+candidateColumns, owner, p.ID, supplier.ID, supplier, offer), p)
}

// Candidate mutations lock the parent first so concurrent changes and the list timestamp commit together.
func (s Store) changeCandidates(ctx context.Context, owner, id string, change func(pgx.Tx, Purchase) (bool, error)) error {
	return pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		p, err := readPurchase(ctx, tx, owner, id, true)
		if err != nil {
			return err
		}
		changed, err := change(tx, p)
		if err != nil || !changed {
			return err
		}
		_, err = tx.Exec(ctx, "UPDATE purchases SET updated_at = clock_timestamp() WHERE owner_key = $1 AND id = $2", owner, id)
		return err
	})
}

func fetchCandidate(ctx context.Context, tx pgx.Tx, owner string, p Purchase, supplierID string) (Candidate, error) {
	return readCandidate(tx.QueryRow(ctx, "SELECT "+candidateColumns+` FROM purchase_candidates
		WHERE owner_key = $1 AND purchase_id = $2 AND supplier_id = $3`, owner, p.ID, supplierID), p)
}

func (s Store) PutCandidate(ctx context.Context, owner, id, supplierID, offerID string) (Candidate, error) {
	var candidate Candidate
	err := s.changeCandidates(ctx, owner, id, func(tx pgx.Tx, p Purchase) (bool, error) {
		if supplierID == "" {
			return false, pgx.ErrNoRows
		}
		existing, err := fetchCandidate(ctx, tx, owner, p, supplierID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return false, err
		}
		if err == nil && existing.Offer.ID == offerID {
			candidate = existing
			return false, nil
		}
		candidate, err = saveOffer(ctx, tx, owner, p, supplierID, offerID)
		return true, err
	})
	return candidate, err
}

func (s Store) UpdateCandidate(ctx context.Context, owner, id, supplierID string, patch CandidatePatch) (Candidate, error) {
	var candidate Candidate
	err := s.changeCandidates(ctx, owner, id, func(tx pgx.Tx, p Purchase) (bool, error) {
		existing, err := fetchCandidate(ctx, tx, owner, p, supplierID)
		if err != nil {
			return false, err
		}
		if existing.Version != patch.Version {
			return false, ErrCandidateConflict
		}
		if (patch.Status == nil || *patch.Status == existing.Status) && (patch.Note == nil || *patch.Note == existing.Note) {
			candidate = existing
			return false, nil
		}
		candidate, err = readCandidate(tx.QueryRow(ctx, nextRevision+`UPDATE purchase_candidates
			SET status = coalesce($4, status), note = coalesce($5, note), version = (SELECT candidate_revision FROM revision)
			WHERE owner_key = $1 AND purchase_id = $2 AND supplier_id = $3
			RETURNING `+candidateColumns, owner, id, supplierID, patch.Status, patch.Note), p)
		return true, err
	})
	return candidate, err
}

func (s Store) DeleteCandidate(ctx context.Context, owner, id, supplierID string) error {
	return s.changeCandidates(ctx, owner, id, func(tx pgx.Tx, _ Purchase) (bool, error) {
		result, err := tx.Exec(ctx, `DELETE FROM purchase_candidates
			WHERE owner_key = $1 AND purchase_id = $2 AND supplier_id = $3`, owner, id, supplierID)
		if err == nil && result.RowsAffected() == 0 {
			return false, pgx.ErrNoRows
		}
		return true, err
	})
}

func (s Store) DeletePurchase(ctx context.Context, owner, id string) error {
	result, err := s.Pool.Exec(ctx, "DELETE FROM purchases WHERE owner_key = $1 AND id = $2", owner, id)
	if err == nil && result.RowsAffected() == 0 {
		return pgx.ErrNoRows
	}
	return err
}
