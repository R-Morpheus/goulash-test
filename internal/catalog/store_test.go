package catalog

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"goulash-test/internal/testutil/testpostgres"
)

func testStore(t *testing.T) (context.Context, Store) {
	t.Helper()
	ctx, pool := testpostgres.New(t)
	return ctx, Store{Pool: pool}
}

func TestSnapshotImport(t *testing.T) {
	ctx, s := testStore(t)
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
	results, err := s.Search(ctx, Filter{Query: "КАКАО ПОРОШОК", Category: "Ингредиенты", Destination: "Казань"})
	if err != nil || len(results) != 1 || results[0].PriceListDate != offer.PriceListDate || results[0].Prices[0].UnitPriceKopecks != 900 {
		t.Fatalf("unexpected search result: %+v, %v", results, err)
	}
	other := data.Supplier
	other.ID = "other"
	other.DeliveryScope = "unknown"
	offer.ID, offer.SupplierID = "elsewhere", other.ID
	if err := s.Import(ctx, ImportData{other, []Offer{offer}}); err != nil {
		t.Fatal(err)
	}
	// A directory city enables the same confirmed nationwide delivery filter as the old destinations.
	for _, destination := range []string{"Новосибирск", "city-8dea00e3-9aab-4d8e-887c-ef2aaa546456"} {
		found, err := s.SearchWithSuppliers(ctx, Filter{Query: "какао порошок", Category: "Ингредиенты", Destination: destination})
		if err != nil || len(found) != 1 || found[0].Supplier.ID != data.Supplier.ID {
			t.Fatalf("confirmed delivery to %s: %+v, %v", destination, found, err)
		}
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

func TestUpgradeAndSupplierTerms(t *testing.T) {
	ctx, s := testStore(t)
	// Reproduce a populated v1 deployment, including its applied-migrations table.
	if _, err := s.Pool.Exec(ctx, initialSchema); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Pool.Exec(ctx, `
		CREATE TABLE catalog_migrations (version integer PRIMARY KEY);
		INSERT INTO catalog_migrations VALUES (1);
		INSERT INTO suppliers VALUES ('first', 'First', '', '', 'RU', 'https://first.example', now());
		INSERT INTO offers (id,supplier_id,name,search_name,category,search_category,unit,source_url,prices,checked_at)
			VALUES ('first-cocoa','first','Какао','какао','bakery','bakery','kg','https://first.example/cocoa',
				'[{"minQuantity":1,"unitPriceKopecks":5000}]', now());`); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := s.Migrate(ctx); err != nil {
			t.Fatal(err)
		}
	}
	legacy, err := s.GetOffer(ctx, "first-cocoa")
	if err != nil || len(legacy.Prices) != 1 || legacy.Prices[0].UnitPriceKopecks != 5000 ||
		legacy.PackQuantity != 0 || legacy.OrderNote != "" || legacy.QuoteRestriction != "" ||
		legacy.QuoteOnRequestFrom != 0 || legacy.TermsURLs == nil || len(legacy.TermsURLs) != 0 {
		t.Fatalf("migration changed existing offer: %+v, %v", legacy, err)
	}
	first, err := s.GetSupplier(ctx, "first")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC().Truncate(time.Microsecond)
	second := Supplier{ID: "second", Name: "Second", DeliveryScope: "RU", SourceURL: "https://second.example", CheckedAt: now}
	secondOffer := Offer{ID: "second-cocoa", SupplierID: second.ID, Name: "Какао", Category: "bakery", Unit: "kg",
		PackQuantity: 5, OrderNote: "Фасовка по 5 кг", QuoteOnRequestFrom: 50, QuoteRestriction: "Запросить цену у поставщика",
		TermsURLs: []string{"https://second.example/wholesale", "https://second.example/delivery"},
		SourceURL: second.SourceURL, CheckedAt: now}
	invalid := secondOffer
	invalid.QuoteRestriction = " \t"
	if err := s.Import(ctx, ImportData{second, []Offer{invalid}}); err == nil {
		t.Fatal("expected to reject price-on-request threshold without an explanation")
	}
	legacy.TermsURLs = nil // Existing importers omit these fields.
	for range 2 {
		for _, snapshot := range []ImportData{{second, []Offer{secondOffer}}, {first, []Offer{legacy}}} {
			if err := s.Import(ctx, snapshot); err != nil {
				t.Fatal(err)
			}
		}
	}
	found, err := s.Search(ctx, Filter{Query: "какао", Category: "bakery", Destination: "Казань"})
	if err != nil {
		t.Fatal(err)
	}
	if len(found) != 2 || found[0].ID != legacy.ID || found[1].ID != secondOffer.ID {
		t.Fatalf("expected offers from both suppliers, got %+v", found)
	}
	if found[0].TermsURLs == nil || len(found[0].TermsURLs) != 0 {
		t.Fatalf("expected empty terms URL list, got %#v", found[0].TermsURLs)
	}
	current := found[1]
	if current.PackQuantity != secondOffer.PackQuantity || current.OrderNote != secondOffer.OrderNote ||
		current.QuoteRestriction != secondOffer.QuoteRestriction || current.QuoteOnRequestFrom != secondOffer.QuoteOnRequestFrom ||
		!slices.Equal(current.TermsURLs, secondOffer.TermsURLs) {
		t.Fatalf("lost imported order terms: %+v", current)
	}
}

func TestMigrationFailureCanBeRetried(t *testing.T) {
	ctx, s := testStore(t)
	// A leftover table from an interrupted manual deployment blocks migration 3.
	if _, err := s.Pool.Exec(ctx, `CREATE TABLE purchase_candidates (old_id int)`); err != nil {
		t.Fatal(err)
	}
	if err := s.Migrate(ctx); err == nil {
		t.Fatal("migration unexpectedly succeeded with an occupied table name")
	}
	var rolledBack bool
	if err := s.Pool.QueryRow(ctx, `SELECT to_regclass('offers') IS NULL AND to_regclass('catalog_migrations') IS NULL AND to_regclass('purchase_candidates') IS NOT NULL`).Scan(&rolledBack); err != nil || !rolledBack {
		t.Fatalf("partial schema after failure: rollback=%t, %v", rolledBack, err)
	}
	if _, err := s.Pool.Exec(ctx, `DROP TABLE purchase_candidates`); err != nil {
		t.Fatal(err)
	}
	if err := s.Migrate(ctx); err != nil {
		t.Fatalf("cannot retry after resolving table collision: %v", err)
	}
	if offer, err := s.GetOffer(ctx, "demo-volna-water"); err != nil || offer.Unit != "l" {
		t.Fatalf("missing catalog after retry: %+v, %v", offer, err)
	}
}
