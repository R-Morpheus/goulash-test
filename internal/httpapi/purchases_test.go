package httpapi

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"goulash-test/internal/catalog"
)

type purchaseStub struct {
	purchaseStore
	owner string
	input catalog.PurchaseInput
	patch catalog.CandidatePatch
}

func (s *purchaseStub) ListPurchases(_ context.Context, owner string) ([]catalog.Purchase, error) {
	s.owner = owner
	return nil, nil
}

func (s *purchaseStub) CreatePurchase(_ context.Context, owner string, input catalog.PurchaseInput) (catalog.PurchaseDetail, error) {
	s.owner, s.input = owner, input
	return catalog.PurchaseDetail{
		Purchase: catalog.Purchase{ID: input.ID, Name: input.Name, Quantity: input.Quantity, Unit: input.Unit, CandidateCount: 1},
		Candidates: []catalog.Candidate{{
			Offer:  catalog.Offer{ID: input.OfferID, Unit: "kg", Prices: []catalog.Price{{MinQuantity: 1, UnitPriceKopecks: 250}}},
			Status: "new", Version: 1,
		}},
	}, nil
}

func (s *purchaseStub) UpdateCandidate(_ context.Context, owner, id, supplier string, p catalog.CandidatePatch) (catalog.Candidate, error) {
	s.owner, s.patch = owner, p
	return catalog.Candidate{}, catalog.ErrCandidateConflict
}

func purchaseRequest(t *testing.T, h http.Handler, method, url, body string, cookie *http.Cookie) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, url, strings.NewReader(body))
	if cookie != nil {
		r.AddCookie(cookie)
	}
	if body != "" {
		r.Header.Set("Content-Type", "application/json; charset=utf-8")
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatalf("%s %s: missing private cache policy", method, url)
	}
	return w
}

func TestPurchaseCookieAndQuote(t *testing.T) {
	s := new(purchaseStub)
	mux := http.NewServeMux()
	registerPurchases(mux, s, false, nil)
	list := purchaseRequest(t, mux, "GET", "https://example.test"+purchasePath, "", nil)
	cookies := list.Result().Cookies()
	if list.Code != 200 || strings.TrimSpace(list.Body.String()) != `{"items":[]}` || len(cookies) != 1 {
		t.Fatalf("list: %d %s", list.Code, list.Body)
	}
	cookie := cookies[0]
	token, err := base64.RawURLEncoding.Strict().DecodeString(cookie.Value)
	hash := sha256.Sum256(token)
	if err != nil || len(token) != 32 || s.owner != hex.EncodeToString(hash[:]) ||
		cookie.MaxAge != 180*24*60*60 || !cookie.HttpOnly || !cookie.Secure || cookie.SameSite != http.SameSiteLaxMode || cookie.Path != purchasePath {
		t.Fatal("invalid anonymous session")
	}
	owner := s.owner
	create := purchaseRequest(t, mux, "POST", purchasePath, `{"name":" Какао ","quantity":10,"unit":"kg","offerId":"cocoa"}`, cookie)
	if create.Code != 201 || create.Header().Get("Location") != purchasePath+"/"+s.input.ID || !validUUID(s.input.ID) ||
		len(create.Result().Cookies()) != 0 || s.owner != owner || s.input.Name != "Какао" {
		t.Fatalf("create: %d %s", create.Code, create.Body)
	}
	var detail struct {
		ID         string              `json:"id"`
		Candidates []candidateResponse `json:"candidates"`
	}
	if err := json.Unmarshal(create.Body.Bytes(), &detail); err != nil || len(detail.Candidates) != 1 || detail.ID != s.input.ID {
		t.Fatalf("purchase detail: %+v, %v", detail, err)
	}
	entry := detail.Candidates[0]
	if entry.Status != "new" || entry.Version != 1 || entry.Offer.ID != "cocoa" ||
		entry.Offer.Quote == nil || entry.Offer.Quote.TotalKopecks != 2500 {
		t.Fatalf("saved quote: %+v", entry)
	}
	list2 := purchaseRequest(t, mux, "GET", purchasePath, "", &http.Cookie{Name: ownerCookie, Value: "broken"})
	if s.owner == owner || len(list2.Result().Cookies()) != 1 || list2.Result().Cookies()[0].Secure {
		t.Fatal("first-time HTTP visitor must receive a separate usable session")
	}
}

func TestPurchaseRequestsRejectInvalidInput(t *testing.T) {
	mux := http.NewServeMux()
	registerPurchases(mux, nil, false, nil) // Invalid requests must never access the store.
	cookie := &http.Cookie{Name: ownerCookie, Value: base64.RawURLEncoding.EncodeToString(make([]byte, 32))}
	const candidate = purchasePath + "/12345678-1234-4234-8123-123456789abc/candidates/sample"
	for _, tc := range []struct {
		method, path, body string
		want               int
	}{
		{"POST", purchasePath, `{}`, 400},
		{"POST", purchasePath, `{"name":" "}`, 400},
		{"POST", purchasePath, `{"name":"Какао","id":"other"}`, 400},
		{"POST", purchasePath, `{"name":"какао","destination":"London"}`, 400},
		{"POST", purchasePath, `{"name":"какао","quantity":0,"unit":"kg"}`, 400},
		{"POST", purchasePath, `{"name":"какао","quantity":1}`, 400},
		{"POST", purchasePath, `{"name":"какао","unit":"kg"}`, 400},
		{"POST", purchasePath, `{"name":"какао","offerId":null}`, 400},
		{"POST", purchasePath, `{"name":"какао","owner":"sample"}`, 400},
		{"POST", purchasePath, `{"name":"какао","name":"второй"}`, 400},
		{"POST", purchasePath, `{"name":"какао"}{}`, 400},
		{"POST", purchasePath, `[]`, 400},
		{"POST", purchasePath, `{"name":"` + strings.Repeat("x", 33<<10) + `"}`, 413},
		{"PUT", candidate, `{"offerId":""}`, 400},
		{"PATCH", candidate, `{"version":1}`, 400},
		{"PATCH", candidate, `{"status":"new"}`, 400},
		{"PATCH", candidate, `{"version":1,"status":"sent"}`, 400},
		{"PATCH", candidate, `{"version":2,"note":"\u0000"}`, 400},
		{"PATCH", candidate, `{"version":2,"note":"` + strings.Repeat("я", 2001) + `"}`, 400},
		{"DELETE", purchasePath + "/broken", "", 404},
	} {
		w := purchaseRequest(t, mux, tc.method, tc.path, tc.body, cookie)
		if w.Code != tc.want {
			t.Errorf("%s %s: %d, want %d", tc.method, tc.path, w.Code, tc.want)
		}
	}

	w := purchaseRequest(t, mux, "POST", purchasePath, "", nil)
	if w.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("missing JSON content-type: %d", w.Code)
	}
}

func TestCandidateConflictAndOrigin(t *testing.T) {
	s := new(purchaseStub)
	mux := http.NewServeMux()
	registerPurchases(mux, s, false, nil)
	const detail = purchasePath + "/12345678-1234-4234-8123-123456789abc"
	const candidate = detail + "/candidates/sample"
	const patch = `{"version":2,"status":"awaiting_quote","note":""}`
	cookie := &http.Cookie{Name: ownerCookie, Value: base64.RawURLEncoding.EncodeToString(make([]byte, 32))}
	for _, route := range []struct{ method, path string }{
		{"GET", detail}, {"DELETE", detail}, {"PUT", candidate}, {"PATCH", candidate}, {"DELETE", candidate},
	} {
		w := purchaseRequest(t, mux, route.method, route.path, "", nil)
		if w.Code != 404 {
			t.Errorf("visitor without cookie at %s %s: %d", route.method, route.path, w.Code)
		}
	}
	r := httptest.NewRequest("PATCH", candidate, strings.NewReader(patch))
	r.Header.Set("Origin", "https://elsewhere.test")
	r.Header.Set("Content-Type", "application/json")
	r.AddCookie(cookie)
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	if w.Code != 403 || w.Header().Get("Cache-Control") != "private, no-store" || s.owner != "" {
		t.Fatal("foreign-origin write reached store or returned unexpected response")
	}
	w = purchaseRequest(t, mux, "PATCH", candidate, patch, cookie)
	if w.Code != 409 || s.patch.Version != 2 || s.patch.Status == nil || *s.patch.Status != "awaiting_quote" ||
		s.patch.Note == nil || *s.patch.Note != "" {
		t.Fatalf("conflicting edit: %+v, response %d", s.patch, w.Code)
	}
}

func TestGuestCookieBehindTLSProxy(t *testing.T) {
	mux := http.NewServeMux()
	registerPurchases(mux, new(purchaseStub), true, nil)
	w := purchaseRequest(t, mux, "GET", "http://example.test"+purchasePath, "", nil)
	cookies := w.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Name != ownerCookie || !cookies[0].Secure || !cookies[0].HttpOnly {
		t.Fatalf("guest cookie lacks reverse-proxy protection")
	}
}
