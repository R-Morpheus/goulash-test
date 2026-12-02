package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"goulash-test/internal/catalog"
	"goulash-test/internal/pricing"
)

type searchStub struct {
	offerStore
	row catalog.SupplierOffer
}

func (s searchStub) SearchPage(context.Context, catalog.Filter) ([]catalog.SupplierOffer, *int, error) {
	return []catalog.SupplierOffer{s.row}, nil, nil
}

func TestCityFromDirectoryInSearchPurchaseAndComparison(t *testing.T) {
	const novosibirsk = "city-8dea00e3-9aab-4d8e-887c-ef2aaa546456"
	candidate := savedOffer("water", "l", 2500)
	candidate.Supplier.Profile = &catalog.SupplierProfile{Demo: true, WarehouseCity: "moscow", DispatchDays: 2}

	mux := http.NewServeMux()
	store := new(comparisonStore)
	registerPurchases(mux, store, false, nil)
	registerOffers(mux, searchStub{row: catalog.SupplierOffer{Offer: candidate.Offer, Supplier: candidate.Supplier}})

	var results struct{ Items []pricing.EvaluatedOffer }
	getCatalogJSON(t, mux, "/api/v1/offers?destination="+novosibirsk+"&quantity=10&unit=l", http.StatusOK, &results)
	if len(results.Items) != 1 {
		t.Fatalf("search returned %d offers", len(results.Items))
	}
	getCatalogJSON(t, mux, "/api/v1/offers?destination=Кировск", http.StatusBadRequest, &map[string]string{})

	res := purchaseRequest(t, mux, http.MethodPost, purchasePath, fmt.Sprintf(`{"name":"Вода","quantity":10,"unit":"l","destination":"%s"}`, novosibirsk), nil)
	if res.Code != http.StatusCreated || store.input.Destination != novosibirsk {
		t.Fatalf("create purchase: %d %s", res.Code, res.Body)
	}
	store.savedOwner = store.owner
	store.purchase = catalog.PurchaseDetail{
		Purchase:   catalog.Purchase{ID: store.input.ID, Quantity: store.input.Quantity, Unit: store.input.Unit, Destination: store.input.Destination},
		Candidates: []catalog.Candidate{candidate},
	}
	compared := purchaseRequest(t, mux, http.MethodGet, purchasePath+"/"+store.input.ID+"/comparison", "", res.Result().Cookies()[0])
	var comparison struct{ Items []pricing.ComparisonItem }
	if err := json.Unmarshal(compared.Body.Bytes(), &comparison); err != nil || compared.Code != http.StatusOK || len(comparison.Items) != 1 {
		t.Fatalf("comparison: %d %s (%v)", compared.Code, compared.Body, err)
	}
	for _, d := range []*pricing.DeliveryEstimate{results.Items[0].Delivery, comparison.Items[0].Offer.Delivery} {
		if d == nil || !d.Estimated || d.Basis != "distance" || d.DistanceKM == nil || *d.DistanceKM < 2800 || *d.DistanceKM > 2850 ||
			d.FromCity != "moscow" || d.ToCity != novosibirsk || d.MinDays != 8 || d.MaxDays != 10 ||
			d.CostKopecks != 30000+125*int64(*d.DistanceKM)+10*800 || d.TotalWithDeliveryKopecks == nil || *d.TotalWithDeliveryKopecks != 25000+d.CostKopecks {
			t.Fatalf("unexpected estimate for Moscow to Novosibirsk: %+v", d)
		}
	}
}

func TestOfferUnitAndSupplierFilter(t *testing.T) {
	for _, unit := range []string{"kg", "l", "pcs", "pack-50g"} {
		s, err := parseSearch("supplierId=demo-market&offerUnit="+unit, true)
		if err != nil || s.filter.SupplierID != "demo-market" || s.filter.Unit != unit || s.quantity != 0 {
			t.Fatalf("unit filter %+v, %v", s, err)
		}
		s, err = parseSearch("quantity=10&unit="+unit, true)
		if err != nil || s.unit != unit || s.filter.Unit != "" {
			t.Fatalf("quote unit %+v, %v", s, err)
		}
	}
	if _, err := parseSearch("offerUnit=barrel", true); err == nil {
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
