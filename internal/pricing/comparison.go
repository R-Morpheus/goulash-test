package pricing

import (
	"math"

	"goulash-test/internal/catalog"
)

type ComparisonItem struct {
	Supplier     catalog.Supplier `json:"supplier"`
	Offer        EvaluatedOffer   `json:"offer"`
	DeltaKopecks *int64           `json:"deltaKopecks"`
}

// Compare keeps saved supplier order and measures each priced lot against the cheapest one.
func Compare(p *catalog.PurchaseDetail) []ComparisonItem {
	items := make([]ComparisonItem, 0, len(p.Candidates))
	minimum := int64(math.MaxInt64)
	priced := 0
	lot := Lot{Quantity: p.Quantity, Unit: p.Unit, Destination: p.Destination}
	for _, c := range p.Candidates {
		offer := Evaluate(c.Offer, c.Supplier, lot)
		items = append(items, ComparisonItem{Supplier: c.Supplier, Offer: offer})
		if q := offer.Quote; q != nil {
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
