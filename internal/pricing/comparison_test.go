package pricing

import (
	"testing"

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
			items := Compare(&catalog.PurchaseDetail{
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
