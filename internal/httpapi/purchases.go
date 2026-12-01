package httpapi

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"strings"
	"unicode/utf8"

	"goulash-test/internal/catalog"
	"goulash-test/internal/pricing"
)

const purchasePath = "/api/v1/purchases"
const ownerCookie = "goulash_purchases"

type purchaseStore interface {
	GetDispatch(context.Context, string, string) (*catalog.DispatchJob, error)
	QueueDispatch(context.Context, string, string, string, string) (*catalog.DispatchJob, error)
	ListPurchases(context.Context, string) ([]catalog.Purchase, error)
	GetPurchase(context.Context, string, string) (catalog.PurchaseDetail, error)
	RepeatPurchase(context.Context, string, string, string) (bool, error)
	CreatePurchase(context.Context, string, catalog.PurchaseInput) (catalog.PurchaseDetail, error)
	PutCandidate(context.Context, string, string, string, string) (catalog.Candidate, error)
	UpdateCandidate(context.Context, string, string, string, catalog.CandidatePatch) (catalog.Candidate, error)
	DeleteCandidate(context.Context, string, string, string) error
	DeletePurchase(context.Context, string, string) error
}

type purchaseAPI struct {
	store         purchaseStore
	secureCookies bool
}

func registerPurchases(mux *http.ServeMux, store purchaseStore, secureCookies bool, legacy legacyPurchaseStore) {
	api := purchaseAPI{store: store, secureCookies: secureCookies}
	routes := http.NewServeMux()
	routes.HandleFunc("GET "+purchasePath, api.list)
	routes.HandleFunc("POST "+purchasePath, api.create)
	routes.HandleFunc("GET "+purchasePath+"/{id}", api.detail)
	routes.HandleFunc("GET "+purchasePath+"/{id}/comparison", api.comparison)
	routes.HandleFunc("POST "+purchasePath+"/{id}/repeat", api.repeat)
	routes.HandleFunc("GET "+purchasePath+"/{id}/dispatch", api.dispatchStatus)
	routes.HandleFunc("POST "+purchasePath+"/{id}/dispatch", api.dispatch)
	routes.HandleFunc("DELETE "+purchasePath+"/{id}", api.deletePurchase)
	const candidatePath = purchasePath + "/{id}/candidates/{supplierId}"
	routes.HandleFunc("PUT "+candidatePath, api.putCandidate)
	routes.HandleFunc("PATCH "+candidatePath, api.updateCandidate)
	routes.HandleFunc("DELETE "+candidatePath, api.deleteCandidate)
	var next http.Handler = routes
	if legacy != nil {
		next = recoverBrowserPurchases(next, legacy, secureCookies)
	}
	csrf := http.NewCrossOriginProtection()
	csrf.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		writeError(w, http.StatusForbidden, "cross-origin change forbidden")
	}))
	protected := csrf.Handler(next)
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		protected.ServeHTTP(w, r)
	})
	mux.Handle(purchasePath, handler)
	mux.Handle(purchasePath+"/", handler)
}

// Only the digest reaches PostgreSQL. Paths to saved purchases never contain the owner's token.
func readGuestToken(r *http.Request) []byte {
	c, err := r.Cookie(ownerCookie)
	if err != nil || len(c.Value) != 43 {
		return nil
	}
	token, err := base64.RawURLEncoding.Strict().DecodeString(c.Value)
	if err != nil || len(token) != 32 {
		return nil
	}
	return token
}

func guestOwner(token []byte) string {
	hash := sha256.Sum256(token)
	return hex.EncodeToString(hash[:])
}

func (api purchaseAPI) purchaseOwner(w http.ResponseWriter, r *http.Request, create bool) string {
	if owner, ok := r.Context().Value(recoveredOwnerKey{}).(string); ok {
		return owner
	}
	token := readGuestToken(r)
	if len(token) != 32 {
		if !create {
			writeError(w, http.StatusNotFound, "not found")
			return ""
		}
		token = make([]byte, 32)
		rand.Read(token)
		setGuestCookie(w, r, token, api.secureCookies)
	}
	return guestOwner(token)
}

func setGuestCookie(w http.ResponseWriter, r *http.Request, token []byte, secure bool) {
	http.SetCookie(w, &http.Cookie{Name: ownerCookie, Value: base64.RawURLEncoding.EncodeToString(token),
		Path: purchasePath, MaxAge: 180 * 24 * 60 * 60, HttpOnly: true, Secure: r.TLS != nil || secure, SameSite: http.SameSiteLaxMode})
}

func (api purchaseAPI) list(w http.ResponseWriter, r *http.Request) {
	items, err := api.store.ListPurchases(r.Context(), api.purchaseOwner(w, r, true))
	if err != nil {
		storeError(w, err)
		return
	}
	if items == nil {
		items = []catalog.Purchase{}
	}
	writeJSON(w, http.StatusOK, struct {
		Items []catalog.Purchase `json:"items"`
	}{items})
}

type candidateResponse struct {
	Supplier catalog.Supplier       `json:"supplier"`
	Offer    pricing.EvaluatedOffer `json:"offer"`
	Status   string                 `json:"status"`
	Note     string                 `json:"note"`
	Version  int64                  `json:"version"`
}

func candidateView(c catalog.Candidate, quantity int64, unit, destination string) candidateResponse {
	lot := pricing.Lot{Quantity: quantity, Unit: unit, Destination: destination}
	return candidateResponse{
		Supplier: c.Supplier, Offer: pricing.Evaluate(c.Offer, c.Supplier, lot),
		Status: c.Status, Note: c.Note, Version: c.Version,
	}
}

func writePurchase(w http.ResponseWriter, status int, p catalog.PurchaseDetail) {
	candidates := make([]candidateResponse, 0, len(p.Candidates))
	for _, c := range p.Candidates {
		candidates = append(candidates, candidateView(c, p.Quantity, p.Unit, p.Destination))
	}
	writeJSON(w, status, struct {
		catalog.Purchase
		Candidates []candidateResponse `json:"candidates"`
	}{p.Purchase, candidates})
}

// Object fields have exact names, and a repeated key cannot override a preceding value.
func readFields(w http.ResponseWriter, r *http.Request, fields map[string]any) bool {
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, "send application/json")
		return false
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 32<<10))
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			writeError(w, http.StatusRequestEntityTooLarge, "JSON exceeds 32 KiB")
		} else {
			writeError(w, http.StatusBadRequest, "invalid request body")
		}
		return false
	}
	body = bytes.TrimSpace(body)
	if len(body) == 0 || body[0] != '{' || !utf8.Valid(body) || !json.Valid(body) {
		writeError(w, http.StatusBadRequest, "send one JSON object")
		return false
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	_, _ = decoder.Token() // Validated opening brace.
	for decoder.More() {
		key, _ := decoder.Token()
		name := key.(string)
		dest, exists := fields[name]
		if !exists {
			writeError(w, http.StatusBadRequest, "unknown or repeated field")
			return false
		}
		delete(fields, name)
		var value json.RawMessage
		if err := decoder.Decode(&value); err != nil || string(value) == "null" || json.Unmarshal(value, dest) != nil {
			writeError(w, http.StatusBadRequest, "invalid "+name)
			return false
		}
	}
	return true
}

func validText(value string, limit int) bool {
	return !strings.ContainsRune(value, 0) && utf8.RuneCountInString(value) <= limit
}

func validUUID(id string) bool {
	if len(id) != 36 || id[8] != '-' || id[13] != '-' || id[18] != '-' || id[23] != '-' {
		return false
	}
	_, err := hex.DecodeString(id[:8] + id[9:13] + id[14:18] + id[19:23] + id[24:])
	return err == nil
}

func newUUID() string {
	var id [16]byte
	rand.Read(id[:])
	id[6] = (id[6] & 0x0f) | 0x40
	id[8] = (id[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", id[:4], id[4:6], id[6:8], id[8:10], id[10:])
}

func (api purchaseAPI) create(w http.ResponseWriter, r *http.Request) {
	var input catalog.PurchaseInput
	var id, offerID *string
	var quantity *int64
	if !readFields(w, r, map[string]any{
		"id": &id, "name": &input.Name, "query": &input.Query, "destination": &input.Destination,
		"quantity": &quantity, "unit": &input.Unit, "offerId": &offerID,
	}) {
		return
	}
	input.Name, input.Query, input.Destination = strings.TrimSpace(input.Name), strings.TrimSpace(input.Query), strings.TrimSpace(input.Destination)
	switch {
	case input.Name == "" || !validText(input.Name, 120):
		writeError(w, http.StatusBadRequest, "name must be 1 to 120 characters")
		return
	case !validText(input.Query, 160):
		writeError(w, http.StatusBadRequest, "query must be at most 160 characters")
		return
	case !validText(input.Destination, 160) || !catalog.SupportsDestination(input.Destination):
		writeError(w, http.StatusBadRequest, "unsupported destination, provide a city ID from the directory, a unique city name or RU")
		return
	case (quantity == nil && input.Unit != "") || (quantity != nil && (*quantity < 1 || *quantity > 1_000_000 || !pricing.SupportsUnit(input.Unit))):
		writeError(w, http.StatusBadRequest, "provide quantity from 1 to 1000000 together with unit kg, l, pcs or pack-50g")
		return
	case id != nil && !validUUID(*id):
		writeError(w, http.StatusBadRequest, "id must be a UUID")
		return
	case offerID != nil && !validCatalogID(*offerID):
		writeError(w, http.StatusBadRequest, "invalid offerId")
		return
	}
	if id == nil {
		input.ID = newUUID()
	} else {
		input.ID = strings.ToLower(*id)
	}
	if quantity != nil {
		input.Quantity = *quantity
	}
	if offerID != nil {
		input.OfferID = *offerID
	}
	detail, err := api.store.CreatePurchase(r.Context(), api.purchaseOwner(w, r, true), input)
	if err != nil {
		storeError(w, err)
		return
	}
	w.Header().Set("Location", purchasePath+"/"+detail.ID)
	writePurchase(w, http.StatusCreated, detail)
}

func (api purchaseAPI) repeat(w http.ResponseWriter, r *http.Request) {
	owner := api.existingOwner(w, r)
	if owner == "" {
		return
	}
	var id string
	if !readFields(w, r, map[string]any{"id": &id}) {
		return
	}
	source := r.PathValue("id")
	if !validUUID(id) || strings.EqualFold(id, source) {
		writeError(w, http.StatusBadRequest, "provide a new purchase UUID")
		return
	}
	id = strings.ToLower(id)
	created, err := api.store.RepeatPurchase(r.Context(), owner, source, id)
	if errors.Is(err, catalog.ErrRepeatIDConflict) {
		writeError(w, http.StatusConflict, "id already belongs to a different purchase")
		return
	}
	if err != nil {
		storeError(w, err)
		return
	}
	w.Header().Set("Location", purchasePath+"/"+id)
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	writeJSON(w, status, struct {
		ID string `json:"id"`
	}{id})
}

func validCatalogID(id string) bool {
	return strings.TrimSpace(id) != "" && validText(id, 160)
}

func (api purchaseAPI) existingOwner(w http.ResponseWriter, r *http.Request) string {
	if !validUUID(r.PathValue("id")) {
		writeError(w, http.StatusNotFound, "not found")
		return ""
	}
	if id := r.PathValue("supplierId"); id != "" && !validCatalogID(id) {
		writeError(w, http.StatusNotFound, "not found")
		return ""
	}
	return api.purchaseOwner(w, r, false)
}

func (api purchaseAPI) loadPurchase(w http.ResponseWriter, r *http.Request) *catalog.PurchaseDetail {
	owner := api.existingOwner(w, r)
	if owner == "" {
		return nil
	}
	p, err := api.store.GetPurchase(r.Context(), owner, r.PathValue("id"))
	if err != nil {
		storeError(w, err)
		return nil
	}
	return &p
}

func (api purchaseAPI) detail(w http.ResponseWriter, r *http.Request) {
	if p := api.loadPurchase(w, r); p != nil {
		writePurchase(w, http.StatusOK, *p)
	}
}

func (api purchaseAPI) putCandidate(w http.ResponseWriter, r *http.Request) {
	owner := api.existingOwner(w, r)
	if owner == "" {
		return
	}
	var offerID string
	if !readFields(w, r, map[string]any{"offerId": &offerID}) {
		return
	}
	if !validCatalogID(offerID) {
		writeError(w, http.StatusBadRequest, "offerId required")
		return
	}
	c, err := api.store.PutCandidate(r.Context(), owner, r.PathValue("id"), r.PathValue("supplierId"), offerID)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, candidateView(c, c.Quantity, c.Unit, c.Destination))
}

func (api purchaseAPI) updateCandidate(w http.ResponseWriter, r *http.Request) {
	owner := api.existingOwner(w, r)
	if owner == "" {
		return
	}
	var input catalog.CandidatePatch
	if !readFields(w, r, map[string]any{"version": &input.Version, "status": &input.Status, "note": &input.Note}) {
		return
	}
	if input.Version <= 0 || (input.Status == nil && input.Note == nil) {
		writeError(w, http.StatusBadRequest, "provide a positive version and a status or note")
		return
	}
	if input.Status != nil {
		switch *input.Status {
		case "new", "contacted", "awaiting_quote", "declined":
		default:
			writeError(w, http.StatusBadRequest, "unknown contact status")
			return
		}
	}
	if input.Note != nil && !validText(*input.Note, 2000) {
		writeError(w, http.StatusBadRequest, "note must be at most 2000 characters")
		return
	}
	c, err := api.store.UpdateCandidate(r.Context(), owner, r.PathValue("id"), r.PathValue("supplierId"), input)
	if errors.Is(err, catalog.ErrCandidateConflict) {
		writeError(w, http.StatusConflict, "candidate changed; reload before saving")
		return
	}
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, candidateView(c, c.Quantity, c.Unit, c.Destination))
}

func (api purchaseAPI) deleteCandidate(w http.ResponseWriter, r *http.Request) {
	owner := api.existingOwner(w, r)
	if owner == "" {
		return
	}
	if err := api.store.DeleteCandidate(r.Context(), owner, r.PathValue("id"), r.PathValue("supplierId")); err != nil {
		storeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (api purchaseAPI) deletePurchase(w http.ResponseWriter, r *http.Request) {
	owner := api.existingOwner(w, r)
	if owner == "" {
		return
	}
	if err := api.store.DeletePurchase(r.Context(), owner, r.PathValue("id")); err != nil {
		storeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
