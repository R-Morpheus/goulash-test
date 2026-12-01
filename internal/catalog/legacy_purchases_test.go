package catalog

import (
	"fmt"
	"sync"
	"testing"
)

func TestRecoverPurchasesIntoIsolatedBrowsers(t *testing.T) {
	ctx, s := testStore(t)
	if err := s.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	if key, err := s.LegacyPurchaseKey(ctx); err != nil || len(key) != 0 {
		t.Fatal("unneeded key was created", err)
	}
	const account = "93880940-c602-44c3-83fd-baaeeeddcc03"
	const session = "b08a3a22-091f-4835-9232-000000000001"
	const second = "b08a3a22-091f-4835-9232-000000000002"
	const expired = "b08a3a22-091f-4835-9232-000000000003"
	const id = "3ed4ae66-1e92-4735-a177-000000000001"
	const oldOwner = "buyer:" + account
	_, err := s.Pool.Exec(ctx, `INSERT INTO buyer_accounts(id,email,password_hash) VALUES ($1,'previous@example.test','fixture')`, account)
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.Pool.Exec(ctx, `INSERT INTO buyer_sessions(id,account_id,expires_at) VALUES
		($1,$4,now()+interval '1 day'),($2,$4,now()+interval '1 day'),($3,$4,now()-interval '1 second')`, session, second, expired, account)
	if err != nil {
		t.Fatal(err)
	}
	original, err := s.CreatePurchase(ctx, oldOwner, PurchaseInput{ID: id, Name: "From account", OfferID: "demo-volna-water", Quantity: 20, Unit: "l", Destination: "kazan"})
	if err != nil {
		t.Fatal(err)
	}
	note, status := "Перезвонить утром", "awaiting_quote"
	saved, err := s.UpdateCandidate(ctx, oldOwner, id, original.Candidates[0].Supplier.ID, CandidatePatch{Version: original.Candidates[0].Version, Note: &note, Status: &status})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreatePurchase(ctx, "local", PurchaseInput{ID: id, Name: "Already in browser"}); err != nil {
		t.Fatal(err)
	}

	var calls sync.WaitGroup
	for range 3 {
		calls.Go(func() {
			if ok, err := s.RecoverBrowserPurchases(ctx, account, session, "local"); err != nil || !ok {
				t.Errorf("concurrent recovery: %t, %v", ok, err)
			}
		})
	}
	calls.Wait()
	if t.Failed() {
		return
	}
	items, err := s.ListPurchases(ctx, "local")
	if err != nil || len(items) != 2 {
		t.Fatal("collision or retry lost a list", items, err)
	}
	var copied string
	for _, p := range items {
		if p.Name == "From account" {
			copied = p.ID
		}
	}
	private, err := s.GetPurchase(ctx, "local", copied)
	source, sourceErr := s.GetPurchase(ctx, oldOwner, id)
	if err != nil || sourceErr != nil || copied == id || !private.CreatedAt.Equal(source.CreatedAt) || !private.UpdatedAt.Equal(source.UpdatedAt) || len(private.Candidates) != 1 {
		t.Fatal(private, err, sourceErr)
	}
	copy := private.Candidates[0]
	if copy.Version != saved.Version || copy.Status != status || copy.Note != note || copy.Offer.ID != saved.Offer.ID || copy.Supplier.ID != saved.Supplier.ID {
		t.Fatal("snapshot changed", copy)
	}
	if ok, err := s.RecoverBrowserPurchases(ctx, account, session, "unrelated"); err != nil || ok {
		t.Fatal("used session was claimed twice", ok, err)
	}
	if ok, err := s.RecoverBrowserPurchases(ctx, account, second, "other-device"); err != nil || !ok {
		t.Fatal(ok, err)
	}
	if items, err := s.ListPurchases(ctx, "other-device"); err != nil || len(items) != 1 || items[0].ID != id {
		t.Fatal("local data crossed devices", items, err)
	}
	if err := s.DeletePurchase(ctx, "local", copied); err != nil {
		t.Fatal(err)
	}
	if ok, err := s.RecoverBrowserPurchases(ctx, account, session, "local"); err != nil || !ok {
		t.Fatal(ok, err)
	}
	if items, err := s.ListPurchases(ctx, "local"); err != nil || len(items) != 1 || items[0].Name != "Already in browser" {
		t.Fatal("retry resurrected deleted data", items, err)
	}
	for i, tc := range [][2]string{{account, expired}, {id, second}, {account, id}} {
		if ok, err := s.RecoverBrowserPurchases(ctx, tc[0], tc[1], fmt.Sprint("foreign-", i)); err != nil || ok {
			t.Fatal("unauthorized recovery", tc, ok, err)
		}
	}
}
