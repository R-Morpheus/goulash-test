package httpapi

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	swaggerFiles "github.com/swaggo/files/v2"

	"goulash-test/internal/catalog"
)

//go:embed openapi.yaml
var spec []byte

//go:embed docs.html
var docs []byte

func New(store *catalog.Store, secureCookies bool) http.Handler {
	mux := http.NewServeMux()
	webDir := os.Getenv("GOULASH_WEB_DIR")
	if webDir == "" {
		webDir = "web/dist"
	}
	static := http.NewServeMux()
	static.Handle("GET /", http.FileServer(http.Dir(webDir)))
	mux.Handle("/", static)
	mux.Handle("/api/", http.NotFoundHandler())
	mux.HandleFunc("GET /docs/{$}", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(docs)
	})
	mux.Handle("GET /docs/assets/", http.StripPrefix("/docs/assets/", http.FileServerFS(swaggerFiles.FS)))
	mux.HandleFunc("GET /openapi.yaml", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/yaml; charset=utf-8")
		_, _ = w.Write(spec)
	})
	mux.HandleFunc("GET /health/live", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("GET /health/ready", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := store.Pool.Ping(ctx); err != nil {
			writeError(w, http.StatusServiceUnavailable, "database unavailable")
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("GET /api/v1/offers", func(w http.ResponseWriter, r *http.Request) {
		search, err := parseSearch(r.URL.RawQuery)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		offers, nextOffset, err := store.SearchPage(r.Context(), search.filter)
		if err != nil {
			storeError(w, err)
			return
		}
		items := make([]searchItem, 0, len(offers))
		suppliers := make(map[string]catalog.Supplier)
		for _, row := range offers {
			items = append(items, offerView(row.Offer, row.Supplier, search.quantity, search.unit, search.filter.Destination))
			suppliers[row.Supplier.ID] = row.Supplier
		}
		writeJSON(w, http.StatusOK, struct {
			Items      []searchItem                `json:"items"`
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
	registerPurchases(mux, store, secureCookies, store)
	return mux
}

type searchOptions struct {
	filter   catalog.Filter
	quantity int64
	unit     string
}

type searchItem struct {
	catalog.Offer
	Quote       *quote            `json:"quote"`
	QuoteReason string            `json:"quoteReason,omitempty"`
	Delivery    *deliveryEstimate `json:"delivery,omitempty"`
}

type quote struct {
	Quantity         int64  `json:"quantity"`
	Unit             string `json:"unit"`
	UnitPriceKopecks int64  `json:"unitPriceKopecks"`
	TotalKopecks     int64  `json:"totalKopecks"`
	Currency         string `json:"currency"`
}

func offerView(offer catalog.Offer, supplier catalog.Supplier, quantity int64, unit, destination string) searchItem {
	price, reason := quoteFor(offer, quantity, unit)
	return searchItem{
		Offer: offer, Quote: price, QuoteReason: reason,
		Delivery: estimateDelivery(supplier.Profile, destination, offer, quantity, unit, price),
	}
}

var unitNames = map[string]string{"kg": "кг", "l": "л", "pcs": "шт.", "pack-50g": "уп. по 50 г"}

func supportedUnit(unit string) bool {
	_, ok := unitNames[unit]
	return ok
}

func quoteFor(offer catalog.Offer, quantity int64, unit string) (*quote, string) {
	if quantity <= 0 {
		return nil, ""
	}
	unitLabel, ok := unitNames[offer.Unit]
	if !ok {
		unitLabel = offer.Unit
	}
	if unit != offer.Unit {
		return nil, fmt.Sprintf("Укажите количество в единицах предложения (%s).", unitLabel)
	}
	if offer.PackQuantity > 0 && quantity%offer.PackQuantity != 0 {
		return nil, fmt.Sprintf("Кратность заказа — %d %s. Уточните возможность дробления партии.", offer.PackQuantity, unitLabel)
	}
	if offer.QuoteRestriction != "" && quantity >= offer.QuoteOnRequestFrom {
		return nil, offer.QuoteRestriction
	}
	var tier *catalog.Price
	for i := range offer.Prices {
		price := &offer.Prices[i]
		if price.MinQuantity <= float64(quantity) && (tier == nil || price.MinQuantity > tier.MinQuantity) {
			tier = price
		}
	}
	if tier == nil {
		return nil, "Уточните у поставщика цену для указанного объёма."
	}
	if tier.UnitPriceKopecks <= 0 || tier.UnitPriceKopecks > math.MaxInt64/quantity {
		return nil, "Уточните у поставщика стоимость этой партии."
	}
	return &quote{Quantity: quantity, Unit: unit, UnitPriceKopecks: tier.UnitPriceKopecks, TotalKopecks: quantity * tier.UnitPriceKopecks, Currency: "RUB"}, ""
}

func parseSearch(raw string) (searchOptions, error) {
	var search searchOptions
	values, err := url.ParseQuery(raw)
	if err != nil {
		return search, errors.New("invalid query string")
	}
	for key, entries := range values {
		switch key {
		case "q", "category", "supplierId", "offerUnit", "destination", "limit", "offset", "quantity", "unit":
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
	if values.Has("offerUnit") && !supportedUnit(search.filter.Unit) {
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
		if !supportedUnit(search.unit) {
			return search, errors.New("provide unit kg, l, pcs or pack-50g together with quantity")
		}
	}
	return search, nil
}

func storeError(w http.ResponseWriter, err error) {
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	slog.Error("catalog query failed", "error", err)
	writeError(w, http.StatusInternalServerError, "catalog query failed")
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		slog.Error("could not write HTTP response", "error", err)
	}
}
