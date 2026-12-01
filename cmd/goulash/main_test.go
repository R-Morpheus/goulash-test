package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestRunValidatesCommandBeforeConnecting(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://%")
	for _, tc := range []struct {
		args []string
		want string
	}{
		{[]string{"unknown"}, "usage: goulash"},
		{[]string{"serve", "extra"}, "usage: goulash"},
		{[]string{"healthcheck", "extra"}, "usage: goulash"},
		{[]string{"import", "unknown"}, "usage: goulash import"},
		{nil, "invalid database configuration"},
		{[]string{"import", "ingerman"}, "invalid database configuration"},
	} {
		if err := run(t.Context(), tc.args); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("run(%v): got %v, want %q", tc.args, err, tc.want)
		}
	}
}

func TestRunHealthcheckReflectsReadiness(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://%") // Readiness goes through the running HTTP server.
	for _, status := range []int{http.StatusOK, http.StatusServiceUnavailable} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/health/ready" || r.Method != http.MethodGet {
					t.Errorf("unexpected readiness request: %s %s", r.Method, r.URL.Path)
				}
				w.WriteHeader(status)
			}))
			t.Cleanup(srv.Close)
			address, err := url.Parse(srv.URL)
			if err != nil {
				t.Fatal(err)
			}
			t.Setenv("PORT", address.Port())
			err = run(t.Context(), []string{"healthcheck"})
			if status == http.StatusOK && err != nil {
				t.Fatalf("ready server: %v", err)
			}
			if status == http.StatusServiceUnavailable && (err == nil || !strings.Contains(err.Error(), "503")) {
				t.Fatalf("unavailable server: %v", err)
			}
		})
	}
}

func TestRunStopsDuringInitialization(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://127.0.0.1:1/test?sslmode=disable")
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := run(ctx, []string{"serve"}); !errors.Is(err, context.Canceled) {
		t.Errorf("canceled initialization: %v", err)
	}
}
