package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"goulash-test/internal/catalog"
)

func TestBuyerAccountValidation(t *testing.T) {
	handler := New(&catalog.Store{}, make([]byte, 32), true)
	for _, tc := range []struct {
		method, path, body string
		status             int
	}{
		{"GET", "/api/v1/me", "", 401},
		{"GET", "/api/v1/me/history", "", 401},
		{"POST", purchasePath + "/claim", "", 401},
		{"POST", "/api/v1/auth/register", `{"email":"bad-address","password":"example-long"}`, 400},
		{"POST", "/api/v1/auth/login", `{"email":"person@example.org","password":"short"}`, 400},
		{"POST", "/api/v1/auth/register", `{"email":"person@example.org","password":"example-long","city":"unsupported"}`, 400},
		{"POST", "/api/v1/auth/register", `{"email":"person@example.org","password":"example-long","city":"kazan","city":"moscow"}`, 400},
		{"POST", "/api/v1/auth/logout", "", 204},
	} {
		r := httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body))
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != tc.status || w.Header().Get("Cache-Control") != "private, no-store" {
			t.Errorf("%s %s got %d: %s", tc.method, tc.path, w.Code, w.Body)
		}
	}
	r := httptest.NewRequest("POST", "/api/v1/auth/logout", nil)
	r.Header.Set("Origin", "https://different.example")
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatalf("cross-origin operation got %d", w.Code)
	}
}

func TestBuyerTokenClaims(t *testing.T) {
	key := []byte("00000000000000000000000000000000")
	api := accountAPI{key: key, secureCookies: true}
	now := time.Now()
	valid := jwt.RegisteredClaims{Issuer: "goulash", Audience: jwt.ClaimStrings{"goulash-api"}, ID: newUUID(), Subject: newUUID(), IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(time.Hour))}
	for _, tc := range []struct {
		name      string
		change    func(*jwt.RegisteredClaims)
		key       []byte
		wantValid bool
	}{
		{"session", nil, key, true},
		{"wrong signing key", nil, []byte("10000000000000000000000000000000"), false},
		{"old session", func(c *jwt.RegisteredClaims) { c.ExpiresAt = jwt.NewNumericDate(now.Add(-time.Hour)) }, key, false},
		{"missing expiration", func(c *jwt.RegisteredClaims) { c.ExpiresAt = nil }, key, false},
		{"wrong audience", func(c *jwt.RegisteredClaims) { c.Audience = jwt.ClaimStrings{"another-service"} }, key, false},
	} {
		c := valid
		if tc.change != nil {
			tc.change(&c)
		}
		value, err := jwt.NewWithClaims(jwt.SigningMethodHS256, c).SignedString(tc.key)
		if err != nil {
			t.Fatal(err)
		}
		w := httptest.NewRecorder()
		r := httptest.NewRequest("GET", "/api/v1/me", nil)
		api.cookie(w, r, value, int(sessionLifetime.Seconds()))
		cookie := w.Result().Cookies()[0]
		if !cookie.HttpOnly || !cookie.Secure || cookie.Path != authCookiePath || cookie.SameSite != http.SameSiteLaxMode {
			t.Fatal("cookie protections", cookie.Name)
		}
		r.AddCookie(cookie)
		_, err = api.claims(r)
		if (err == nil) != tc.wantValid {
			t.Errorf("%s validity: %v", tc.name, err)
		}
	}
}

func TestGuestCookieBehindTLSProxy(t *testing.T) {
	mux := http.NewServeMux()
	registerPurchases(mux, new(purchaseStub), true)
	w := purchaseRequest(t, mux, "GET", "http://example.test"+purchasePath, "", nil)
	cookies := w.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Name != ownerCookie || !cookies[0].Secure || !cookies[0].HttpOnly {
		t.Fatalf("guest cookie lacks reverse-proxy protection")
	}
}

func TestCanonicalSearchHistoryDestination(t *testing.T) {
	for raw, want := range map[string]string{" ": "", " RU ": "RU", "Россия": "RU", "кАзАнЬ": "kazan", "Москва": "moscow", " sAint-Petersburg ": "saint-petersburg"} {
		got, ok := searchDestination(raw)
		if !ok || got != want {
			t.Errorf("%q => %q, valid %t", raw, got, ok)
		}
	}
	if _, ok := searchDestination("Париж"); ok {
		t.Fatal("accepted unsupported destination")
	}
}
