package httpapi

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"goulash-test/internal/catalog"
)

func TestInvalidSearchReturnsBadRequest(t *testing.T) {
	handler := New(&catalog.Store{}, false)
	for _, query := range []string{
		"offset=-1", "offset=text", "offset=2147483648", "offset=1&offset=2", "limit=0", "limit=101", "q=a&q=b", "q=%00", "destination=Madrid",
		"sort=", "sort=unknown", "sort=orders&sort=reviews",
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
