package catalog

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
)

// A fresh installation has no legacy key. Only read an existing key during recovery.
func (s Store) LegacyPurchaseKey(ctx context.Context) ([]byte, error) {
	var key []byte
	err := s.Pool.QueryRow(ctx, "SELECT secret FROM buyer_signing_key WHERE singleton").Scan(&key)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return key, err
}

// Copy one session's purchases into its browser exactly once. Keep the originals
// for other previously signed-in devices, which each get their own editable copy.
func (s Store) RecoverBrowserPurchases(ctx context.Context, buyerID, sessionID, owner string) (bool, error) {
	var recovered bool
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		var previous *string
		err := tx.QueryRow(ctx, `SELECT imported_purchase_owner FROM buyer_sessions
			WHERE id=$1 AND account_id=$2 AND expires_at>now() FOR UPDATE`, sessionID, buyerID).Scan(&previous)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if previous != nil {
			recovered = *previous == owner
			return nil
		}

		// Read both parent and candidate rows in one statement's snapshot. If a
		// local purchase uses the same client UUID, keep both under different IDs.
		_, err = tx.Exec(ctx, `WITH copies AS MATERIALIZED (
			SELECT p.*, CASE WHEN EXISTS (SELECT FROM purchases g WHERE g.owner_key=$2 AND g.id=p.id)
				THEN gen_random_uuid() ELSE p.id END AS new_id
			FROM purchases p WHERE p.owner_key=$1
		), inserted AS (
			INSERT INTO purchases (owner_key,id,name,query,destination,quantity,unit,created_at,updated_at,candidate_revision)
			SELECT $2,new_id,name,query,destination,quantity,unit,created_at,updated_at,candidate_revision FROM copies RETURNING id
		)
		INSERT INTO purchase_candidates (owner_key,purchase_id,supplier_id,supplier_snapshot,offer_snapshot,status,note,version)
		SELECT $2,c.new_id,i.supplier_id,i.supplier_snapshot,i.offer_snapshot,i.status,i.note,i.version
		FROM copies c JOIN inserted ON inserted.id=c.new_id
		JOIN purchase_candidates i ON i.owner_key=c.owner_key AND i.purchase_id=c.id`, "buyer:"+buyerID, owner)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "UPDATE buyer_sessions SET imported_purchase_owner=$2 WHERE id=$1", sessionID, owner)
		recovered = err == nil
		return err
	})
	return recovered, err
}
