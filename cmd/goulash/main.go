package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"goulash-test/internal/catalog"
	"goulash-test/internal/httpapi"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil {
		slog.Error("goulash", "error", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	command := "serve"
	if len(args) > 0 {
		command = args[0]
	}
	var sources []supplierSource
	switch command {
	case "import":
		var err error
		sources, err = selectSources(args[1:])
		if err != nil {
			return err
		}
	case "serve", "healthcheck":
		if len(args) > 1 {
			return errors.New("usage: goulash [serve|import [supplier-id]|healthcheck]")
		}
	default:
		return errors.New("usage: goulash [serve|import [supplier-id]|healthcheck]")
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	if command == "healthcheck" {
		client := &http.Client{Timeout: 3 * time.Second}
		response, err := client.Get("http://127.0.0.1:" + port + "/health/ready")
		if err != nil {
			return err
		}
		defer response.Body.Close()
		if response.StatusCode != http.StatusOK {
			return fmt.Errorf("readiness returned %s", response.Status)
		}
		return nil
	}

	pool, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		return errors.New("invalid database configuration")
	}
	defer pool.Close()
	store := &catalog.Store{Pool: pool}
	startup, cancel := context.WithTimeout(ctx, 30*time.Second)
	err = store.Migrate(startup)
	cancel()
	if err != nil {
		return fmt.Errorf("initialize catalog: %w", err)
	}
	if command == "import" {
		return importSources(ctx, sources, store.Import)
	}

	keyCtx, cancelKey := context.WithTimeout(ctx, 10*time.Second)
	signingKey, err := store.SigningKey(keyCtx)
	cancelKey()
	if err != nil {
		return fmt.Errorf("load session signing key: %w", err)
	}
	server := &http.Server{
		Addr:              ":" + port,
		Handler:           httpapi.New(store, signingKey, os.Getenv("GOULASH_SECURE_COOKIES") == "true"),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      20 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	stopped := make(chan error, 1)
	go func() {
		slog.Info("starting HTTP server", "address", server.Addr)
		stopped <- server.ListenAndServe()
	}()
	select {
	case err := <-stopped:
		return err
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		return server.Shutdown(shutdown)
	}
}
