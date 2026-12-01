package httpapi

import (
	"math/big"
	"testing"

	"goulash-test/internal/catalog"
)

// A valid quote must use the applicable tier and be exact to the kopeck.
func FuzzQuoteTiers(f *testing.F) {
	f.Add(uint32(4), uint32(3), int64(100), int64(85))
	f.Add(uint32(5), uint32(3), int64(100), int64(85))
	f.Add(uint32(1_000_000), uint32(0), int64(1), int64(1<<63-1))
	f.Add(uint32(0), uint32(0), int64(1), int64(1))
	f.Fuzz(func(t *testing.T, rawQty, rawThreshold uint32, base, bulk int64) {
		quantity := int64(rawQty % 1_000_001)
		threshold := int64(2 + rawThreshold%999_999)
		offer := catalog.Offer{Unit: "kg", Prices: []catalog.Price{
			{MinQuantity: float64(threshold), UnitPriceKopecks: bulk},
			{MinQuantity: 1, UnitPriceKopecks: base},
		}}
		q, reason := quoteFor(offer, quantity, "kg")
		if quantity == 0 {
			if q != nil || reason != "" {
				t.Fatalf("unspecified quantity returned %+v (%q)", q, reason)
			}
			return
		}
		price := base
		if quantity >= threshold {
			price = bulk
		}
		exact := new(big.Int).Mul(big.NewInt(quantity), big.NewInt(price))
		if price <= 0 || !exact.IsInt64() {
			if q != nil || reason == "" {
				t.Fatalf("invalid or unrepresentable price: %+v (%q)", q, reason)
			}
			return
		}
		if q == nil || reason != "" || q.Quantity != quantity || q.Unit != "kg" || q.Currency != "RUB" || q.UnitPriceKopecks != price || q.TotalKopecks != exact.Int64() {
			t.Fatalf("expected %d kg at %d kopecks, total %s: %+v (%q)", quantity, price, exact, q, reason)
		}
	})
}
