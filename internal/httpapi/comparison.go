package httpapi

import (
	"math"
	"net/http"

	"goulash-test/internal/catalog"
)

type comparisonItem struct {
	Supplier     catalog.Supplier `json:"supplier"`
	Offer        searchItem       `json:"offer"`
	DeltaKopecks *int64           `json:"deltaKopecks"`
}

func comparePurchase(p *catalog.PurchaseDetail) []comparisonItem {
	items := make([]comparisonItem, 0, len(p.Candidates))
	minimum := int64(math.MaxInt64)
	priced := 0
	for _, c := range p.Candidates {
		view := candidateView(c, p.Quantity, p.Unit, p.Destination)
		items = append(items, comparisonItem{Supplier: view.Supplier, Offer: view.Offer})
		if q := view.Offer.Quote; q != nil {
			minimum = min(minimum, q.TotalKopecks)
			priced++
		}
	}
	if priced >= 2 {
		for i := range items {
			if q := items[i].Offer.Quote; q != nil {
				delta := q.TotalKopecks - minimum
				items[i].DeltaKopecks = &delta
			}
		}
	}
	return items
}

func (api purchaseAPI) comparison(w http.ResponseWriter, r *http.Request) {
	if p := api.loadPurchase(w, r); p != nil {
		writeJSON(w, http.StatusOK, struct {
			Items []comparisonItem `json:"items"`
		}{comparePurchase(p)})
	}
}
