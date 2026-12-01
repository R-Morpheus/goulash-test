package pricing

import (
	"math"
	"strings"
	"testing"

	"goulash-test/internal/catalog"
)

func TestQuote(t *testing.T) {
	offer := catalog.Offer{Unit: "kg", Prices: []catalog.Price{
		{MinQuantity: 5, UnitPriceKopecks: 145100},
		{MinQuantity: 1, UnitPriceKopecks: 149600},
	}}
	for _, tc := range []struct {
		quantity int64
		total    int64
	}{{1, 149600}, {4, 598400}, {5, 725500}, {10, 1451000}} {
		got, reason := quoteFor(offer, tc.quantity, "kg")
		if got == nil || reason != "" || got.TotalKopecks != tc.total || got.Quantity != tc.quantity || got.Currency != "RUB" {
			t.Fatalf("quantity %d: unexpected quote %+v", tc.quantity, got)
		}
	}
	offer.Unit = "pack-50g"
	if got, reason := quoteFor(offer, 10, "kg"); got != nil || !strings.Contains(reason, "50 г") {
		t.Errorf("incompatible package: %+v, %q", got, reason)
	}
	offer.Prices = []catalog.Price{{MinQuantity: 5, UnitPriceKopecks: math.MaxInt64}}
	for _, quantity := range []int64{0, 4, 5} {
		got, reason := quoteFor(offer, quantity, "pack-50g")
		if got != nil || (quantity > 0) != (reason != "") {
			t.Errorf("quantity %d: unexpected quote %+v, reason %q", quantity, got, reason)
		}
	}
}

func TestQuoteRespectsOrderTerms(t *testing.T) {
	offer := catalog.Offer{
		Unit: "kg", PackQuantity: 5,
		Prices: []catalog.Price{{MinQuantity: 5, UnitPriceKopecks: 120000}},
	}
	got, reason := quoteFor(offer, 10, "kg")
	if got == nil || got.TotalKopecks != 1200000 || reason != "" {
		t.Fatalf("two full packages: %+v, %q", got, reason)
	}
	if got, reason := quoteFor(offer, 7, "kg"); got != nil || !strings.Contains(reason, "5 кг") {
		t.Fatalf("partial package: %+v, %q", got, reason)
	}
	offer.QuoteRestriction = "Уточните применимую цену у поставщика."
	if got, reason := quoteFor(offer, 10, "kg"); got != nil || reason != offer.QuoteRestriction {
		t.Fatalf("price subject to confirmation: %+v, %q", got, reason)
	}
	if got, reason := quoteFor(offer, 0, ""); got != nil || reason != "" {
		t.Fatalf("no quote requested: %+v, %q", got, reason)
	}
}

func TestQuoteOnRequestFrom(t *testing.T) {
	offer := catalog.Offer{
		Unit: "kg", PackQuantity: 5, QuoteOnRequestFrom: 100,
		QuoteRestriction: "Запросите оптовую цену партии.",
		Prices:           []catalog.Price{{MinQuantity: 5, UnitPriceKopecks: 120000}},
	}
	for _, quantity := range []int64{10, 95} {
		got, reason := quoteFor(offer, quantity, "kg")
		if got == nil || got.TotalKopecks != quantity*120000 || reason != "" {
			t.Errorf("published price for %d kg: got %+v, %q", quantity, got, reason)
		}
	}
	for _, quantity := range []int64{100, 105} {
		if got, reason := quoteFor(offer, quantity, "kg"); got != nil || reason != offer.QuoteRestriction {
			t.Errorf("%d kg requires a quote: got %+v, %q", quantity, got, reason)
		}
	}
	if got, reason := quoteFor(offer, 100, "pack-50g"); got != nil || !strings.Contains(reason, "кг") {
		t.Errorf("different units must be resolved first: got %+v, %q", got, reason)
	}
}
