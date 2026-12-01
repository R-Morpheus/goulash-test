package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"

	"goulash-test/internal/catalog"
)

func savedOffer(id string, unit string, price int64) catalog.Candidate {
	return catalog.Candidate{
		Supplier: catalog.Supplier{ID: id, Name: "Поставщик " + id},
		Offer: catalog.Offer{ID: id + "-cocoa", SupplierID: id, Unit: unit,
			Prices: []catalog.Price{{MinQuantity: 1, UnitPriceKopecks: price}}},
	}
}

func TestComparePurchase(t *testing.T) {
	low := savedOffer("a", "kg", 98400)
	tied := savedOffer("b", "kg", 98400)
	high := savedOffer("c", "kg", 145100)
	individual := savedOffer("d", "kg", 100)
	individual.Offer.QuoteRestriction = "Запросить цену"
	wrongUnit := savedOffer("e", "pack-50g", 100)
	wholePacks := savedOffer("f", "kg", 100)
	wholePacks.Offer.PackQuantity = 3

	for _, tc := range []struct {
		name       string
		quantity   int64
		candidates []catalog.Candidate
		// A negative expected delta denotes null in the API.
		deltas []int64
	}{
		{"empty", 10, nil, nil},
		{"one", 10, []catalog.Candidate{low}, []int64{-1}},
		{"one known cost", 10, []catalog.Candidate{individual, high}, []int64{-1, -1}},
		{"no quantity", 0, []catalog.Candidate{low, high}, []int64{-1, -1}},
		{"mixed quotes and tied minimum", 10, []catalog.Candidate{low, tied, high, individual, wrongUnit, wholePacks}, []int64{0, 0, 467000, -1, -1, -1}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			items := comparePurchase(&catalog.PurchaseDetail{
				Purchase: catalog.Purchase{Quantity: tc.quantity, Unit: "kg"}, Candidates: tc.candidates,
			})
			if items == nil || len(items) != len(tc.deltas) {
				t.Fatalf("got items %+v, want %d items", items, len(tc.deltas))
			}
			for i, item := range items {
				want := tc.deltas[i]
				if (want < 0 && item.DeltaKopecks != nil) || (want >= 0 && (item.DeltaKopecks == nil || *item.DeltaKopecks != want)) {
					t.Errorf("supplier %s: unexpected delta %v, want %d", item.Supplier.ID, item.DeltaKopecks, want)
				}
				source := tc.candidates[i]
				if item.Supplier.ID != source.Supplier.ID || item.Offer.ID != source.Offer.ID {
					t.Errorf("wrong snapshot or order for %s", source.Supplier.ID)
				}
				if tc.quantity > 0 && item.Offer.Quote == nil && item.Offer.QuoteReason == "" {
					t.Errorf("missing reason for unpriced offer %s", item.Offer.ID)
				}
				if tc.quantity == 0 && item.Offer.Quote != nil {
					t.Errorf("unexpected quote for %s without quantity", item.Offer.ID)
				}
			}
		})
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
	var offer searchItem
	if err := json.Unmarshal(item["offer"], &offer); err != nil || offer.Quote == nil || offer.Quote.TotalKopecks != 1230 {
		t.Fatalf("saved quote: %+v, %v", offer, err)
	}
}
