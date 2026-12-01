package pricing

import (
	"math"
	"testing"

	"goulash-test/internal/catalog"
)

func TestDemoDelivery(t *testing.T) {
	profile := &catalog.SupplierProfile{Demo: true, DispatchDays: 2}
	for _, tc := range []struct {
		from, destination, to, unit string
		quantity, cost              int64
		minDays, maxDays            int
	}{
		{"kazan", " КАЗАНЬ ", "kazan", "l", 10, 38000, 3, 4},
		{"moscow", "Казань", "kazan", "kg", 10, 93000, 4, 6},
		{"kazan", "Москва", "moscow", "pcs", 100, 105000, 4, 6},
		{"saint-petersburg", "Москва", "moscow", "pack-50g", 10, 75400, 4, 5},
		{"saint-petersburg", "Казань", "kazan", "kg", 10, 118000, 5, 7},
	} {
		t.Run(tc.from+"-"+tc.unit, func(t *testing.T) {
			profile.WarehouseCity = tc.from
			offer := catalog.Offer{Unit: tc.unit, Prices: []catalog.Price{{MinQuantity: 1, UnitPriceKopecks: 101}}}
			result := Evaluate(offer, catalog.Supplier{Profile: profile}, Lot{Quantity: tc.quantity, Unit: tc.unit, Destination: tc.destination})
			d := result.Delivery
			if d == nil || !d.Estimated || d.FromCity != tc.from || d.ToCity != tc.to ||
				d.MinDays != tc.minDays || d.MaxDays != tc.maxDays || d.CostKopecks != tc.cost || d.DistanceKM != nil || d.Basis != "" ||
				d.TotalWithDeliveryKopecks == nil || *d.TotalWithDeliveryKopecks != tc.quantity*101+tc.cost {
				t.Fatalf("unexpected estimate: %+v", d)
			}
		})
	}
}

func TestDeliveryMissingInputsAndIndividualPrice(t *testing.T) {
	profile := &catalog.SupplierProfile{Demo: true, WarehouseCity: "kazan"}
	offer := catalog.Offer{Unit: "kg", PackQuantity: 5}
	for _, tc := range []struct {
		profile    *catalog.SupplierProfile
		city, unit string
		quantity   int64
	}{
		{nil, "moscow", "kg", 5}, {&catalog.SupplierProfile{WarehouseCity: "kazan"}, "kazan", "kg", 5},
		{&catalog.SupplierProfile{Demo: true}, "moscow", "kg", 5},
		{profile, "RU", "kg", 5}, {profile, "", "kg", 5}, {profile, "moscow", "kg", 0},
		{profile, "moscow", "l", 5}, {profile, "moscow", "kg", 7},
	} {
		lot := Lot{Quantity: tc.quantity, Unit: tc.unit, Destination: tc.city}
		if d := estimateDelivery(tc.profile, offer, lot, nil); d != nil {
			t.Fatalf("unexpected estimate for %+v: %+v", tc, d)
		}
	}
	offer.QuoteRestriction = "Цена по запросу"
	view := Evaluate(offer, catalog.Supplier{Profile: profile}, Lot{Quantity: 10, Unit: "kg", Destination: "Москва"})
	if view.Quote != nil || view.QuoteReason != offer.QuoteRestriction || view.Delivery == nil || view.Delivery.TotalWithDeliveryKopecks != nil {
		t.Fatalf("individual price: unexpected quote or combined total %+v", view)
	}
	delivery := estimateDelivery(profile, offer, Lot{Quantity: 10, Unit: "kg", Destination: "Москва"}, &Quote{TotalKopecks: math.MaxInt64})
	if delivery == nil || delivery.TotalWithDeliveryKopecks != nil {
		t.Fatalf("overflow in delivered total: %+v", delivery)
	}
}

func TestSavedComparisonEstimatesFromPurchaseSnapshots(t *testing.T) {
	saved := savedOffer("a", "l", 2500)
	saved.Supplier.Profile = &catalog.SupplierProfile{Demo: true, WarehouseCity: "moscow", DispatchDays: 1}
	legacy := savedOffer("b", "l", 1000)
	p := &catalog.PurchaseDetail{Purchase: catalog.Purchase{Quantity: 10, Unit: "l", Destination: "Казань"}, Candidates: []catalog.Candidate{saved, legacy}}
	items := Compare(p)
	if items[0].Offer.Delivery == nil || *items[0].Offer.Delivery.TotalWithDeliveryKopecks != 118000 || items[1].Offer.Delivery != nil {
		t.Fatalf("comparison lost saved route or invented legacy warehouse: %+v", items)
	}
}
