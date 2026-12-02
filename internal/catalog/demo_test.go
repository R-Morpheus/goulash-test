package catalog

import (
	"reflect"
	"testing"
	"time"
)

func TestDemoCatalogAndSavedProfile(t *testing.T) {
	ctx, s := testStore(t)
	for range 2 {
		if err := s.Migrate(ctx); err != nil {
			t.Fatal(err)
		}
	}
	for _, tc := range []struct {
		query, unit string
		suppliers   int
	}{{"вода", "l", 32}, {"какао", "kg", 12}} {
		matches, err := s.SearchWithSuppliers(ctx, Filter{Query: tc.query, Unit: tc.unit, Destination: "Казань"})
		if err != nil || len(matches) != tc.suppliers {
			t.Fatalf("%s: got %d offers, %v", tc.query, len(matches), err)
		}
		distinct := make(map[string]bool)
		for _, match := range matches {
			o, supplier := match.Offer, match.Supplier
			p := supplier.Profile
			if distinct[supplier.ID] || o.SupplierID != supplier.ID || o.Unit != tc.unit ||
				o.SourceURL != "/#supplier/"+supplier.ID || len(o.Prices) < 2 || o.Prices[1].UnitPriceKopecks >= o.Prices[0].UnitPriceKopecks ||
				p == nil || !p.Demo || p.OrderCount == nil || *p.OrderCount < 1 || p.DispatchDays < 1 || p.WarehouseAddress == "" || !SupportsDestination(p.WarehouseCity) || len(p.Reviews) < 2 {
				t.Fatalf("invalid sample for %q: %+v", supplier.ID, match)
			}
			distinct[supplier.ID] = true
			for _, review := range p.Reviews {
				if review.Rating < 1 || review.Rating > 5 || review.Author == "" || review.Text == "" {
					t.Fatalf("invalid sample review for %q: %+v", supplier.ID, review)
				}
			}
		}
	}
	const id = "demo-volna"
	inventory, err := s.Search(ctx, Filter{SupplierID: id})
	if err != nil || len(inventory) != 6 {
		t.Fatalf("supplier assortment: %v, %v", inventory, err)
	}
	for _, o := range inventory {
		if o.SupplierID != id {
			t.Fatalf("supplier filter matched %v", o)
		}
	}
	wrongUnit, err := s.Search(ctx, Filter{Query: "вода", Unit: "pcs"})
	if err != nil || len(wrongUnit) != 0 {
		t.Fatalf("catalog unit filter: %v, %v", wrongUnit, err)
	}
	supplier, err := s.GetSupplier(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	saved, err := s.CreatePurchase(ctx, "owner", PurchaseInput{ID: purchaseID, Name: "Питьевая вода", Quantity: 10, Unit: "l", Destination: "kazan", OfferID: id + "-water"})
	if err != nil || len(saved.Candidates) != 1 || !reflect.DeepEqual(saved.Candidates[0].Supplier.Profile, supplier.Profile) ||
		saved.Candidates[0].Destination != "kazan" {
		t.Fatalf("snapshot: %+v, %v", saved, err)
	}
	// Source parsers that only refresh the price list can omit the supplier profile.
	expectedProfile := supplier.Profile
	supplier.CheckedAt = supplier.CheckedAt.Add(time.Hour)
	supplier.Profile = nil
	if err := s.Import(ctx, ImportData{Supplier: supplier, Offers: inventory}); err != nil {
		t.Fatal(err)
	}
	current, err := s.GetSupplier(ctx, id)
	if err != nil || !reflect.DeepEqual(expectedProfile, current.Profile) {
		t.Fatalf("a price import erased the profile: %+v, %v", current.Profile, err)
	}
	current.Profile.DispatchDays++
	if err := s.Import(ctx, ImportData{Supplier: current, Offers: inventory}); err != nil {
		t.Fatal(err)
	}
	p, err := s.GetPurchase(ctx, "owner", saved.ID)
	if err != nil || !reflect.DeepEqual(p.Candidates[0].Supplier.Profile, expectedProfile) {
		t.Fatalf("saved supplier details changed after import: %+v, %v", p, err)
	}
}

func TestRegionalDemoAssortmentsAndPagination(t *testing.T) {
	ctx, s := testStore(t)
	for range 2 {
		if err := s.Migrate(ctx); err != nil {
			t.Fatal(err)
		}
	}
	var companies, offers, cities, products, units int
	err := s.Pool.QueryRow(ctx, `SELECT count(DISTINCT s.id), count(o.id),
		count(DISTINCT s.profile->>'warehouseCity'), count(DISTINCT o.name), count(DISTINCT o.unit)
		FROM suppliers s JOIN offers o ON o.supplier_id = s.id
		WHERE s.id LIKE 'demo-market-%' AND (s.profile->>'demo')::boolean`).Scan(&companies, &offers, &cities, &products, &units)
	if err != nil || companies != 160 || offers != 2400 || cities != 20 || products != 120 || units != 4 {
		t.Fatalf("regional catalog: %d companies, %d offers, %d cities, %d products, %d units, %v", companies, offers, cities, products, units, err)
	}
	// Verify the last exact multiple as well as neighboring pages with otherwise identical product names.
	filter := Filter{Query: "СВЕКЛА СТОЛОВАЯ", Unit: "kg", Destination: "Владивосток", Limit: 5}
	seen := map[string]bool{}
	for offset := 0; offset < 20; offset += filter.Limit {
		filter.Offset = offset
		rows, next, err := s.SearchPage(ctx, filter)
		if err != nil || len(rows) != filter.Limit || (offset == 15 && next != nil) || (offset < 15 && (next == nil || *next != offset+5)) {
			t.Fatalf("offset %d: %d offers, next %v, %v", offset, len(rows), next, err)
		}
		for _, row := range rows {
			o, supplier := row.Offer, row.Supplier
			if seen[o.ID] || o.Name != "Свёкла столовая" || !SupportsDestination(supplier.Profile.WarehouseCity) ||
				o.PackQuantity != 5 || o.OrderNote == "" || len(o.Prices) != 3 || o.Prices[2].UnitPriceKopecks >= o.Prices[1].UnitPriceKopecks ||
				o.Prices[1].UnitPriceKopecks >= o.Prices[0].UnitPriceKopecks || !supplier.Profile.Demo || len(supplier.Profile.Reviews) != 3 {
				t.Fatalf("unexpected assortment entry: %+v", row)
			}
			seen[o.ID] = true
		}
	}
	filter.Offset = 20
	rows, next, err := s.SearchPage(ctx, filter)
	if err != nil || len(rows) != 0 || next != nil || len(seen) != 20 {
		t.Fatalf("end of catalog: %d entries, %v, %v", len(rows), next, err)
	}
}

func TestDemoDocumentsAreScopedToSeededOffers(t *testing.T) {
	ctx, s := testStore(t)
	for range 2 {
		if err := s.Migrate(ctx); err != nil {
			t.Fatal(err)
		}
	}
	for _, id := range []string{"demo-volna", "demo-market-mos-grain"} {
		supplier, err := s.GetSupplier(ctx, id)
		if err != nil || supplier.Profile == nil || len(supplier.Profile.Documents) != 2 {
			t.Fatalf("documents for %s: %+v, %v", id, supplier.Profile, err)
		}
		cert, terms := supplier.Profile.Documents[0], supplier.Profile.Documents[1]
		offer, err := s.GetOffer(ctx, cert.OfferID)
		if err != nil || offer.SupplierID != id || offer.Name != cert.Product || cert.ID != "quality" || cert.Kind != "certificate" ||
			cert.Description == "" || terms.ID != "acceptance" || terms.Kind != "terms" || terms.OfferID != "" {
			t.Fatalf("incorrect scope for %s: %+v, %v", id, supplier.Profile.Documents, err)
		}
	}
	empty, err := s.GetSupplier(ctx, "demo-neva-baza")
	if err != nil || empty.Profile == nil || len(empty.Profile.Documents) != 0 {
		t.Fatalf("seller without publications: %+v, %v", empty.Profile, err)
	}
}
