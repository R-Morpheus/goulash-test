package catalog

import (
	"bytes"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

func TestBuyerSessionsAndPrivateSearchHistory(t *testing.T) {
	ctx, s := testStore(t)
	if err := s.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	key, err := s.SigningKey(ctx)
	if err != nil || len(key) != 32 {
		t.Fatal("missing signing key", err)
	}
	secondKey, err := s.SigningKey(ctx)
	if err != nil || !bytes.Equal(key, secondKey) {
		t.Fatal("signing key changed across restarts", err)
	}
	const first = "ab5c1300-00a5-4e50-9a05-92fa1ece5355"
	const second = "ab5c1300-00a5-4e50-9a05-92fa1ece5356"
	expires := time.Now().Add(time.Hour)
	b, err := s.RegisterBuyer(ctx, "one@example.test", "kazan", []byte("hash"), first, expires)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.RegisterBuyer(ctx, b.Email, "", []byte("other"), second, expires); !errors.Is(err, ErrEmailTaken) {
		t.Fatal(err)
	}
	other, err := s.RegisterBuyer(ctx, "two@example.test", "moscow", []byte("other"), second, expires)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.SessionBuyer(ctx, other.ID, first); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatal("cross-account session")
	}
	if _, err := s.SetBuyerCity(ctx, b.ID, "saint-petersburg"); err != nil {
		t.Fatal(err)
	}
	if actual, err := s.SessionBuyer(ctx, b.ID, first); err != nil || actual.City != "saint-petersburg" {
		t.Fatal(actual, err)
	}
	for i := range 23 {
		item := SavedSearch{Query: fmt.Sprintf("Вода %d", i), Destination: "kazan", Quantity: 20, Unit: "l", OfferUnit: "l"}
		if err := s.SaveBuyerSearch(ctx, b.ID, item); err != nil {
			t.Fatal(err)
		}
	}
	history, err := s.BuyerHistory(ctx, b.ID)
	if err != nil || len(history) != 20 || history[0].Query != "Вода 22" || history[19].Query != "Вода 3" {
		t.Fatal("history limit and order", history, err)
	}
	if err := s.SaveBuyerSearch(ctx, b.ID, history[19]); err != nil {
		t.Fatal(err)
	}
	history, err = s.BuyerHistory(ctx, b.ID)
	if err != nil || len(history) != 20 || history[0].Query != "Вода 3" || history[1].Query != "Вода 22" {
		t.Fatal("history deduplication", err)
	}
	if history, err := s.BuyerHistory(ctx, other.ID); err != nil || len(history) != 0 {
		t.Fatal("another buyer can see history", err)
	}
	if err := s.EndSession(ctx, b.ID, first); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SessionBuyer(ctx, b.ID, first); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatal("logged out token accepted")
	}
	if _, err := s.SessionBuyer(ctx, other.ID, second); err != nil {
		t.Fatal("other session was revoked", err)
	}
}

func TestClaimGuestPurchasesKeepsCandidateAndConflictingID(t *testing.T) {
	ctx, s := testStore(t)
	if err := s.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	const id = "667fb04c-f712-4aeb-b8e9-798bcce187c5"
	b, err := s.RegisterBuyer(ctx, "owner@example.test", "", []byte("unused"), id, time.Now().Add(time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	var offerID string
	if err := s.Pool.QueryRow(ctx, "SELECT id FROM offers ORDER BY id LIMIT 1").Scan(&offerID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreatePurchase(ctx, BuyerOwner(b.ID), PurchaseInput{ID: id, Name: "Account purchase"}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreatePurchase(ctx, "guest", PurchaseInput{ID: id, Name: "Guest purchase", OfferID: offerID}); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := s.ClaimPurchases(ctx, b.ID, "guest"); err != nil {
			t.Fatal(err)
		}
	}
	got, err := s.ListPurchases(ctx, BuyerOwner(b.ID))
	if err != nil || len(got) != 2 {
		t.Fatal("claim failed", got, err)
	}
	for _, p := range got {
		if p.Name == "Guest purchase" {
			saved, err := s.GetPurchase(ctx, BuyerOwner(b.ID), p.ID)
			if err != nil || saved.ID == id || len(saved.Candidates) != 1 || saved.Candidates[0].Offer.ID != offerID {
				t.Fatal("guest snapshot lost", saved, err)
			}
		}
	}
	if items, err := s.ListPurchases(ctx, "guest"); err != nil || len(items) != 0 {
		t.Fatal("former guest retained access", err)
	}
}
