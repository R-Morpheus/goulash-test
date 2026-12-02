package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"goulash-test/internal/catalog"
)

type documentStore struct {
	offerStore
	supplier catalog.Supplier
}

func (s documentStore) GetSupplier(_ context.Context, id string) (catalog.Supplier, error) {
	if id != s.supplier.ID {
		return catalog.Supplier{}, pgx.ErrNoRows
	}
	return s.supplier, nil
}

func TestSupplierDocumentBelongsToPublishedDemoProfile(t *testing.T) {
	profile := &catalog.SupplierProfile{Demo: true, Documents: []catalog.SupplierDocument{
		{ID: "quality", Title: "Сертификат качества", Product: "Вода", Description: "Осмотр упаковки"},
	}}
	supplier := catalog.Supplier{ID: "example", Name: "Продавец <образец>", Profile: profile}
	mux := http.NewServeMux()
	registerOffers(mux, documentStore{supplier: supplier})
	doc := func(path string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/v1/suppliers/"+path, nil))
		return w
	}
	response := doc("example/documents/quality")
	if response.Code != http.StatusOK || response.Header().Get("Content-Type") != "text/html; charset=utf-8" {
		t.Fatalf("document content: %v", response.Result().Header)
	}
	for _, want := range []string{"Сертификат качества", "Продавец &lt;образец&gt;", "Вода", "Осмотр упаковки", "Демонстрационный образец"} {
		if !strings.Contains(response.Body.String(), want) {
			t.Errorf("missing document text %q", want)
		}
	}
	for _, path := range []string{"example/documents/missing", "other/documents/quality"} {
		if w := doc(path); w.Code != http.StatusNotFound {
			t.Errorf("%s returned %d", path, w.Code)
		}
	}
	profile.Demo = false
	if w := doc("example/documents/quality"); w.Code != http.StatusNotFound {
		t.Errorf("sample for non-demo seller returned %d", w.Code)
	}
}
