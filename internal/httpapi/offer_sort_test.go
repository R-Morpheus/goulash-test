package httpapi

import (
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"testing"
	"time"

	"goulash-test/internal/catalog"
)

func TestSortOffersAcrossPagesWithPostgres(t *testing.T) {
	handler, store := databaseAPI(t)
	const product = "Контрольная ржаная мука"
	now := time.Now().UTC()
	fixtures := []struct {
		id        string
		priceDate string
		profile   *catalog.SupplierProfile
	}{
		{"a", "", nil},
		{"b", "2026-03-20", &catalog.SupplierProfile{}},
		{"c", "2026-09-10", &catalog.SupplierProfile{Reviews: []catalog.Review{}, OrderCount: new(int64(0))}},
		{"d", "", &catalog.SupplierProfile{Reviews: []catalog.Review{{Rating: 5}}, OrderCount: new(int64(12))}},
		{"e", "2026-09-10", &catalog.SupplierProfile{Reviews: []catalog.Review{{Rating: 4}, {Rating: 4}, {Rating: 5}}, OrderCount: new(int64(90))}},
		{"f", "2026-11-29", &catalog.SupplierProfile{Reviews: []catalog.Review{{Rating: 5}, {Rating: 5}}, OrderCount: new(int64(12))}},
	}
	for _, fixture := range fixtures {
		supplier := catalog.Supplier{ID: fixture.id, Name: fixture.id, SourceURL: "https://example.test/catalog", CheckedAt: now, Profile: fixture.profile}
		offer := catalog.Offer{ID: fixture.id, SupplierID: fixture.id, Name: product, Category: "Мука", Unit: "kg", PriceListDate: fixture.priceDate, SourceURL: supplier.SourceURL, CheckedAt: now}
		if err := store.Import(t.Context(), catalog.ImportData{Supplier: supplier, Offers: []catalog.Offer{offer}}); err != nil {
			t.Fatal(err)
		}
	}
	for sort, want := range map[string][]string{
		"default": {"a", "b", "c", "d", "e", "f"},
		"rating":  {"f", "d", "e", "a", "b", "c"},
		"reviews": {"e", "f", "d", "a", "b", "c"},
		"orders":  {"e", "d", "f", "c", "a", "b"},
		"recent":  {"f", "c", "e", "b", "a", "d"},
	} {
		t.Run(sort, func(t *testing.T) {
			var got []string
			for offset := 0; offset < len(fixtures); offset += 2 {
				var page struct {
					Items      []catalog.Offer
					Suppliers  map[string]catalog.Supplier
					NextOffset *int
				}
				params := url.Values{"q": {product}, "sort": {sort}, "limit": {"2"}, "offset": {strconv.Itoa(offset)}}
				getCatalogJSON(t, handler, "/api/v1/offers?"+params.Encode(), http.StatusOK, &page)
				if offset+2 < len(fixtures) && (page.NextOffset == nil || *page.NextOffset != offset+2) || offset+2 == len(fixtures) && page.NextOffset != nil {
					t.Fatalf("unexpected next offset after %d", offset)
				}
				for _, item := range page.Items {
					got = append(got, item.ID)
					if item.ID == "b" && page.Suppliers[item.SupplierID].Profile.OrderCount != nil {
						t.Fatal("unknown order count reported as known")
					}
					if item.ID == "c" {
						if count := page.Suppliers[item.SupplierID].Profile.OrderCount; count == nil || *count != 0 {
							t.Fatal("known zero order count was lost")
						}
					}
				}
			}
			if !slices.Equal(got, want) {
				t.Fatalf("sorting %s: got %v, want %v", sort, got, want)
			}
		})
	}
}
