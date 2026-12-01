package catalog

import (
	"errors"
	"strings"
	"sync/atomic"
	"testing"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"golang.org/x/sync/errgroup"
)

func TestConcurrentRepeatPurchase(t *testing.T) {
	ctx, store, data := purchaseFixture(t)
	const owner, target = "buyer", "9a7ca2be-f0a9-4395-a30d-db3781aa00e8"
	input := PurchaseInput{ID: purchaseID, Name: strings.Repeat("Я", 120), Query: "какао", Destination: "kazan", Quantity: 10, Unit: "kg", OfferID: "cocoa"}
	original, err := store.CreatePurchase(ctx, owner, input)
	if err != nil {
		t.Fatal(err)
	}
	first := original.Candidates[0]
	note, status := "Привезти утром", "awaiting_quote"
	if _, err := store.UpdateCandidate(ctx, owner, purchaseID, first.Supplier.ID, CandidatePatch{Version: first.Version, Note: &note, Status: &status}); err != nil {
		t.Fatal(err)
	}
	job, err := store.QueueDispatch(ctx, owner, purchaseID, first.Supplier.ID, "Первый заказ")
	if err != nil {
		t.Fatal(err)
	}
	data.Offers = data.Offers[1:]
	if err := store.Import(ctx, data); err != nil {
		t.Fatal(err)
	}
	if ok, err := store.RepeatPurchase(ctx, "another", purchaseID, target); ok || !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("cross-owner repeat: %v, %v", ok, err)
	}

	var creations atomic.Int32
	var group errgroup.Group
	for range 6 {
		group.Go(func() error {
			created, err := store.RepeatPurchase(ctx, owner, purchaseID, target)
			if created {
				creations.Add(1)
			}
			return err
		})
	}
	if err := group.Wait(); err != nil || creations.Load() != 1 {
		t.Fatalf("parallel repeat: %d new drafts, %v", creations.Load(), err)
	}
	copy, err := store.GetPurchase(ctx, owner, target)
	if err != nil || len(copy.Candidates) != 1 || copy.DispatchStatus != "" ||
		copy.Quantity != input.Quantity || copy.Destination != input.Destination || copy.Query != input.Query || copy.Unit != input.Unit ||
		!strings.HasSuffix(copy.Name, " · повтор") || utf8.RuneCountInString(copy.Name) != 120 {
		t.Fatalf("draft: %+v, %v", copy, err)
	}
	c := copy.Candidates[0]
	if c.Status != "new" || c.Note != "" || c.Offer.ID != first.Offer.ID || c.Supplier.ContactEmail != first.Supplier.ContactEmail ||
		c.Offer.Prices[0].UnitPriceKopecks != first.Offer.Prices[0].UnitPriceKopecks {
		t.Fatalf("copied candidate: %+v", c)
	}
	if _, err := store.UpdateCandidate(ctx, owner, target, c.Supplier.ID, CandidatePatch{Version: c.Version, Note: &note}); err != nil {
		t.Fatal(err)
	}
	newJob, err := store.QueueDispatch(ctx, owner, target, c.Supplier.ID, "Следующий заказ")
	if err != nil || newJob.ID == job.ID || newJob.Text == job.Text {
		t.Fatalf("independent dispatch: %+v, %v", newJob, err)
	}
	original, err = store.GetPurchase(ctx, owner, purchaseID)
	if err != nil || original.Candidates[0].Status != status || original.Candidates[0].Note != note || original.DispatchStatus != "queued" {
		t.Fatalf("source mutated: %+v, %v", original, err)
	}
	if ok, err := store.RepeatPurchase(ctx, owner, target, purchaseID); ok || !errors.Is(err, ErrRepeatIDConflict) {
		t.Fatalf("collision with another operation: %v %v", ok, err)
	}
	if err := store.DeletePurchase(ctx, owner, purchaseID); err != nil {
		t.Fatal(err)
	}
	if ok, err := store.RepeatPurchase(ctx, owner, purchaseID, target); ok || err != nil {
		t.Fatalf("retry after source deleted: %v, %v", ok, err)
	}
	copy, err = store.GetPurchase(ctx, owner, target)
	if err != nil || copy.Candidates[0].Note != note || copy.DispatchStatus != "queued" {
		t.Fatalf("retry reset edited draft: %+v, %v", copy, err)
	}
}

func TestRepeatPurchaseRollsBackOnSnapshotFailure(t *testing.T) {
	ctx, store, _ := purchaseFixture(t)
	const target = "9a7ca2be-f0a9-4395-a30d-db3781aa00e8"
	if _, err := store.CreatePurchase(ctx, "buyer", PurchaseInput{ID: purchaseID, Name: "Закупка", OfferID: "cocoa"}); err != nil {
		t.Fatal(err)
	}
	_, err := store.Pool.Exec(ctx, "ALTER TABLE purchase_candidates ADD CHECK (purchase_id <> '9a7ca2be-f0a9-4395-a30d-db3781aa00e8')")
	if err != nil {
		t.Fatal(err)
	}
	if created, err := store.RepeatPurchase(ctx, "buyer", purchaseID, target); created || err == nil {
		t.Fatalf("reported success after candidate failure: %v, %v", created, err)
	}
	if _, err := store.GetPurchase(ctx, "buyer", target); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("partial purchase after failed copy: %v", err)
	}
}
