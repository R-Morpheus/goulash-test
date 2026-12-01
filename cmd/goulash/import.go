package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"goulash-test/internal/catalog"
	"goulash-test/internal/importer"
)

type supplierSource struct {
	id    string
	fetch func(context.Context) (catalog.ImportData, error)
}

func selectSources(args []string) ([]supplierSource, error) {
	sources := []supplierSource{
		{id: "pripravy-optom", fetch: importer.Fetch},
		{id: "ingerman", fetch: importer.FetchIngerman},
	}
	if len(args) == 0 {
		return sources, nil
	}
	if len(args) == 1 {
		for _, source := range sources {
			if source.id == args[0] {
				return []supplierSource{source}, nil
			}
		}
	}
	return nil, errors.New("usage: goulash import [pripravy-optom|ingerman]")
}

func importSources(ctx context.Context, sources []supplierSource, save func(context.Context, catalog.ImportData) error) error {
	var failures []error
	for _, source := range sources {
		if err := ctx.Err(); err != nil {
			return errors.Join(append(failures, err)...)
		}
		job, cancel := context.WithTimeout(ctx, 2*time.Minute)
		data, err := source.fetch(job)
		if err == nil && data.Supplier.ID != source.id {
			err = fmt.Errorf("unexpected supplier ID %q", data.Supplier.ID)
		}
		if err == nil {
			err = save(job, data)
		}
		cancel()
		if err != nil {
			failures = append(failures, fmt.Errorf("import %s: %w", source.id, err))
			continue
		}
		slog.Info("import complete", "supplier", source.id, "offers", len(data.Offers))
	}
	return errors.Join(failures...)
}
