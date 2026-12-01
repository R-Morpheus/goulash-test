package httpapi

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/mail"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"
	"goulash-test/internal/catalog"
)

const sessionCookie = "goulash_session"
const sessionLifetime = 7 * 24 * time.Hour
const authCookiePath = "/api/v1"

type buyerContextKey struct{}

type accountAPI struct {
	store         *catalog.Store
	key           []byte
	secureCookies bool
	throttle      credentialThrottle
}

// Bound password hashing work under concurrent requests, and limit attempts from
// one peer. Forwarded addresses are never accepted from an untrusted client.
type credentialThrottle struct {
	mu        sync.Mutex
	peers     map[string]attemptWindow
	lastSweep time.Time
	hashing   chan struct{}
}
type attemptWindow struct {
	count int
	end   time.Time
}

func (t *credentialThrottle) begin(peer string) bool {
	addr, _, err := net.SplitHostPort(peer)
	if err == nil {
		peer = addr
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	now := time.Now()
	if now.Sub(t.lastSweep) > time.Minute {
		for key, w := range t.peers {
			if !now.Before(w.end) {
				delete(t.peers, key)
			}
		}
		t.lastSweep = now
	}
	w, ok := t.peers[peer]
	if !ok && len(t.peers) >= 8192 {
		return false
	}
	if !now.Before(w.end) {
		w = attemptWindow{end: now.Add(5 * time.Minute)}
	}
	if w.count >= 30 {
		return false
	}
	select {
	case t.hashing <- struct{}{}:
		w.count++
		t.peers[peer] = w
		return true
	default:
		return false
	}
}

func privateChanges(next http.Handler) http.Handler {
	csrf := http.NewCrossOriginProtection()
	csrf.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		writeError(w, http.StatusForbidden, "cross-origin change forbidden")
	}))
	handler := csrf.Handler(next)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		handler.ServeHTTP(w, r)
	})
}

func (api *accountAPI) routes(root *http.ServeMux, purchases http.Handler) {
	account := http.NewServeMux()
	account.HandleFunc("POST /api/v1/auth/register", api.credentials)
	account.HandleFunc("POST /api/v1/auth/login", api.credentials)
	account.HandleFunc("POST /api/v1/auth/logout", api.logout)
	root.Handle("/api/v1/auth/", privateChanges(account))

	profile := http.NewServeMux()
	profile.HandleFunc("GET /api/v1/me", api.profile)
	profile.HandleFunc("PATCH /api/v1/me", api.editProfile)
	profile.HandleFunc("GET /api/v1/me/history", api.history)
	profile.HandleFunc("POST /api/v1/me/history", api.addHistory)
	protected := privateChanges(api.withBuyer(profile, true))
	root.Handle("/api/v1/me", protected)
	root.Handle("/api/v1/me/", protected)
	root.Handle("POST "+purchasePath+"/claim", privateChanges(api.withBuyer(http.HandlerFunc(api.claim), true)))
	optional := api.withBuyer(purchases, false)
	root.Handle(purchasePath, optional)
	root.Handle(purchasePath+"/", optional)
}

func (api *accountAPI) cookie(w http.ResponseWriter, r *http.Request, token string, maxAge int) {
	http.SetCookie(w, &http.Cookie{Name: sessionCookie, Value: token, Path: authCookiePath, MaxAge: maxAge, HttpOnly: true,
		Secure: r.TLS != nil || api.secureCookies, SameSite: http.SameSiteLaxMode})
}

func (api *accountAPI) claims(r *http.Request) (*jwt.RegisteredClaims, error) {
	cookie, err := r.Cookie(sessionCookie)
	if err != nil {
		return nil, err
	}
	if len(cookie.Value) > 2048 {
		return nil, errors.New("invalid session")
	}
	c := new(jwt.RegisteredClaims)
	_, err = jwt.ParseWithClaims(cookie.Value, c, func(*jwt.Token) (any, error) { return api.key, nil },
		jwt.WithValidMethods([]string{"HS256"}), jwt.WithIssuer("goulash"), jwt.WithAudience("goulash-api"), jwt.WithExpirationRequired(), jwt.WithIssuedAt())
	if err != nil || c.IssuedAt == nil || !validUUID(c.Subject) || !validUUID(c.ID) {
		return nil, errors.New("invalid session")
	}
	return c, nil
}

func (api *accountAPI) withBuyer(next http.Handler, required bool) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		c, err := api.claims(r)
		if errors.Is(err, http.ErrNoCookie) && !required {
			next.ServeHTTP(w, r)
			return
		}
		if err == nil {
			var buyer catalog.Buyer
			buyer, err = api.store.SessionBuyer(r.Context(), c.Subject, c.ID)
			if err == nil {
				next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), buyerContextKey{}, buyer)))
				return
			}
			if !errors.Is(err, pgx.ErrNoRows) {
				storeError(w, err)
				return
			}
		}
		if !errors.Is(err, http.ErrNoCookie) {
			api.cookie(w, r, "", -1)
		}
		writeError(w, http.StatusUnauthorized, "authentication required")
	})
}

func requestBuyer(r *http.Request) catalog.Buyer {
	buyer, _ := r.Context().Value(buyerContextKey{}).(catalog.Buyer)
	return buyer
}

func normalizeCity(raw string) (string, bool) {
	if raw == "" {
		return "", true
	}
	city := deliveryCity(raw)
	return city, city != ""
}

func (api *accountAPI) credentials(w http.ResponseWriter, r *http.Request) {
	register := r.URL.Path == "/api/v1/auth/register"
	var email, password, city string
	fields := map[string]any{"email": &email, "password": &password}
	if register {
		fields["city"] = &city
	}
	if !readFields(w, r, fields) {
		return
	}
	email = strings.ToLower(strings.TrimSpace(email))
	parsed, err := mail.ParseAddress(email)
	if err != nil || parsed.Address != email || len(email) > 254 || !validText(email, 254) {
		writeError(w, 400, "invalid email")
		return
	}
	if utf8.RuneCountInString(password) < 8 || len(password) > 72 || strings.ContainsRune(password, 0) {
		writeError(w, 400, "password must be at least 8 characters and at most 72 bytes")
		return
	}
	city, ok := normalizeCity(city)
	if !ok {
		writeError(w, 400, "unsupported city")
		return
	}
	if !api.throttle.begin(r.RemoteAddr) {
		w.Header().Set("Retry-After", "300")
		writeError(w, 429, "too many attempts, try later")
		return
	}
	defer func() { <-api.throttle.hashing }()
	var buyer catalog.Buyer
	sessionID := newUUID()
	now := time.Now().UTC().Truncate(time.Second)
	expiry := now.Add(sessionLifetime)
	if register {
		hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
		if err != nil {
			storeError(w, err)
			return
		}
		buyer, err = api.store.RegisterBuyer(r.Context(), email, city, hash, sessionID, expiry)
		if errors.Is(err, catalog.ErrEmailTaken) {
			writeError(w, 409, "email already registered")
			return
		}
		if err != nil {
			storeError(w, err)
			return
		}
	} else {
		var hash []byte
		buyer, hash, err = api.store.LoginRecord(r.Context(), email)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			storeError(w, err)
			return
		}
		// Perform the same bcrypt work for unknown addresses and incorrect passwords.
		if errors.Is(err, pgx.ErrNoRows) {
			hash = []byte("$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy")
		}
		if bcrypt.CompareHashAndPassword(hash, []byte(password)) != nil || buyer.ID == "" {
			writeError(w, 401, "invalid email or password")
			return
		}
		if err = api.store.StartSession(r.Context(), buyer.ID, sessionID, expiry); err != nil {
			storeError(w, err)
			return
		}
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{
		Issuer: "goulash", Audience: jwt.ClaimStrings{"goulash-api"}, Subject: buyer.ID, ID: sessionID,
		IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(expiry),
	})
	signed, err := token.SignedString(api.key)
	if err != nil {
		storeError(w, err)
		return
	}
	api.cookie(w, r, signed, int(sessionLifetime.Seconds()))
	status := http.StatusOK
	if register {
		status = http.StatusCreated
	}
	writeJSON(w, status, buyer)
}

func (api *accountAPI) logout(w http.ResponseWriter, r *http.Request) {
	c, err := api.claims(r)
	if err == nil {
		if err = api.store.EndSession(r.Context(), c.Subject, c.ID); err != nil {
			storeError(w, err)
			return
		}
	}
	api.cookie(w, r, "", -1)
	w.WriteHeader(http.StatusNoContent)
}

func (api *accountAPI) profile(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, requestBuyer(r))
}

func (api *accountAPI) editProfile(w http.ResponseWriter, r *http.Request) {
	var raw *string
	if !readFields(w, r, map[string]any{"city": &raw}) {
		return
	}
	if raw == nil {
		writeError(w, 400, "city is required")
		return
	}
	city, ok := normalizeCity(*raw)
	if !ok {
		writeError(w, 400, "unsupported city")
		return
	}
	b, err := api.store.SetBuyerCity(r.Context(), requestBuyer(r).ID, city)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, b)
}

func (api *accountAPI) history(w http.ResponseWriter, r *http.Request) {
	items, err := api.store.BuyerHistory(r.Context(), requestBuyer(r).ID)
	if err != nil {
		storeError(w, err)
		return
	}
	if items == nil {
		items = []catalog.SavedSearch{}
	}
	writeJSON(w, http.StatusOK, struct {
		Items []catalog.SavedSearch `json:"items"`
	}{items})
}

func searchDestination(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "":
		return "", true
	case "ru", "россия":
		return "RU", true
	default:
		return normalizeCity(raw)
	}
}

func (api *accountAPI) addHistory(w http.ResponseWriter, r *http.Request) {
	var v catalog.SavedSearch
	if !readFields(w, r, map[string]any{"query": &v.Query, "category": &v.Category, "destination": &v.Destination,
		"quantity": &v.Quantity, "unit": &v.Unit, "offerUnit": &v.OfferUnit}) {
		return
	}
	v.Query = strings.TrimSpace(v.Query)
	var destinationOK bool
	v.Destination, destinationOK = searchDestination(v.Destination)
	if !validText(v.Query, 160) || (v.Category != "" && v.Category != "bakery-ingredients") || !destinationOK || v.Quantity < 0 || v.Quantity > 1_000_000 ||
		(v.Quantity == 0 && v.Unit != "") || (v.Quantity > 0 && !supportedUnit(v.Unit)) || (v.OfferUnit != "" && !supportedUnit(v.OfferUnit)) {
		writeError(w, 400, "invalid search filters")
		return
	}
	if err := api.store.SaveBuyerSearch(r.Context(), requestBuyer(r).ID, v); err != nil {
		storeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (api *accountAPI) claim(w http.ResponseWriter, r *http.Request) {
	guest := readGuestToken(r)
	if len(guest) > 0 {
		err := api.store.ClaimPurchases(r.Context(), requestBuyer(r).ID, guestOwner(guest))
		if err != nil {
			storeError(w, err)
			return
		}
		http.SetCookie(w, &http.Cookie{Name: ownerCookie, Path: purchasePath, MaxAge: -1, HttpOnly: true, Secure: r.TLS != nil || api.secureCookies, SameSite: http.SameSiteLaxMode})
	}
	w.WriteHeader(http.StatusNoContent)
}
