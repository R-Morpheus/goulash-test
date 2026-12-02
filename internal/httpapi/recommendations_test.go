package httpapi

import (
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"goulash-test/internal/catalog"
	"goulash-test/internal/pricing"
)

const recommendationPath = "/api/v1/recommendations"

type recommendationsResponse struct {
	Items []pricing.Recommendation `json:"items"`
}

func TestRecommendationFiltersAndEmptyQuery(t *testing.T) {
	// Invalid or empty searches must not need a database connection.
	handler := New(&catalog.Store{}, false)
	for _, raw := range []string{"", "q=%20", "quantity=10&unit=kg", "q=%2A%2A"} {
		var got recommendationsResponse
		getCatalogJSON(t, handler, recommendationPath+"?"+raw, http.StatusOK, &got)
		if got.Items == nil || len(got.Items) != 0 {
			t.Errorf("%s: expected empty JSON array, got %+v", raw, got)
		}
	}
	for _, raw := range []string{"limit=1", "offset=0", "sort=orders", "quantity=1", "unit=kg", "q=a&q=b", "destination=Madrid", "offerUnit=bag"} {
		var problem struct{ Error string }
		getCatalogJSON(t, handler, recommendationPath+"?"+raw, http.StatusBadRequest, &problem)
		if problem.Error == "" {
			t.Errorf("%s: missing error message", raw)
		}
	}
}

func TestRecommendAcrossEntireCatalogWithPostgres(t *testing.T) {
	handler, store := databaseAPI(t)
	const product = "Гречка ядрица контрольная"
	now := time.Now().UTC()
	for _, fixture := range []struct {
		id    string
		count int
		price int64
	}{{"early-supplier", 105, 12700}, {"zz-best-supplier", 1, 9600}} {
		supplier := catalog.Supplier{ID: fixture.id, Name: fixture.id, ContactEmail: "sales@example.org",
			SourceURL: "https://example.org/price", DeliveryScope: "RU", CheckedAt: now}
		offers := make([]catalog.Offer, fixture.count)
		for i := range offers {
			offers[i] = catalog.Offer{ID: fmt.Sprintf("%s-%03d", fixture.id, i), SupplierID: fixture.id,
				Name: product, Category: "тестовые крупы", Unit: "kg", SourceURL: supplier.SourceURL, CheckedAt: now,
				Prices: []catalog.Price{{MinQuantity: 1, UnitPriceKopecks: fixture.price}}}
		}
		if err := store.Import(t.Context(), catalog.ImportData{Supplier: supplier, Offers: offers}); err != nil {
			t.Fatal(err)
		}
	}
	params := url.Values{"q": {product}, "destination": {"kazan"}, "offerUnit": {"kg"}, "quantity": {"10"}, "unit": {"kg"}}
	var page struct{ Items []pricing.EvaluatedOffer }
	getCatalogJSON(t, handler, "/api/v1/offers?limit=100&"+params.Encode(), http.StatusOK, &page)
	if len(page.Items) != 100 || page.Items[99].SupplierID != "early-supplier" {
		t.Fatal("regression fixture must put the cheapest supplier beyond the catalog's largest page")
	}
	var got recommendationsResponse
	getCatalogJSON(t, handler, recommendationPath+"?"+params.Encode(), http.StatusOK, &got)
	if len(got.Items) != 2 || got.Items[0].Supplier.ID != "zz-best-supplier" || got.Items[1].Supplier.ID != "early-supplier" {
		t.Fatalf("wrong recommendations: %+v", got)
	}
	first := got.Items[0]
	if first.Offer.ID != "zz-best-supplier-000" || first.Offer.Quote == nil || first.Offer.Quote.TotalKopecks != 96000 ||
		len(first.Reasons) == 0 || first.Caveats == nil || !strings.Contains(first.Supplier.ContactEmail, "@") {
		t.Errorf("missing quote, details or explanation: %+v", first)
	}
	params.Set("supplierId", "early-supplier")
	getCatalogJSON(t, handler, recommendationPath+"?"+params.Encode(), http.StatusOK, &got)
	if len(got.Items) != 1 || got.Items[0].Supplier.ID != "early-supplier" {
		t.Errorf("supplier filter: %+v", got.Items)
	}
	params.Set("offerUnit", "l")
	getCatalogJSON(t, handler, recommendationPath+"?"+params.Encode(), http.StatusOK, &got)
	if got.Items == nil || len(got.Items) != 0 {
		t.Errorf("unit filter: %+v", got.Items)
	}
	store.Pool.Close()
	getCatalogJSON(t, handler, recommendationPath+"?q=water", http.StatusInternalServerError, &map[string]string{})
}
