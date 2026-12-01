package catalog

import (
	"context"
	"errors"
	"reflect"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Give a real Store its own SQL session so the observer can identify its locks.
func testSession(t *testing.T, ctx context.Context, store Store) (Store, uint32) {
	t.Helper()
	cfg := store.Pool.Config()
	cfg.MaxConns = 1
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	var pid uint32
	if err := pool.QueryRow(ctx, "SELECT pg_backend_pid()").Scan(&pid); err != nil {
		t.Fatal(err)
	}
	return Store{Pool: pool}, pid
}

// Advance the test only when PostgreSQL itself confirms the intended interleaving.
func waitForBlock(t *testing.T, ctx context.Context, observer Store, waiter, blocker uint32) {
	t.Helper()
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	ticker := time.NewTicker(5 * time.Millisecond)
	defer ticker.Stop()
	for {
		var blocked bool
		if err := observer.Pool.QueryRow(ctx, "SELECT $1::integer = ANY(pg_blocking_pids($2))", blocker, waiter).Scan(&blocked); err != nil {
			t.Fatalf("session %d waiting for %d: %v", waiter, blocker, err)
		}
		if blocked {
			return
		}
		select {
		case <-ctx.Done():
			t.Fatalf("session %d did not block on %d: %v", waiter, blocker, ctx.Err())
		case <-ticker.C:
		}
	}
}

func TestConcurrentImportsKeepCompleteNewestSnapshot(t *testing.T) {
	for _, outcome := range []string{"commit", "cancel"} {
		t.Run(outcome, func(t *testing.T) {
			ctx, store, data := purchaseFixture(t)
			filter := Filter{SupplierID: data.Supplier.ID}
			before, err := store.SearchWithSuppliers(ctx, filter)
			if err != nil || len(before) != 2 {
				t.Fatalf("seed snapshot: %+v, %v", before, err)
			}
			makeSnapshot := func(name string, age time.Duration) ImportData {
				supplier, offer := data.Supplier, data.Offers[0]
				supplier.Name, offer.ID = name, name
				supplier.CheckedAt = supplier.CheckedAt.Add(age)
				offer.CheckedAt = supplier.CheckedAt
				return ImportData{supplier, []Offer{offer}}
			}
			newer := makeSnapshot("newer", 2*time.Hour)
			older := makeSnapshot("older", time.Hour)
			first, firstPID := testSession(t, ctx, store)
			second, secondPID := testSession(t, ctx, store)

			// Stop the first import at deletion, after it has already upserted the supplier and new offer.
			lock, err := store.Pool.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = lock.Rollback(ctx) }()
			if _, err := lock.Exec(ctx, "SELECT id FROM offers WHERE id = $1 FOR UPDATE", data.Offers[0].ID); err != nil {
				t.Fatal(err)
			}
			writeCtx, cancel := context.WithCancel(ctx)
			defer cancel()
			firstResult, secondResult := make(chan error, 1), make(chan error, 1)
			go func() { firstResult <- first.Import(writeCtx, newer) }()
			waitForBlock(t, ctx, store, firstPID, lock.Conn().PgConn().PID())
			go func() { secondResult <- second.Import(ctx, older) }()
			waitForBlock(t, ctx, store, secondPID, firstPID)
			during, err := store.SearchWithSuppliers(ctx, filter)
			if err != nil || !reflect.DeepEqual(during, before) {
				t.Fatalf("reader saw unfinished snapshot: %+v, %v", during, err)
			}

			winner := newer
			if outcome == "cancel" {
				cancel()
				if err := <-firstResult; !errors.Is(err, context.Canceled) {
					t.Fatalf("interrupted import: %v", err)
				}
				winner = older
			}
			if err := lock.Rollback(ctx); err != nil {
				t.Fatal(err)
			}
			if outcome == "commit" {
				if err := <-firstResult; err != nil {
					t.Fatal(err)
				}
			}
			if err := <-secondResult; err != nil {
				t.Fatal(err)
			}
			rows, err := store.SearchWithSuppliers(ctx, filter)
			if err != nil || len(rows) != 1 || rows[0].Offer.ID != winner.Offers[0].ID ||
				rows[0].Supplier.Name != winner.Supplier.Name || !rows[0].Supplier.CheckedAt.Equal(winner.Supplier.CheckedAt) ||
				!rows[0].Offer.CheckedAt.Equal(winner.Offers[0].CheckedAt) {
				t.Fatalf("incorrect committed snapshot: %+v, %v", rows, err)
			}
		})
	}
}

func TestConcurrentPurchaseReadUsesOneSnapshot(t *testing.T) {
	ctx, store, _ := purchaseFixture(t)
	initial, err := store.CreatePurchase(ctx, "owner", PurchaseInput{ID: purchaseID, Name: "Закупка", OfferID: "cocoa"})
	if err != nil {
		t.Fatal(err)
	}
	reader, pid := testSession(t, ctx, store)
	writer, err := store.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = writer.Rollback(ctx) }()
	// The reader can fetch the purchase header but must wait before reading its candidates.
	if _, err := writer.Exec(ctx, "LOCK TABLE purchase_candidates IN ACCESS EXCLUSIVE MODE"); err != nil {
		t.Fatal(err)
	}
	type result struct {
		detail PurchaseDetail
		err    error
	}
	read := make(chan result, 1)
	go func() {
		detail, err := reader.GetPurchase(ctx, "owner", purchaseID)
		read <- result{detail, err}
	}()
	waitForBlock(t, ctx, store, pid, writer.Conn().PgConn().PID())
	if _, err := writer.Exec(ctx, "UPDATE purchases SET updated_at = clock_timestamp() WHERE owner_key = 'owner' AND id = $1", purchaseID); err != nil {
		t.Fatal(err)
	}
	if _, err := writer.Exec(ctx, "DELETE FROM purchase_candidates WHERE owner_key = 'owner' AND purchase_id = $1", purchaseID); err != nil {
		t.Fatal(err)
	}
	if err := writer.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	first := <-read
	if first.err != nil || !reflect.DeepEqual(first.detail, initial) {
		t.Fatalf("combined purchase header and candidates from different commits: %+v, %v", first.detail, first.err)
	}
	next, err := store.GetPurchase(ctx, "owner", purchaseID)
	if err != nil || !next.UpdatedAt.After(initial.UpdatedAt) || next.CandidateCount != 0 || len(next.Candidates) != 0 {
		t.Fatalf("next reader did not see committed transaction: %+v, %v", next, err)
	}
}

// Importers may reuse the same tiers across offers. Sorting into database order
// must not write through the caller's slice while another import is reading it.
func TestConcurrentImportsKeepSharedPriceTiersImmutable(t *testing.T) {
	ctx, store, data := purchaseFixture(t)
	tiers := []Price{{MinQuantity: 10, UnitPriceKopecks: 700}, {MinQuantity: 1, UnitPriceKopecks: 900}, {MinQuantity: 5, UnitPriceKopecks: 800}}
	original := slices.Clone(tiers)
	sorted := []Price{tiers[1], tiers[2], tiers[0]}
	suppliers := []string{"east", "west", "north", "south"}
	var writers sync.WaitGroup
	start := make(chan struct{})
	errs := make([]error, len(suppliers))
	for i, id := range suppliers {
		writers.Go(func() {
			supplier, offer := data.Supplier, data.Offers[0]
			supplier.ID, offer.SupplierID, offer.ID = id, id, id+"-offer"
			offer.Prices = tiers
			<-start
			errs[i] = store.Import(ctx, ImportData{supplier, []Offer{offer}})
		})
	}
	close(start)
	// The caller can still inspect its quote while the imports run.
	firstPrice := tiers[0].UnitPriceKopecks
	writers.Wait()
	if firstPrice != original[0].UnitPriceKopecks {
		t.Fatalf("price changed during import: %d", firstPrice)
	}
	if !slices.Equal(tiers, original) {
		t.Fatalf("import modified caller's tiers: %+v", tiers)
	}
	for i, id := range suppliers {
		if errs[i] != nil {
			t.Fatal(errs[i])
		}
		offer, err := store.GetOffer(ctx, id+"-offer")
		if err != nil || !slices.Equal(offer.Prices, sorted) {
			t.Fatalf("saved tiers for %s: %+v, %v", id, offer.Prices, err)
		}
	}
}
