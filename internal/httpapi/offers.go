package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf8"

	"goulash-test/internal/catalog"
	"goulash-test/internal/pricing"
)

type offerStore interface {
	SearchPage(context.Context, catalog.Filter) ([]catalog.SupplierOffer, *int, error)
	RecommendationCandidates(context.Context, catalog.Filter) ([]catalog.SupplierOffer, error)
	GetOffer(context.Context, string) (catalog.Offer, error)
	GetSupplier(context.Context, string) (catalog.Supplier, error)
}

func registerOffers(mux *http.ServeMux, store offerStore) {
	registerSupplierDocuments(mux, store)
	registerRecommendations(mux, store)
	mux.HandleFunc("GET /api/v1/offers", func(w http.ResponseWriter, r *http.Request) {
		search, err := parseSearch(r.URL.RawQuery, true)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		offers, nextOffset, err := store.SearchPage(r.Context(), search.filter)
		if err != nil {
			storeError(w, err)
			return
		}
		items := make([]pricing.EvaluatedOffer, 0, len(offers))
		suppliers := make(map[string]catalog.Supplier)
		lot := pricing.Lot{Quantity: search.quantity, Unit: search.unit, Destination: search.filter.Destination}
		for _, row := range offers {
			items = append(items, pricing.Evaluate(row.Offer, row.Supplier, lot))
			suppliers[row.Supplier.ID] = row.Supplier
		}
		writeJSON(w, http.StatusOK, struct {
			Items      []pricing.EvaluatedOffer    `json:"items"`
			Suppliers  map[string]catalog.Supplier `json:"suppliers"`
			NextOffset *int                        `json:"nextOffset,omitempty"`
		}{items, suppliers, nextOffset})
	})
	mux.HandleFunc("GET /api/v1/offers/{id}", func(w http.ResponseWriter, r *http.Request) {
		offer, err := store.GetOffer(r.Context(), r.PathValue("id"))
		if err != nil {
			storeError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, offer)
	})
	mux.HandleFunc("GET /api/v1/suppliers/{id}", func(w http.ResponseWriter, r *http.Request) {
		supplier, err := store.GetSupplier(r.Context(), r.PathValue("id"))
		if err != nil {
			storeError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, supplier)
	})
}

type searchOptions struct {
	filter   catalog.Filter
	quantity int64
	unit     string
}

func parseSearch(raw string, paginated bool) (searchOptions, error) {
	var search searchOptions
	values, err := url.ParseQuery(raw)
	if err != nil {
		return search, errors.New("invalid query string")
	}
	for key, entries := range values {
		switch key {
		case "limit", "offset", "sort":
			if !paginated {
				return search, fmt.Errorf("recommendations do not accept %q", key)
			}
		case "q", "category", "supplierId", "offerUnit", "destination", "quantity", "unit":
		default:
			return search, fmt.Errorf("unknown query parameter %q", key)
		}
		if len(entries) != 1 {
			return search, fmt.Errorf("provide %q only once", key)
		}
		value := strings.TrimSpace(entries[0])
		if !utf8.ValidString(value) || utf8.RuneCountInString(value) > 160 || strings.ContainsRune(value, 0) {
			return search, fmt.Errorf("%q must be text of up to 160 characters", key)
		}
		values.Set(key, value)
	}
	search.filter = catalog.Filter{
		Query:       values.Get("q"),
		Category:    values.Get("category"),
		SupplierID:  values.Get("supplierId"),
		Unit:        values.Get("offerUnit"),
		Destination: values.Get("destination"),
		Limit:       20,
	}
	if values.Has("sort") {
		search.filter.Sort = values.Get("sort")
		switch search.filter.Sort {
		case "default", "rating", "reviews", "orders", "recent":
		default:
			return search, errors.New("sort must be default, rating, reviews, orders or recent")
		}
	}
	if values.Has("offerUnit") && !pricing.SupportsUnit(search.filter.Unit) {
		return search, errors.New("offerUnit must be kg, l, pcs or pack-50g")
	}
	if !catalog.SupportsDestination(search.filter.Destination) {
		return search, errors.New("unsupported destination, provide a city ID from the directory, a unique city name or RU")
	}
	if values.Has("limit") {
		limit, err := strconv.Atoi(values.Get("limit"))
		if err != nil || limit < 1 || limit > 100 {
			return search, errors.New("limit must be an integer from 1 to 100")
		}
		search.filter.Limit = limit
	}
	if values.Has("offset") {
		offset, err := strconv.ParseInt(values.Get("offset"), 10, 32)
		if err != nil || offset < 0 {
			return search, errors.New("offset must be a non-negative 32-bit integer")
		}
		search.filter.Offset = int(offset)
	}
	if values.Has("quantity") || values.Has("unit") {
		quantity, err := strconv.ParseInt(values.Get("quantity"), 10, 64)
		if err != nil || quantity < 1 || quantity > 1_000_000 {
			return search, errors.New("quantity must be an integer from 1 to 1000000 when requesting a quote")
		}
		search.quantity = quantity
		search.unit = values.Get("unit")
		if !pricing.SupportsUnit(search.unit) {
			return search, errors.New("provide unit kg, l, pcs or pack-50g together with quantity")
		}
	}
	return search, nil
}
