package catalog

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

const purchaseID = "9a7ca2be-f0a9-4395-a30d-db3781aa00e7"

func purchaseFixture(t *testing.T) (context.Context, Store, ImportData) {
	t.Helper()
	ctx, s := testStore(t)
	if err := s.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC().Truncate(time.Microsecond)
	supplier := Supplier{ID: "supplier", Name: "Поставщик", ContactEmail: "sales@example.test", SourceURL: "https://example.test", CheckedAt: now}
	offer := Offer{ID: "cocoa", SupplierID: supplier.ID, Name: "Какао", Unit: "кг", Category: "Сырьё",
		SourceURL: supplier.SourceURL + "/cocoa", TermsURLs: []string{supplier.SourceURL + "/conditions"},
		CheckedAt: now, Prices: []Price{{MinQuantity: 1, UnitPriceKopecks: 25000}}}
	other := offer
	other.ID, other.Name = "vanilla", "Ваниль"
	data := ImportData{supplier, []Offer{offer, other}}
	if err := s.Import(ctx, data); err != nil {
		t.Fatal(err)
	}
	return ctx, s, data
}

func TestPurchaseSnapshotAndRetry(t *testing.T) {
	ctx, s, data := purchaseFixture(t)
	input := PurchaseInput{ID: purchaseID, Name: "Кондитерский цех", Query: "какао", Destination: "Казань", Quantity: 20, Unit: "кг", OfferID: "missing"}
	if _, err := s.CreatePurchase(ctx, "one", input); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("create with absent offer: %v", err)
	}
	if list, err := s.ListPurchases(ctx, "one"); err != nil || list == nil || len(list) != 0 {
		t.Fatalf("partial purchase after failed create: %+v, %v", list, err)
	}
	input.OfferID = "cocoa"
	created, err := s.CreatePurchase(ctx, "one", input)
	if err != nil || created.CandidateCount != 1 || created.Name != input.Name || created.Query != input.Query ||
		created.Destination != input.Destination || created.Quantity != input.Quantity || created.Unit != input.Unit ||
		created.CreatedAt.IsZero() || created.UpdatedAt.IsZero() || len(created.Candidates) != 1 {
		t.Fatalf("create: %+v, %v", created, err)
	}
	first := created.Candidates[0]
	if first.Supplier.ContactEmail != data.Supplier.ContactEmail || first.Offer.ID != "cocoa" ||
		first.Quantity != input.Quantity || first.Unit != input.Unit || first.Status != "new" || first.Version < 1 {
		t.Fatalf("initial candidate: %+v", first)
	}
	note, status := "Ждём ответ в среду", "awaiting_quote"
	updated, err := s.UpdateCandidate(ctx, "one", purchaseID, "supplier", CandidatePatch{Version: first.Version, Status: &status, Note: &note})
	if err != nil || updated.Status != status || updated.Note != note || updated.Version <= first.Version || updated.Quantity != input.Quantity || updated.Unit != input.Unit {
		t.Fatalf("update: %+v, %v", updated, err)
	}

	// Remove the saved offer and change contact information in the live catalog.
	data.Supplier.ContactEmail = "new@example.test"
	data.Supplier.CheckedAt = data.Supplier.CheckedAt.Add(time.Hour)
	data.Offers = data.Offers[1:]
	if err := s.Import(ctx, data); err != nil {
		t.Fatal(err)
	}
	if _, err := s.GetOffer(ctx, "cocoa"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("old offer still in catalog: %v", err)
	}
	retried, err := s.PutCandidate(ctx, "one", purchaseID, "supplier", "cocoa")
	if err != nil || retried.Version != updated.Version || retried.Note != note || retried.Supplier.ContactEmail != first.Supplier.ContactEmail ||
		len(retried.Offer.Prices) != 1 || retried.Offer.Prices[0].UnitPriceKopecks != 25000 ||
		len(retried.Offer.TermsURLs) != 1 || retried.Offer.TermsURLs[0] != first.Offer.TermsURLs[0] {
		t.Fatalf("retry after reimport changed snapshot: %+v, %v", retried, err)
	}
	input.Name, input.OfferID = "Повтор", "vanilla"
	again, err := s.CreatePurchase(ctx, "one", input)
	if err != nil || again.Name != created.Name || again.CandidateCount != 1 || again.Candidates[0].Offer.ID != "cocoa" ||
		again.Candidates[0].Version != updated.Version || !again.CreatedAt.Equal(created.CreatedAt) {
		t.Fatalf("create retry overwrote work: %+v, %v", again, err)
	}
	if _, err := s.PutCandidate(ctx, "one", purchaseID, "another-supplier", "vanilla"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("offer accepted for wrong supplier: %v", err)
	}
	switched, err := s.PutCandidate(ctx, "one", purchaseID, "supplier", "vanilla")
	if err != nil || switched.Offer.ID != "vanilla" || switched.Status != status || switched.Note != note ||
		switched.Supplier.ContactEmail != data.Supplier.ContactEmail || switched.Version <= updated.Version || switched.Quantity != input.Quantity {
		t.Fatalf("switch offer: %+v, %v", switched, err)
	}
	if _, err := s.UpdateCandidate(ctx, "one", purchaseID, "supplier", CandidatePatch{Version: updated.Version, Note: &note}); !errors.Is(err, ErrCandidateConflict) {
		t.Fatalf("stale edit after switching offers: %v", err)
	}
	empty := ""
	cleared, err := s.UpdateCandidate(ctx, "one", purchaseID, "supplier", CandidatePatch{Version: switched.Version, Note: &empty})
	if err != nil || cleared.Note != "" || cleared.Status != status {
		t.Fatalf("clear note independently: %+v, %v", cleared, err)
	}
	if list, err := s.ListPurchases(ctx, "one"); err != nil || len(list) != 1 || list[0].CandidateCount != 1 || !list[0].UpdatedAt.After(created.CreatedAt) {
		t.Fatalf("list after update: %+v, %v", list, err)
	}
	if err := s.DeleteCandidate(ctx, "one", purchaseID, "supplier"); err != nil {
		t.Fatal(err)
	}
	again, err = s.CreatePurchase(ctx, "one", input)
	if err != nil || again.CandidateCount != 0 || again.Candidates == nil || len(again.Candidates) != 0 {
		t.Fatalf("create retry resurrected deleted candidate: %+v, %v", again, err)
	}
	if err := s.DeleteCandidate(ctx, "one", purchaseID, "supplier"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("absent candidate delete: %v", err)
	}
	readded, err := s.PutCandidate(ctx, "one", purchaseID, "supplier", "vanilla")
	if err != nil || readded.Version <= cleared.Version || readded.Status != "new" || readded.Note != "" {
		t.Fatalf("re-added candidate: %+v, %v", readded, err)
	}
	if _, err := s.UpdateCandidate(ctx, "one", purchaseID, "supplier", CandidatePatch{Version: first.Version, Note: &note}); !errors.Is(err, ErrCandidateConflict) {
		t.Fatalf("an old tab modified the replacement candidate: %v", err)
	}
}

func TestPurchaseOwnerIsolation(t *testing.T) {
	ctx, s, _ := purchaseFixture(t)
	input := PurchaseInput{ID: purchaseID, Name: "Первая закупка", OfferID: "cocoa"}
	if _, err := s.CreatePurchase(ctx, "one", input); err != nil {
		t.Fatal(err)
	}
	if got, err := s.ListPurchases(ctx, "two"); err != nil || len(got) != 0 {
		t.Fatalf("foreign list: %+v, %v", got, err)
	}
	if _, err := s.GetPurchase(ctx, "two", purchaseID); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("foreign read: %v", err)
	}
	if _, err := s.PutCandidate(ctx, "two", purchaseID, "supplier", "vanilla"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("foreign add: %v", err)
	}
	if _, err := s.UpdateCandidate(ctx, "two", purchaseID, "supplier", CandidatePatch{Version: 99}); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("foreign edit: %v", err)
	}
	if err := s.DeleteCandidate(ctx, "two", purchaseID, "supplier"); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("foreign candidate delete: %v", err)
	}
	if err := s.DeletePurchase(ctx, "two", purchaseID); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("foreign purchase delete: %v", err)
	}
	input.Name, input.OfferID = "Отдельная закупка", ""
	second, err := s.CreatePurchase(ctx, "two", input)
	if err != nil || second.Name != input.Name || second.CandidateCount != 0 || second.Candidates == nil {
		t.Fatalf("independent owner with same UUID: %+v, %v", second, err)
	}
	if _, err := s.PutCandidate(ctx, "two", purchaseID, "supplier", "vanilla"); err != nil {
		t.Fatal(err)
	}
	if err := s.DeletePurchase(ctx, "one", purchaseID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.GetPurchase(ctx, "one", purchaseID); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("deleted purchase: %v", err)
	}
	var orphans int
	if err := s.Pool.QueryRow(ctx, "SELECT count(*) FROM purchase_candidates WHERE owner_key = 'one'").Scan(&orphans); err != nil || orphans != 0 {
		t.Fatalf("cascade left %d rows: %v", orphans, err)
	}
	second, err = s.GetPurchase(ctx, "two", purchaseID)
	if err != nil || second.CandidateCount != 1 || second.Candidates[0].Offer.ID != "vanilla" {
		t.Fatalf("deleting purchase affected other owner: %+v, %v", second, err)
	}
}

func TestConcurrentPurchaseWrites(t *testing.T) {
	ctx, s, _ := purchaseFixture(t)
	input := PurchaseInput{ID: purchaseID, Name: "Закупка", OfferID: "cocoa"}
	var created [2]PurchaseDetail
	var errs [2]error
	var group sync.WaitGroup
	for i := range created {
		group.Go(func() { created[i], errs[i] = s.CreatePurchase(ctx, "owner", input) })
	}
	group.Wait()
	for i := range created {
		if errs[i] != nil || created[i].CandidateCount != 1 || len(created[i].Candidates) != 1 {
			t.Fatalf("concurrent create: %+v, %v", created[i], errs[i])
		}
	}
	version := created[0].Candidates[0].Version
	first, firstPID := testSession(t, ctx, s)
	second, secondPID := testSession(t, ctx, s)
	lock, err := s.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = lock.Rollback(ctx) }()
	if _, err := lock.Exec(ctx, `SELECT supplier_id FROM purchase_candidates
		WHERE owner_key='owner' AND purchase_id=$1 AND supplier_id='supplier' FOR UPDATE`, purchaseID); err != nil {
		t.Fatal(err)
	}
	// The first editor owns the parent lock. The second submits the same original version.
	edit := func(writer Store, note string) <-chan error {
		done := make(chan error, 1)
		go func() {
			_, err := writer.UpdateCandidate(ctx, "owner", purchaseID, "supplier", CandidatePatch{Version: version, Note: &note})
			done <- err
		}()
		return done
	}
	firstEdit := edit(first, "Первый")
	waitForBlock(t, ctx, s, firstPID, lock.Conn().PgConn().PID())
	secondEdit := edit(second, "Второй")
	waitForBlock(t, ctx, s, secondPID, firstPID)
	if err := lock.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	if err := <-firstEdit; err != nil {
		t.Fatalf("first edit failed: %v", err)
	}
	if err := <-secondEdit; !errors.Is(err, ErrCandidateConflict) {
		t.Fatalf("second edit must report stale version: %v", err)
	}
	detail, err := s.GetPurchase(ctx, "owner", purchaseID)
	if err != nil || len(detail.Candidates) != 1 || detail.Candidates[0].Version != version+1 || detail.Candidates[0].Note != "Первый" {
		t.Fatalf("lost concurrent edit: %+v, %v", detail, err)
	}
}

func TestUpgradePurchasesFromV3(t *testing.T) {
	ctx, s := testStore(t)
	for _, schema := range []string{initialSchema, offerTermsSchema, purchaseSchema} {
		if _, err := s.Pool.Exec(ctx, schema); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.Pool.Exec(ctx, `CREATE TABLE catalog_migrations (version integer PRIMARY KEY);
		INSERT INTO catalog_migrations VALUES (1), (2), (3)`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Pool.Exec(ctx, `INSERT INTO purchases (owner_key,id,name,query,destination,quantity,unit)
		SELECT owner_key,$1,'Выпечка','ваниль','Москва',5,'кг' FROM (VALUES ('one'),('two')) AS owners(owner_key)`, purchaseID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Pool.Exec(ctx, `INSERT INTO purchase_candidates
		(owner_key,purchase_id,supplier_id,supplier_snapshot,offer_snapshot,status,note,version)
		SELECT owner_key,$1,supplier,jsonb_build_object('id',supplier),jsonb_build_object('id',supplier || '-offer'),
			'awaiting_quote','Ждём ответ',version
		FROM (VALUES ('one','first',3), ('one','second',10), ('two','first',20)) AS saved(owner_key,supplier,version)`, purchaseID); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := s.Migrate(ctx); err != nil {
			t.Fatal(err)
		}
	}
	note := "Срок подтверждён"
	for _, tc := range []struct {
		owner         string
		before, after int64
	}{
		{"one", 3, 11},
		{"two", 20, 21},
	} {
		detail, err := s.GetPurchase(ctx, tc.owner, purchaseID)
		if err != nil || len(detail.Candidates) == 0 || detail.Candidates[0].Note != "Ждём ответ" ||
			detail.Candidates[0].Version != tc.before || detail.Candidates[0].Offer.ID != "first-offer" {
			t.Fatalf("migrated purchase for %s: %+v, %v", tc.owner, detail, err)
		}
		saved, err := s.UpdateCandidate(ctx, tc.owner, purchaseID, "first", CandidatePatch{Version: tc.before, Note: &note})
		if err != nil || saved.Status != "awaiting_quote" || saved.Note != note || saved.Version != tc.after {
			t.Fatalf("post-migration edit for %s: %+v, %v", tc.owner, saved, err)
		}
	}
}
