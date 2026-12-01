package httpapi

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"net/http"

	"github.com/golang-jwt/jwt/v5"
)

const oldSessionCookie = "goulash_session"

type recoveredOwnerKey struct{}
type legacyPurchaseStore interface {
	LegacyPurchaseKey(context.Context) ([]byte, error)
	RecoverBrowserPurchases(context.Context, string, string, string) (bool, error)
}

func verifiedPurchaseSession(value string, key []byte) *jwt.RegisteredClaims {
	if len(value) > 2048 || len(key) != 32 {
		return nil
	}
	var c jwt.RegisteredClaims
	_, err := jwt.ParseWithClaims(value, &c, func(*jwt.Token) (any, error) { return key, nil },
		jwt.WithValidMethods([]string{"HS256"}), jwt.WithIssuer("goulash"), jwt.WithAudience("goulash-api"),
		jwt.WithExpirationRequired(), jwt.WithIssuedAt())
	if err != nil || c.IssuedAt == nil || !validUUID(c.Subject) || !validUUID(c.ID) {
		return nil
	}
	return &c
}

func recoverBrowserPurchases(next http.Handler, store legacyPurchaseStore, secure bool) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cookie, err := r.Cookie(oldSessionCookie)
		if err != nil {
			next.ServeHTTP(w, r)
			return
		}
		key, err := store.LegacyPurchaseKey(r.Context())
		if err != nil {
			storeError(w, err)
			return
		}
		if c := verifiedPurchaseSession(cookie.Value, key); c != nil {
			token := readGuestToken(r)
			if token == nil {
				// Repeat the same exchange if the response setting the cookie is lost.
				mac := hmac.New(sha256.New, key)
				mac.Write([]byte("goulash/purchase-browser/v1/" + c.ID))
				token = mac.Sum(nil)
			}
			owner := guestOwner(token)
			recovered, err := store.RecoverBrowserPurchases(r.Context(), c.Subject, c.ID, owner)
			if err != nil {
				storeError(w, err)
				return
			}
			if recovered {
				setGuestCookie(w, r, token, secure)
				r = r.WithContext(context.WithValue(r.Context(), recoveredOwnerKey{}, owner))
			}
		}
		http.SetCookie(w, &http.Cookie{Name: oldSessionCookie, Path: "/api/v1", MaxAge: -1, HttpOnly: true,
			Secure: r.TLS != nil || secure, SameSite: http.SameSiteLaxMode})
		next.ServeHTTP(w, r)
	})
}
