package importer

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"goulash-test/internal/catalog"
)

func TestFetchHTML(t *testing.T) {
	const limit = 2 << 20
	body := bytes.Repeat([]byte("x"), limit+1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.Header.Get("Accept") != "text/html" || !strings.Contains(r.UserAgent(), "GoulashTest/") {
			t.Errorf("unexpected request: %s, Accept=%q, User-Agent=%q", r.Method, r.Header.Get("Accept"), r.UserAgent())
		}
		switch r.URL.Path {
		case "/full":
			_, _ = w.Write(body[:limit])
		case "/large":
			_, _ = w.Write(body)
		case "/partial":
			w.Header().Set("Content-Length", strconv.Itoa(limit))
			_, _ = w.Write(body[:20])
		case "/busy":
			w.WriteHeader(http.StatusTooManyRequests)
		case "/moved":
			http.Redirect(w, r, "/full", http.StatusMovedPermanently)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	got, err := fetchHTML(t.Context(), srv.URL+"/full")
	if err != nil || !bytes.Equal(got, body[:limit]) {
		t.Fatalf("complete page: %d bytes, err=%v", len(got), err)
	}
	for _, tc := range []struct{ path, message string }{
		{"/large", "exceeds"}, {"/partial", "unexpected EOF"}, {"/busy", "HTTP 429"}, {"/moved", "unexpected redirect"},
	} {
		t.Run(tc.path[1:], func(t *testing.T) {
			got, err := fetchHTML(t.Context(), srv.URL+tc.path)
			if err == nil || !strings.Contains(err.Error(), tc.message) || len(got) != 0 {
				t.Errorf("got %d bytes and %v, want no page and %q", len(got), err, tc.message)
			}
		})
	}
}

func TestFetchCancelledBeforeImport(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	for name, fetch := range map[string]func(context.Context) (catalog.ImportData, error){
		"pripravy": Fetch, "ingerman": FetchIngerman,
	} {
		t.Run(name, func(t *testing.T) {
			data, err := fetch(ctx)
			if !errors.Is(err, context.Canceled) || len(data.Offers) != 0 {
				t.Errorf("canceled import: %d offers, %v", len(data.Offers), err)
			}
		})
	}
}
