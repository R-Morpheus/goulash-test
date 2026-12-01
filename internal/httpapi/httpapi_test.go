package httpapi

import (
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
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

func TestInvalidSearchReturnsBadRequest(t *testing.T) {
	handler := New(&catalog.Store{}, false)
	for _, query := range []string{
		"offset=-1", "offset=text", "offset=2147483648", "offset=1&offset=2", "limit=0", "limit=101", "q=a&q=b", "q=%00", "destination=Madrid",
		"quantity=10", "unit=kg", "unit=kg&quantity=0", "quantity=1.5&unit=kg",
		"quantity=1000001&unit=kg", "quantity=1&unit=litre", "extra=yes",
	} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/v1/offers?"+query, nil))
		if w.Code != http.StatusBadRequest || !strings.Contains(w.Body.String(), `"error"`) {
			t.Errorf("query %q: HTTP %d: %s", query, w.Code, w.Body.String())
		}
	}
}

func TestStaticRoutes(t *testing.T) {
	handler := New(&catalog.Store{}, false)
	for _, tc := range []struct{ path, content string }{
		{"/health/live", `"status":"ok"`},
		{"/openapi.yaml", "openapi: 3.0.3"},
		{"/docs/", "SwaggerUIBundle"},
		{"/docs/assets/swagger-ui.css", ".swagger-ui"},
		{"/docs/assets/swagger-ui-bundle.js", "SwaggerUIBundle"},
	} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest(http.MethodGet, tc.path, nil))
		if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), tc.content) {
			t.Errorf("unexpected response for %s (HTTP %d)", tc.path, w.Code)
		}
	}
}

func TestBuiltWeb(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("GOULASH_WEB_DIR", dir)
	if err := os.Mkdir(filepath.Join(dir, "assets"), 0755); err != nil {
		t.Fatal(err)
	}
	for path, content := range map[string]string{
		"index.html":    "<html lang=\"ru\"><div id=\"root\"></div></html>",
		"assets/app.js": "document.getElementById('root')",
	} {
		if err := os.WriteFile(filepath.Join(dir, path), []byte(content), 0644); err != nil {
			t.Fatal(err)
		}
	}
	handler := New(&catalog.Store{}, false)
	for _, tc := range []struct {
		path   string
		status int
		text   string
	}{
		{"/?q=cocoa", http.StatusOK, "id=\"root\""},
		{"/assets/app.js", http.StatusOK, "document.getElementById"},
		{"/assets/missing.js", http.StatusNotFound, "404"},
		{"/api/v1/missing", http.StatusNotFound, "404"},
		{"/docs/", http.StatusOK, "SwaggerUIBundle"},
	} {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, tc.path, nil))
		if response.Code != tc.status || !strings.Contains(response.Body.String(), tc.text) {
			t.Errorf("%s returned %d: %s", tc.path, response.Code, response.Body)
		}
	}
}
