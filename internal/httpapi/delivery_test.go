package httpapi

import (
	"fmt"
	"math"
	"net/http"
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
			result := offerView(offer, catalog.Supplier{Profile: profile}, tc.quantity, tc.unit, tc.destination)
			d := result.Delivery
			if d == nil || !d.Estimated || d.FromCity != tc.from || d.ToCity != tc.to ||
				d.MinDays != tc.minDays || d.MaxDays != tc.maxDays || d.CostKopecks != tc.cost || d.DistanceKM != nil || d.Basis != "" ||
				d.TotalWithDeliveryKopecks == nil || *d.TotalWithDeliveryKopecks != tc.quantity*101+tc.cost {
				t.Fatalf("unexpected estimate: %+v", d)
			}
		})
	}
}

func TestCityFromDirectoryInSearchPurchaseAndComparison(t *testing.T) {
	const novosibirsk = "city-8dea00e3-9aab-4d8e-887c-ef2aaa546456"
	search, err := parseSearch("destination=" + novosibirsk + "&quantity=10&unit=l")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := parseSearch("destination=Кировск"); err == nil {
		t.Fatal("duplicate city name must be selected by ID")
	}
	store := new(purchaseStub)
	mux := http.NewServeMux()
	registerPurchases(mux, store, false, nil)
	res := purchaseRequest(t, mux, http.MethodPost, purchasePath, fmt.Sprintf(`{"name":"Вода","quantity":10,"unit":"l","destination":"%s"}`, novosibirsk), nil)
	if res.Code != http.StatusCreated || store.input.Destination != novosibirsk {
		t.Fatalf("create purchase: %d %s", res.Code, res.Body)
	}
	candidate := savedOffer("water", "l", 2500)
	candidate.Supplier.Profile = &catalog.SupplierProfile{Demo: true, WarehouseCity: "moscow", DispatchDays: 2}
	item := offerView(candidate.Offer, candidate.Supplier, search.quantity, search.unit, search.filter.Destination)
	p := &catalog.PurchaseDetail{Purchase: catalog.Purchase{Quantity: 10, Unit: "l", Destination: store.input.Destination}, Candidates: []catalog.Candidate{candidate}}
	for _, d := range []*deliveryEstimate{item.Delivery, comparePurchase(p)[0].Offer.Delivery} {
		if d == nil || !d.Estimated || d.Basis != "distance" || d.DistanceKM == nil || *d.DistanceKM < 2800 || *d.DistanceKM > 2850 ||
			d.FromCity != "moscow" || d.ToCity != novosibirsk || d.MinDays != 8 || d.MaxDays != 10 ||
			d.CostKopecks != 30000+125*int64(*d.DistanceKM)+10*800 || d.TotalWithDeliveryKopecks == nil || *d.TotalWithDeliveryKopecks != 25000+d.CostKopecks {
			t.Fatalf("unexpected estimate for Moscow to Novosibirsk: %+v", d)
		}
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
		if d := estimateDelivery(tc.profile, tc.city, offer, tc.quantity, tc.unit, nil); d != nil {
			t.Fatalf("unexpected estimate for %+v: %+v", tc, d)
		}
	}
	offer.QuoteRestriction = "Цена по запросу"
	view := offerView(offer, catalog.Supplier{Profile: profile}, 10, "kg", "Москва")
	if view.Quote != nil || view.QuoteReason != offer.QuoteRestriction || view.Delivery == nil || view.Delivery.TotalWithDeliveryKopecks != nil {
		t.Fatalf("individual price: unexpected quote or combined total %+v", view)
	}
	delivery := estimateDelivery(profile, "Москва", offer, 10, "kg", &quote{TotalKopecks: math.MaxInt64})
	if delivery == nil || delivery.TotalWithDeliveryKopecks != nil {
		t.Fatalf("overflow in delivered total: %+v", delivery)
	}
}

func TestSavedComparisonEstimatesFromPurchaseSnapshots(t *testing.T) {
	saved := savedOffer("a", "l", 2500)
	saved.Supplier.Profile = &catalog.SupplierProfile{Demo: true, WarehouseCity: "moscow", DispatchDays: 1}
	legacy := savedOffer("b", "l", 1000)
	p := &catalog.PurchaseDetail{Purchase: catalog.Purchase{Quantity: 10, Unit: "l", Destination: "Казань"}, Candidates: []catalog.Candidate{saved, legacy}}
	items := comparePurchase(p)
	if items[0].Offer.Delivery == nil || *items[0].Offer.Delivery.TotalWithDeliveryKopecks != 118000 || items[1].Offer.Delivery != nil {
		t.Fatalf("comparison lost saved route or invented legacy warehouse: %+v", items)
	}
}

func TestOfferUnitAndSupplierFilter(t *testing.T) {
	for _, unit := range []string{"kg", "l", "pcs", "pack-50g"} {
		s, err := parseSearch("supplierId=demo-market&offerUnit=" + unit)
		if err != nil || s.filter.SupplierID != "demo-market" || s.filter.Unit != unit || s.quantity != 0 {
			t.Fatalf("unit filter %+v, %v", s, err)
		}
		s, err = parseSearch("quantity=10&unit=" + unit)
		if err != nil || s.unit != unit || s.filter.Unit != "" {
			t.Fatalf("quote unit %+v, %v", s, err)
		}
	}
	if _, err := parseSearch("offerUnit=barrel"); err == nil {
		t.Fatal("invalid offerUnit accepted")
	}
}

func TestPurchaseAcceptsLitresAndPieces(t *testing.T) {
	store := new(purchaseStub)
	mux := http.NewServeMux()
	registerPurchases(mux, store, false, nil)
	for _, unit := range []string{"l", "pcs"} {
		res := purchaseRequest(t, mux, http.MethodPost, purchasePath, fmt.Sprintf(`{"name":"Товар","quantity":100,"unit":"%s","destination":"Москва"}`, unit), nil)
		if res.Code != http.StatusCreated || store.input.Unit != unit || store.input.Destination != "Москва" {
			t.Fatalf("create purchase %q: %d %s", unit, res.Code, res.Body)
		}
	}
}
