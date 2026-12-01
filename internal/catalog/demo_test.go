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
	for _, tc := range []struct{ query, unit string }{{"вода", "l"}, {"какао", "kg"}} {
		matches, err := s.SearchWithSuppliers(ctx, Filter{Query: tc.query, Unit: tc.unit, Destination: "Казань"})
		if err != nil || len(matches) != 12 {
			t.Fatalf("%s: got %d offers, %v", tc.query, len(matches), err)
		}
		distinct := make(map[string]bool)
		for _, match := range matches {
			o, supplier := match.Offer, match.Supplier
			p := supplier.Profile
			if distinct[supplier.ID] || o.SupplierID != supplier.ID || o.Unit != tc.unit ||
				o.SourceURL != "/#supplier/"+supplier.ID || len(o.Prices) != 2 || o.Prices[1].UnitPriceKopecks >= o.Prices[0].UnitPriceKopecks ||
				p == nil || !p.Demo || p.DispatchDays < 1 || p.WarehouseAddress == "" || !SupportsDestination(p.WarehouseCity) || len(p.Reviews) < 2 {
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
