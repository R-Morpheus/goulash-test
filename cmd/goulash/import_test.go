package main

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"

	"goulash-test/internal/catalog"
)

func TestImportContinuesAfterSupplierFailure(t *testing.T) {
	unavailable := errors.New("source unavailable")
	sources := []supplierSource{
		{id: "first", fetch: func(context.Context) (catalog.ImportData, error) {
			return catalog.ImportData{}, unavailable
		}},
		{id: "second", fetch: func(context.Context) (catalog.ImportData, error) {
			return catalog.ImportData{Supplier: catalog.Supplier{ID: "second"}}, nil
		}},
	}
	var saved []string
	err := importSources(context.Background(), sources, func(_ context.Context, data catalog.ImportData) error {
		saved = append(saved, data.Supplier.ID)
		return nil
	})
	if !errors.Is(err, unavailable) || !slices.Equal(saved, []string{"second"}) {
		t.Fatalf("saved = %v, error = %v", saved, err)
	}
}

func TestSelectImportSources(t *testing.T) {
	for _, tc := range []struct {
		input []string
		want  []string
	}{
		{nil, []string{"pripravy-optom", "ingerman"}},
		{[]string{"ingerman"}, []string{"ingerman"}},
		{[]string{"missing"}, nil},
		{[]string{"ingerman", "extra"}, nil},
	} {
		sources, err := selectSources(tc.input)
		var ids []string
		for _, s := range sources {
			ids = append(ids, s.id)
		}
		if (err != nil) != (tc.want == nil) || !slices.Equal(ids, tc.want) {
			t.Errorf("selectSources(%v) = %v, %v", tc.input, ids, err)
		}
	}
}

func TestImportRejectsWrongSupplierAndJoinsSaveErrors(t *testing.T) {
	unavailable := errors.New("could not save snapshot")
	snapshot := func(id string) func(context.Context) (catalog.ImportData, error) {
		return func(context.Context) (catalog.ImportData, error) {
			return catalog.ImportData{Supplier: catalog.Supplier{ID: id}}, nil
		}
	}
	sources := []supplierSource{{id: "first", fetch: snapshot("different")}, {id: "second", fetch: snapshot("second")}, {id: "third", fetch: snapshot("third")}}
	var saved []string
	err := importSources(t.Context(), sources, func(_ context.Context, data catalog.ImportData) error {
		saved = append(saved, data.Supplier.ID)
		if data.Supplier.ID == "second" {
			return unavailable
		}
		return nil
	})
	if !errors.Is(err, unavailable) || !strings.Contains(err.Error(), `import first: unexpected supplier ID "different"`) || !slices.Equal(saved, []string{"second", "third"}) {
		t.Fatalf("saved %v, got %v", saved, err)
	}
}

func TestCancelledImportStopsBeforeNextSource(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	unavailable := errors.New("source unavailable")
	sources := []supplierSource{
		{id: "first", fetch: func(context.Context) (catalog.ImportData, error) {
			cancel()
			return catalog.ImportData{}, unavailable
		}},
		{id: "second", fetch: func(context.Context) (catalog.ImportData, error) {
			t.Fatal("import started another source after cancellation")
			return catalog.ImportData{}, nil
		}},
	}
	err := importSources(ctx, sources, func(context.Context, catalog.ImportData) error {
		t.Fatal("unexpected write after cancellation")
		return nil
	})
	if !errors.Is(err, unavailable) || !errors.Is(err, context.Canceled) {
		t.Fatalf("expected source failure and cancellation, got %v", err)
	}
}
