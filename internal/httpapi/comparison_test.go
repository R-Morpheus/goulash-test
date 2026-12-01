package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"

	"goulash-test/internal/catalog"
	"goulash-test/internal/pricing"
)

func savedOffer(id string, unit string, price int64) catalog.Candidate {
	return catalog.Candidate{
		Supplier: catalog.Supplier{ID: id, Name: "Поставщик " + id},
		Offer: catalog.Offer{ID: id + "-cocoa", SupplierID: id, Unit: unit,
			Prices: []catalog.Price{{MinQuantity: 1, UnitPriceKopecks: price}}},
	}
}

type comparisonStore struct {
	purchaseStub
	savedOwner string
	purchase   catalog.PurchaseDetail
}

func (s *comparisonStore) GetPurchase(_ context.Context, owner, id string) (catalog.PurchaseDetail, error) {
	if owner != s.savedOwner || id != s.purchase.ID {
		return catalog.PurchaseDetail{}, pgx.ErrNoRows
	}
	return s.purchase, nil
}

func TestComparisonUsesOwnedSnapshots(t *testing.T) {
	s := new(comparisonStore)
	s.purchase.ID = newUUID()
	s.purchase.Quantity, s.purchase.Unit = 10, "kg"
	s.purchase.Candidates = []catalog.Candidate{savedOffer("supplier", "kg", 123)}
	mux := http.NewServeMux()
	registerPurchases(mux, s, false, nil)
	path := purchasePath + "/" + s.purchase.ID + "/comparison"

	list := purchaseRequest(t, mux, "GET", purchasePath, "", nil)
	owner := list.Result().Cookies()[0]
	s.savedOwner = s.owner
	list = purchaseRequest(t, mux, "GET", purchasePath, "", nil)
	other := list.Result().Cookies()[0]
	for _, visitor := range []*http.Cookie{nil, other} {
		if got := purchaseRequest(t, mux, "GET", path, "", visitor); got.Code != 404 {
			t.Fatalf("visitor got %d: %s", got.Code, got.Body)
		}
	}
	got := purchaseRequest(t, mux, "GET", path, "", owner)
	var body struct {
		Items []map[string]json.RawMessage `json:"items"`
	}
	if err := json.Unmarshal(got.Body.Bytes(), &body); err != nil || got.Code != 200 || len(body.Items) != 1 {
		t.Fatalf("owner response: %s (%d, %v)", got.Body, got.Code, err)
	}
	item := body.Items[0]
	if len(item) != 3 || string(item["deltaKopecks"]) != "null" || item["supplier"] == nil {
		t.Fatalf("unexpected response fields: %v", item)
	}
	var offer pricing.EvaluatedOffer
	if err := json.Unmarshal(item["offer"], &offer); err != nil || offer.Quote == nil || offer.Quote.TotalKopecks != 1230 {
		t.Fatalf("saved quote: %+v, %v", offer, err)
	}
}
