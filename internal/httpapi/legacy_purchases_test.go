package httpapi

import (
	"context"
	"github.com/golang-jwt/jwt/v5"
	"goulash-test/internal/catalog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

type legacyStub struct {
	key    []byte
	owner  string
	called bool
}

func (s *legacyStub) LegacyPurchaseKey(context.Context) ([]byte, error) { return s.key, nil }
func (s *legacyStub) RecoverBrowserPurchases(_ context.Context, buyer, session, owner string) (bool, error) {
	s.called = true
	if s.owner == "" {
		s.owner = owner
	}
	return s.owner == owner, nil
}

func TestOldSessionExchangeSurvivesDroppedCookie(t *testing.T) {
	old := &legacyStub{key: []byte("0123456789abcdef0123456789abcdef")}
	purchases := new(purchaseStub)
	mux := http.NewServeMux()
	registerPurchases(mux, purchases, true, old)
	now := time.Now()
	claims := jwt.RegisteredClaims{Subject: newUUID(), ID: newUUID(), Issuer: "goulash", Audience: jwt.ClaimStrings{"goulash-api"}, IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(time.Hour))}
	issue := func(key []byte, c jwt.RegisteredClaims) *http.Cookie {
		t.Helper()
		v, err := jwt.NewWithClaims(jwt.SigningMethodHS256, c).SignedString(key)
		if err != nil {
			t.Fatal(err)
		}
		return &http.Cookie{Name: oldSessionCookie, Value: v}
	}
	valid := issue(old.key, claims)
	var stable string
	for range 2 {
		res := purchaseRequest(t, mux, "GET", purchasePath, "", valid)
		var guest, removed *http.Cookie
		for _, cookie := range res.Result().Cookies() {
			switch cookie.Name {
			case ownerCookie:
				guest = cookie
			case oldSessionCookie:
				removed = cookie
			}
		}
		if guest == nil || res.Code != 200 || !guest.Secure || !guest.HttpOnly || guest.Path != purchasePath || guest.MaxAge <= 0 {
			t.Fatal("missing recovery cookie", res.Code)
		}
		if removed == nil || removed.MaxAge >= 0 {
			t.Fatal("old cookie retained")
		}
		if stable != "" && stable != guest.Value {
			t.Fatal("retry lost guest identity")
		}
		stable = guest.Value
	}
	expired := claims
	expired.ExpiresAt = jwt.NewNumericDate(now.Add(-time.Hour))
	for _, c := range []*http.Cookie{issue([]byte("alternate signing key"), claims), issue(old.key, expired)} {
		old.called = false
		res := purchaseRequest(t, mux, "GET", purchasePath, "", c)
		if old.called || res.Code != 200 || purchases.owner == old.owner {
			t.Fatal("invalid credential did not use guest flow")
		}
	}
}
func TestRetiredAccountRoutes(t *testing.T) {
	handler := New(&catalog.Store{}, false)
	for method, paths := range map[string][]string{"GET": {"/api/v1/me", "/api/v1/me/history"}, "POST": {"/api/v1/auth/register", "/api/v1/auth/login", "/api/v1/auth/demo", "/api/v1/auth/logout", "/api/v1/purchases/claim"}} {
		for _, p := range paths {
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, httptest.NewRequest(method, p, nil))
			if w.Code != 404 && w.Code != 405 {
				t.Errorf("route still active: %s %s => %d", method, p, w.Code)
			}
		}
	}
}
