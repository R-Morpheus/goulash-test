package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"goulash-test/internal/catalog"
	"goulash-test/internal/pricing"
	"goulash-test/internal/testutil/testpostgres"
)

func databaseAPI(t *testing.T) (http.Handler, *catalog.Store) {
	t.Helper()
	ctx, pool := testpostgres.New(t)
	store := &catalog.Store{Pool: pool}
	if err := store.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	return New(store, false), store
}

func getCatalogJSON(t *testing.T, handler http.Handler, path string, status int, dest any) {
	t.Helper()
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
	if w.Code != status || !strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") {
		t.Fatalf("GET %s: %d %s", path, w.Code, w.Body)
	}
	if err := json.Unmarshal(w.Body.Bytes(), dest); err != nil {
		t.Fatalf("GET %s: %v", path, err)
	}
}

func TestCatalogHTTPWithPostgres(t *testing.T) {
	handler, store := databaseAPI(t)
	type page struct {
		Items     []pricing.EvaluatedOffer    `json:"items"`
		Suppliers map[string]catalog.Supplier `json:"suppliers"`
	}
	var search page
	params := url.Values{"q": {"ВОДА"}, "destination": {"Казань"}, "quantity": {"20"}, "unit": {"l"}, "offerUnit": {"l"}, "supplierId": {"demo-volna"}, "limit": {"1"}}
	getCatalogJSON(t, handler, "/api/v1/offers?"+params.Encode(), 200, &search)
	if len(search.Items) != 1 || len(search.Suppliers) != 1 {
		t.Fatalf("unexpected result counts: %d offers, %d suppliers", len(search.Items), len(search.Suppliers))
	}
	item := search.Items[0]
	if item.ID != "demo-volna-water" || item.Quote == nil || item.Quote.TotalKopecks != 62560 || item.Delivery == nil || item.Delivery.TotalWithDeliveryKopecks == nil || *item.Delivery.TotalWithDeliveryKopecks != 108560 {
		t.Fatalf("priced search: %+v", item)
	}
	var offer catalog.Offer
	getCatalogJSON(t, handler, "/api/v1/offers/"+item.ID, 200, &offer)
	if offer.ID != item.ID || len(offer.Prices) != 2 || offer.SupplierID != item.SupplierID {
		t.Fatalf("offer detail: %+v", offer)
	}
	var supplier catalog.Supplier
	getCatalogJSON(t, handler, "/api/v1/suppliers/"+offer.SupplierID, 200, &supplier)
	if supplier.ID != "demo-volna" || supplier.Profile == nil || supplier.Profile.WarehouseCity != "kazan" || search.Suppliers[supplier.ID].Name != supplier.Name {
		t.Fatalf("supplier detail and search disagree: %+v", supplier)
	}
	var empty page
	getCatalogJSON(t, handler, "/api/v1/offers?q=___", 200, &empty)
	if empty.Items == nil || len(empty.Items) != 0 || empty.Suppliers == nil || len(empty.Suppliers) != 0 {
		t.Fatalf("empty results must serialize as [] and {}: %+v", empty)
	}
	for _, path := range []string{"/api/v1/offers/missing", "/api/v1/suppliers/missing"} {
		var problem struct {
			Error string `json:"error"`
		}
		getCatalogJSON(t, handler, path, 404, &problem)
		if problem.Error == "" {
			t.Errorf("GET %s returned empty error", path)
		}
	}
	var ready struct {
		Status string `json:"status"`
	}
	getCatalogJSON(t, handler, "/health/ready", 200, &ready)
	if ready.Status != "ok" {
		t.Fatalf("ready = %+v", ready)
	}
	store.Pool.Close()
	for _, route := range []struct {
		path string
		want int
	}{{"/health/ready", 503}, {"/api/v1/offers", 500}, {"/api/v1/offers/demo-volna-water", 500}, {"/api/v1/suppliers/demo-volna", 500}} {
		var problem struct {
			Error string `json:"error"`
		}
		getCatalogJSON(t, handler, route.path, route.want, &problem)
		if problem.Error == "" {
			t.Errorf("no error for %s with unavailable storage", route.path)
		}
	}
	var live struct {
		Status string `json:"status"`
	}
	getCatalogJSON(t, handler, "/health/live", 200, &live)
	if live.Status != "ok" {
		t.Fatalf("liveness must be independent from database: %+v", live)
	}
}

func TestPurchaseHTTPWorkflowWithPostgres(t *testing.T) {
	handler, _ := databaseAPI(t)
	const input = `{"name":"Вода на неделю","destination":"kazan","quantity":20,"unit":"l","offerId":"demo-volna-water"}`
	created := purchaseRequest(t, handler, "POST", purchasePath, input, nil)
	if created.Code != 201 || len(created.Result().Cookies()) != 1 {
		t.Fatalf("creation: %d %s", created.Code, created.Body)
	}
	cookie := created.Result().Cookies()[0]
	path := created.Header().Get("Location")
	if !strings.HasPrefix(path, purchasePath+"/") {
		t.Fatalf("invalid purchase location: %q", path)
	}
	candidatePath := path + "/candidates/demo-belyi-ambar"
	request := func(method, path, body string, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := purchaseRequest(t, handler, method, path, body, cookie)
		if w.Code != want {
			t.Fatalf("%s %s: got %d %s, want %d", method, path, w.Code, w.Body, want)
		}
		return w
	}
	added := request("PUT", candidatePath, `{"offerId":"demo-belyi-ambar-water"}`, 200)
	var candidate candidateResponse
	if err := json.Unmarshal(added.Body.Bytes(), &candidate); err != nil {
		t.Fatal(err)
	}
	if candidate.Version <= 0 || candidate.Supplier.ID != "demo-belyi-ambar" || candidate.Offer.Delivery == nil || candidate.Offer.Delivery.ToCity != "kazan" {
		t.Fatalf("candidate: %+v", candidate)
	}
	patch := fmt.Sprintf(`{"version":%d,"status":"contacted","note":"Перезвонить"}`, candidate.Version)
	request("PATCH", candidatePath, patch, 200)
	request("PATCH", candidatePath, patch, 409)
	detail := request("GET", path, "", 200)
	var purchase struct {
		CandidateCount int                 `json:"candidateCount"`
		Candidates     []candidateResponse `json:"candidates"`
	}
	if err := json.Unmarshal(detail.Body.Bytes(), &purchase); err != nil {
		t.Fatal(err)
	}
	if purchase.CandidateCount != 2 || len(purchase.Candidates) != 2 {
		t.Fatalf("unexpected purchase details: %+v", purchase)
	}
	var edited bool
	for _, c := range purchase.Candidates {
		if c.Supplier.ID == candidate.Supplier.ID {
			edited = c.Version > candidate.Version && c.Status == "contacted" && c.Note == "Перезвонить"
		}
	}
	if !edited {
		t.Fatalf("lost edit after stale request: %+v", purchase.Candidates)
	}
	var comparison struct {
		Items []pricing.ComparisonItem `json:"items"`
	}
	compare := request("GET", path+"/comparison", "", 200)
	if err := json.Unmarshal(compare.Body.Bytes(), &comparison); err != nil {
		t.Fatal(err)
	}
	if len(comparison.Items) != 2 {
		t.Fatalf("expected two suppliers: %+v", comparison)
	}
	expectedDeltas := map[string]int64{"demo-volna": 0, "demo-belyi-ambar": 1360}
	for _, row := range comparison.Items {
		want, ok := expectedDeltas[row.Supplier.ID]
		if !ok || row.Offer.Quote == nil || row.DeltaKopecks == nil || *row.DeltaKopecks != want {
			t.Fatalf("wrong comparison delta for %s: %+v", row.Supplier.ID, row)
		}
		delete(expectedDeltas, row.Supplier.ID)
	}
	request("DELETE", candidatePath, "", 204)
	detail = request("GET", path, "", 200)
	if err := json.Unmarshal(detail.Body.Bytes(), &purchase); err != nil {
		t.Fatal(err)
	}
	if purchase.CandidateCount != 1 || len(purchase.Candidates) != 1 || purchase.Candidates[0].Supplier.ID != "demo-volna" {
		t.Fatalf("wrong supplier after removal: %+v", purchase)
	}
	request("DELETE", candidatePath, "", 404)
	request("DELETE", path, "", 204)
	request("GET", path, "", 404)
}
