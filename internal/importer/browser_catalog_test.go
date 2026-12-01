//go:build e2e

package importer

import (
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"goulash-test/internal/catalog"
)

// TestSeedBrowserCatalog prepares a disposable database for the browser suite.
// Real supplier sites are never contacted. A fixed check time makes retries deterministic.
func TestSeedBrowserCatalog(t *testing.T) {
	dsn := os.Getenv("E2E_DATABASE_URL")
	if dsn == "" {
		t.Fatal("set E2E_DATABASE_URL to the disposable browser test database")
	}
	ctx := t.Context()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	checked := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	pripravy, err := parse(strings.NewReader(bakeryHTML), checked)
	if err != nil {
		t.Fatal(err)
	}
	ingerman, err := parseIngerman(ingermanFixture(t, "cocoa", "", ""), ingermanFixture(t, "delivery", "", ""), ingermanFixture(t, "b2b", "", ""), checked)
	if err != nil {
		t.Fatal(err)
	}
	var hasCatalog bool
	if err := pool.QueryRow(ctx, "SELECT to_regclass('suppliers') IS NOT NULL").Scan(&hasCatalog); err != nil {
		t.Fatal(err)
	}
	var missing []catalog.ImportData
	for _, snapshot := range []catalog.ImportData{pripravy, ingerman} {
		if hasCatalog {
			var existing time.Time
			err := pool.QueryRow(ctx, "SELECT checked_at FROM suppliers WHERE id = $1", snapshot.Supplier.ID).Scan(&existing)
			switch {
			case err == nil && existing.Equal(checked):
				continue // Already seeded. Leave the existing offers untouched.
			case err == nil:
				t.Fatalf("E2E_DATABASE_URL already contains imported data for %s; use a disposable database", snapshot.Supplier.ID)
			case !errors.Is(err, pgx.ErrNoRows):
				t.Fatal(err)
			}
		}
		missing = append(missing, snapshot)
	}
	store := catalog.Store{Pool: pool}
	if err := store.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	for _, snapshot := range missing {
		if err := store.Import(ctx, snapshot); err != nil {
			t.Fatalf("seed %s: %v", snapshot.Supplier.ID, err)
		}
	}
}
