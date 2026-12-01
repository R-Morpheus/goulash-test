package catalog

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestSnapshotImport(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TEST_DATABASE_URL to run the PostgreSQL integration test")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	config, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	admin, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close(context.Background())
	schema := fmt.Sprintf("catalog_test_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	defer admin.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE")
	config.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	s := Store{Pool: pool}
	if err := s.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	if err := s.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC().Truncate(time.Second)
	offer := Offer{ID: "one", SupplierID: "supplier", Name: "Какао-порошок", Category: "Ингредиенты", Unit: "kg",
		SourceURL: "https://example.test/offer", Prices: []Price{{5, 800}, {1, 900}}, CheckedAt: now, PriceListDate: "2026-01-02"}
	data := ImportData{Supplier: Supplier{ID: "supplier", Name: "Пример", DeliveryScope: "RU", SourceURL: offer.SourceURL, CheckedAt: now}, Offers: []Offer{offer}}
	if err := s.Import(ctx, data); err != nil {
		t.Fatal(err)
	}
	data.Offers = append(data.Offers, offer)
	if err := s.Import(ctx, data); err == nil {
		t.Fatal("duplicate row should roll back the entire import")
	}
	results, err := s.Search(ctx, Filter{Query: "КАКАО ПОРОШОК", Destination: "Казань"})
	if err != nil || len(results) != 1 || results[0].PriceListDate != offer.PriceListDate || results[0].Prices[0].UnitPriceKopecks != 900 {
		t.Fatalf("unexpected search result: %+v, %v", results, err)
	}
	other := data.Supplier
	other.ID = "other"
	offer.ID, offer.SupplierID = "elsewhere", other.ID
	if err := s.Import(ctx, ImportData{other, []Offer{offer}}); err != nil {
		t.Fatal(err)
	}
	offer.ID, offer.SupplierID = "two", data.Supplier.ID
	data.Offers = []Offer{offer}
	data.Supplier.CheckedAt = now.Add(time.Hour)
	if err := s.Import(ctx, data); err != nil {
		t.Fatal(err)
	}
	data.Supplier.CheckedAt = now
	data.Offers[0].ID = "obsolete"
	if err := s.Import(ctx, data); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"one", "obsolete"} {
		if _, err := s.GetOffer(ctx, id); !errors.Is(err, pgx.ErrNoRows) {
			t.Fatalf("unexpected result for %q: %v", id, err)
		}
	}
	for _, id := range []string{"two", "elsewhere"} {
		if _, err := s.GetOffer(ctx, id); err != nil {
			t.Fatalf("expected %q: %v", id, err)
		}
	}
}
