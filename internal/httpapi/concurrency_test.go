package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"goulash-test/internal/pricing"
)

// All clients search for the same offer. Their lot, discount tier and shipping
// route belong to their individual request even while the handler is shared.
func TestConcurrentCatalogSearchKeepsLotPerRequest(t *testing.T) {
	handler, _ := databaseAPI(t)
	const path = "/api/v1/offers?q=вода&supplierId=demo-volna&offerUnit=l"
	for _, tc := range []struct {
		city                          string
		quantity, unitPrice, shipping int64
	}{
		{"kazan", 20, 3128, 46000},
		{"moscow", 60, 2924, 133000},
		{"saint-petersburg", 59, 3128, 157200},
		{"moscow", 0, 0, 0},
	} {
		t.Run(fmt.Sprintf("%s-%dL", tc.city, tc.quantity), func(t *testing.T) {
			t.Parallel()
			request := path + "&destination=" + tc.city
			if tc.quantity > 0 {
				request += fmt.Sprintf("&quantity=%d&unit=l", tc.quantity)
			}
			for range 8 {
				var page struct{ Items []pricing.EvaluatedOffer }
				getCatalogJSON(t, handler, request, http.StatusOK, &page)
				if len(page.Items) != 1 || page.Items[0].ID != "demo-volna-water" {
					t.Fatalf("unexpected offers: %+v", page.Items)
				}
				offer := page.Items[0]
				if tc.quantity == 0 {
					if offer.Quote != nil || offer.Delivery != nil {
						t.Fatalf("received another client's calculation: %+v, %+v", offer.Quote, offer.Delivery)
					}
					continue
				}
				total := tc.quantity * tc.unitPrice
				q, d := offer.Quote, offer.Delivery
				if q == nil || q.Quantity != tc.quantity || q.UnitPriceKopecks != tc.unitPrice || q.TotalKopecks != total {
					t.Fatalf("wrong lot: %+v", q)
				}
				if d == nil || d.ToCity != tc.city || d.CostKopecks != tc.shipping ||
					d.TotalWithDeliveryKopecks == nil || *d.TotalWithDeliveryKopecks != total+tc.shipping {
					t.Fatalf("wrong delivery: %+v", d)
				}
			}
		})
	}
}
