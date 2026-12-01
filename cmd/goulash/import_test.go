package main

import (
	"context"
	"errors"
	"slices"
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
