package catalog

import (
	"context"
	"crypto/rand"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type Buyer struct {
	ID    string `json:"id"`
	Email string `json:"email"`
	City  string `json:"city"`
}

type SavedSearch struct {
	Query       string    `json:"query"`
	Category    string    `json:"category"`
	Destination string    `json:"destination"`
	Quantity    int64     `json:"quantity"`
	Unit        string    `json:"unit"`
	OfferUnit   string    `json:"offerUnit"`
	CreatedAt   time.Time `json:"createdAt"`
}

var ErrEmailTaken = errors.New("email already registered")

// Persist a random key in the same database as the accounts and sessions.
func (s Store) SigningKey(ctx context.Context) ([]byte, error) {
	secret := make([]byte, 32)
	rand.Read(secret)
	if _, err := s.Pool.Exec(ctx, "INSERT INTO buyer_signing_key VALUES (true, $1) ON CONFLICT DO NOTHING", secret); err != nil {
		return nil, err
	}
	err := s.Pool.QueryRow(ctx, "SELECT secret FROM buyer_signing_key WHERE singleton").Scan(&secret)
	return secret, err
}

func (s Store) LoginRecord(ctx context.Context, email string) (Buyer, []byte, error) {
	var b Buyer
	var hash []byte
	err := s.Pool.QueryRow(ctx, "SELECT id, email, city, password_hash FROM buyer_accounts WHERE email=$1", email).
		Scan(&b.ID, &b.Email, &b.City, &hash)
	return b, hash, err
}

// Insert the first session and its account together so a failed signup can be retried.
func (s Store) RegisterBuyer(ctx context.Context, email, city string, hash []byte, sessionID string, expires time.Time) (Buyer, error) {
	var buyer Buyer
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, "INSERT INTO buyer_accounts(email,city,password_hash) VALUES ($1,$2,$3) RETURNING id,email,city", email, city, hash).
			Scan(&buyer.ID, &buyer.Email, &buyer.City)
		var unique *pgconn.PgError
		if errors.As(err, &unique) && unique.Code == "23505" && unique.ConstraintName == "buyer_accounts_email_key" {
			return ErrEmailTaken
		}
		if err != nil {
			return err
		}
		return addSession(ctx, tx, buyer.ID, sessionID, expires)
	})
	return buyer, err
}

func addSession(ctx context.Context, tx pgx.Tx, accountID, sessionID string, expires time.Time) error {
	if _, err := tx.Exec(ctx, "DELETE FROM buyer_sessions WHERE expires_at <= now()"); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, "INSERT INTO buyer_sessions(id,account_id,expires_at) VALUES ($1,$2,$3)", sessionID, accountID, expires)
	return err
}

func (s Store) StartSession(ctx context.Context, accountID, sessionID string, expires time.Time) error {
	return pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error { return addSession(ctx, tx, accountID, sessionID, expires) })
}

func (s Store) SessionBuyer(ctx context.Context, accountID, sessionID string) (Buyer, error) {
	var b Buyer
	err := s.Pool.QueryRow(ctx, `SELECT a.id,a.email,a.city FROM buyer_accounts a JOIN buyer_sessions s ON a.id=s.account_id
		WHERE a.id=$1 AND s.id=$2 AND s.expires_at>now()`, accountID, sessionID).Scan(&b.ID, &b.Email, &b.City)
	return b, err
}

func (s Store) EndSession(ctx context.Context, accountID, sessionID string) error {
	_, err := s.Pool.Exec(ctx, "DELETE FROM buyer_sessions WHERE id=$1 AND account_id=$2", sessionID, accountID)
	return err
}

func (s Store) SetBuyerCity(ctx context.Context, accountID, city string) (Buyer, error) {
	var b Buyer
	err := s.Pool.QueryRow(ctx, "UPDATE buyer_accounts SET city=$2 WHERE id=$1 RETURNING id,email,city", accountID, city).Scan(&b.ID, &b.Email, &b.City)
	return b, err
}

func (s Store) BuyerHistory(ctx context.Context, accountID string) ([]SavedSearch, error) {
	rows, err := s.Pool.Query(ctx, `SELECT query,category,destination,quantity,unit,offer_unit,created_at FROM buyer_searches WHERE account_id=$1
		ORDER BY created_at DESC,query,category,destination,quantity,unit,offer_unit`, accountID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (SavedSearch, error) {
		var search SavedSearch
		err := row.Scan(&search.Query, &search.Category, &search.Destination, &search.Quantity, &search.Unit, &search.OfferUnit, &search.CreatedAt)
		return search, err
	})
}

func (s Store) SaveBuyerSearch(ctx context.Context, accountID string, item SavedSearch) error {
	return pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		// Serialize changes for this account so concurrent tabs cannot exceed the limit.
		if _, err := tx.Exec(ctx, "SELECT id FROM buyer_accounts WHERE id=$1 FOR UPDATE", accountID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO buyer_searches(account_id,query,category,destination,quantity,unit,offer_unit)
			VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (account_id,query,category,destination,quantity,unit,offer_unit)
			DO UPDATE SET created_at=clock_timestamp()`, accountID, item.Query, item.Category, item.Destination, item.Quantity, item.Unit, item.OfferUnit); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `DELETE FROM buyer_searches WHERE account_id=$1 AND (query,category,destination,quantity,unit,offer_unit) IN
			(SELECT query,category,destination,quantity,unit,offer_unit FROM buyer_searches WHERE account_id=$1
			 ORDER BY created_at DESC,query,category,destination,quantity,unit,offer_unit OFFSET 20)`, accountID)
		return err
	})
}

func BuyerOwner(accountID string) string { return "buyer:" + accountID }

// One update transfers the purchases and their candidate snapshots. Preserve even
// client-chosen purchase IDs that already exist in the destination account.
func (s Store) ClaimPurchases(ctx context.Context, accountID, guest string) error {
	return pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT id FROM buyer_accounts WHERE id=$1 FOR UPDATE", accountID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `UPDATE purchases g SET owner_key=$2, id=CASE WHEN EXISTS
			(SELECT FROM purchases a WHERE a.owner_key=$2 AND a.id=g.id) THEN gen_random_uuid() ELSE g.id END
			WHERE g.owner_key=$1`, guest, BuyerOwner(accountID))
		return err
	})
}
