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
	"goulash-test/internal/importer"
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
	if len(args) == 1 {
		command = args[0]
	}
	if len(args) > 1 || (command != "serve" && command != "import" && command != "healthcheck") {
		return errors.New("usage: goulash [serve|import|healthcheck]")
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
		job, cancel := context.WithTimeout(ctx, 2*time.Minute)
		defer cancel()
		data, err := importer.Fetch(job)
		if err != nil {
			return fmt.Errorf("fetch supplier price list: %w", err)
		}
		if err := store.Import(job, data); err != nil {
			return fmt.Errorf("save catalog: %w", err)
		}
		slog.Info("import complete", "supplier", data.Supplier.ID, "offers", len(data.Offers))
		return nil
	}

	server := &http.Server{
		Addr:              ":" + port,
		Handler:           httpapi.New(store),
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
