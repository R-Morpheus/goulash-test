package httpapi

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"time"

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
	registerOffers(mux, store)
	registerPurchases(mux, store, secureCookies, store)
	return mux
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
