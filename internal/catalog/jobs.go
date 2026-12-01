package catalog

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

type DispatchJob struct {
	ID          string     `json:"id"`
	SupplierID  string     `json:"supplierId"`
	Text        string     `json:"text"`
	Status      string     `json:"status"`
	QueuedAt    time.Time  `json:"queuedAt"`
	StartedAt   *time.Time `json:"startedAt,omitempty"`
	CompletedAt *time.Time `json:"completedAt,omitempty"`
}

const dispatchColumns = `id,supplier_id,request_text,status,queued_at,started_at,completed_at`
const lookupDispatch = `SELECT ` + dispatchColumns + ` FROM purchase_dispatch_jobs WHERE owner_key=$1 AND purchase_id=$2`

func scanDispatch(row pgx.Row) (*DispatchJob, error) {
	var j DispatchJob
	if err := row.Scan(&j.ID, &j.SupplierID, &j.Text, &j.Status, &j.QueuedAt, &j.StartedAt, &j.CompletedAt); err != nil {
		return nil, err
	}
	return &j, nil
}

func (s Store) GetDispatch(ctx context.Context, owner, id string) (*DispatchJob, error) {
	job, err := scanDispatch(s.Pool.QueryRow(ctx, lookupDispatch, owner, id))
	if !errors.Is(err, pgx.ErrNoRows) {
		return job, err
	}
	// Distinguish an unsent purchase from an unknown purchase or a different browser.
	var exists bool
	err = s.Pool.QueryRow(ctx, `SELECT true FROM purchases WHERE owner_key=$1 AND id=$2`, owner, id).Scan(&exists)
	return nil, err
}

func (s Store) QueueDispatch(ctx context.Context, owner, id, supplierID, requestText string) (*DispatchJob, error) {
	var job *DispatchJob
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		// Candidate removal/replacement takes this same lock. Once queued, the request snapshot is immutable.
		if _, err := readPurchase(ctx, tx, owner, id, true); err != nil {
			return err
		}
		var err error
		job, err = scanDispatch(tx.QueryRow(ctx, lookupDispatch, owner, id))
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		job, err = scanDispatch(tx.QueryRow(ctx, `INSERT INTO purchase_dispatch_jobs(owner_key,purchase_id,supplier_id,request_text)
            SELECT owner_key,purchase_id,supplier_id,$4 FROM purchase_candidates WHERE owner_key=$1 AND purchase_id=$2 AND supplier_id=$3
            RETURNING `+dispatchColumns, owner, id, supplierID, requestText))
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE purchases SET updated_at=clock_timestamp() WHERE owner_key=$1 AND id=$2`, owner, id)
		return err
	})
	if err != nil {
		return nil, err
	}
	return job, nil
}

// PublishDispatch confirms the durable broker message before recording publication. A crash
// between those writes can redeliver the ID; processing and completion are idempotent.
func (s Store) PublishDispatch(ctx context.Context, publish func(context.Context, string) error) (bool, error) {
	sent := false
	err := pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `SELECT id FROM purchase_dispatch_jobs WHERE status <> 'completed'
            AND (published_at IS NULL OR published_at < now() - interval '5 minutes')
            ORDER BY published_at NULLS FIRST,queued_at LIMIT 1 FOR UPDATE SKIP LOCKED`).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if err := publish(ctx, id); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE purchase_dispatch_jobs SET published_at=clock_timestamp() WHERE id=$1`, id)
		sent = err == nil
		return err
	})
	if err != nil {
		return false, err
	}
	return sent, nil
}

// A redelivered processing job resumes its original demo timer. Deleted/completed jobs need no work.
func (s Store) StartDispatch(ctx context.Context, id string) (time.Time, error) {
	var started time.Time
	err := s.Pool.QueryRow(ctx, `UPDATE purchase_dispatch_jobs SET status='processing',started_at=COALESCE(started_at,clock_timestamp())
        WHERE id=$1 AND status <> 'completed' RETURNING started_at`, id).Scan(&started)
	if errors.Is(err, pgx.ErrNoRows) {
		return time.Time{}, nil
	}
	return started, err
}

func (s Store) CompleteDispatch(ctx context.Context, id string) error {
	_, err := s.Pool.Exec(ctx, `UPDATE purchase_dispatch_jobs SET status='completed',completed_at=clock_timestamp() WHERE id=$1 AND status='processing'`, id)
	return err
}
