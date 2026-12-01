package catalog

import (
	"errors"
	"math"
	"reflect"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

func TestInvalidSnapshotPreservesPreviousCatalog(t *testing.T) {
	ctx, store, data := purchaseFixture(t)
	previous, err := store.GetOffer(ctx, data.Offers[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	previousSupplier, err := store.GetSupplier(ctx, data.Supplier.ID)
	if err != nil {
		t.Fatal(err)
	}
	// The first row and supplier are updated before import encounters the invalid second row.
	updated := previous
	updated.Name = "Название из нового прайса"
	refreshed := previousSupplier
	refreshed.ContactEmail = "updated@example.test"
	refreshed.CheckedAt = refreshed.CheckedAt.Add(time.Hour)
	for _, tc := range []struct {
		name   string
		change func(*Offer)
	}{
		{"duplicate threshold", func(o *Offer) {
			o.Prices = []Price{{MinQuantity: 1, UnitPriceKopecks: 10}, {MinQuantity: 1, UnitPriceKopecks: 20}}
		}},
		{"non-finite threshold", func(o *Offer) { o.Prices = []Price{{MinQuantity: math.Inf(1), UnitPriceKopecks: 10}} }},
		{"zero unit price", func(o *Offer) { o.Prices = []Price{{MinQuantity: 1, UnitPriceKopecks: 0}} }},
		{"negative order multiple", func(o *Offer) { o.PackQuantity = -1 }},
		{"other supplier owns the ID", func(o *Offer) { o.ID = "demo-volna-water" }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			invalid := data.Offers[1]
			tc.change(&invalid)
			if err := store.Import(ctx, ImportData{Supplier: refreshed, Offers: []Offer{updated, invalid}}); err == nil {
				t.Fatal("invalid snapshot committed")
			}
			current, err := store.GetOffer(ctx, previous.ID)
			if err != nil || !reflect.DeepEqual(previous, current) {
				t.Fatalf("previous offer changed: %+v, %v", current, err)
			}
			supplier, err := store.GetSupplier(ctx, previousSupplier.ID)
			if err != nil || !reflect.DeepEqual(supplier, previousSupplier) {
				t.Fatalf("supplier changed on rollback: %+v, %v", supplier, err)
			}
		})
	}
	other, err := store.GetOffer(ctx, "demo-volna-water")
	if err != nil || other.SupplierID != "demo-volna" {
		t.Fatalf("other supplier lost its offer: %+v, %v", other, err)
	}
}

func TestConcurrentImportsKeepCompleteNewestSnapshot(t *testing.T) {
	ctx, store, data := purchaseFixture(t)
	start := make(chan struct{})
	var group sync.WaitGroup
	var results [2]error
	for i := range results {
		group.Go(func() {
			snapshot := data
			snapshot.Offers = []Offer{data.Offers[0]}
			snapshot.Supplier.CheckedAt = snapshot.Supplier.CheckedAt.Add(time.Duration(i+1) * time.Hour)
			snapshot.Offers[0].CheckedAt = snapshot.Supplier.CheckedAt
			snapshot.Offers[0].ID = []string{"older-only", "newer-only"}[i]
			<-start
			results[i] = store.Import(ctx, snapshot)
		})
	}
	close(start)
	group.Wait()
	for _, err := range results {
		if err != nil {
			t.Fatal(err)
		}
	}
	matches, err := store.Search(ctx, Filter{SupplierID: data.Supplier.ID})
	if err != nil || len(matches) != 1 || matches[0].ID != "newer-only" || !matches[0].CheckedAt.Equal(data.Supplier.CheckedAt.Add(2*time.Hour)) {
		t.Fatalf("interleaved snapshots: %+v, %v", matches, err)
	}
	if _, err := store.GetOffer(ctx, "older-only"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("stale row still visible: %v", err)
	}
}
