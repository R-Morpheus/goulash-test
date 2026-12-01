package catalog

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestConcurrentDispatchRequestsPreserveSingleSnapshot(t *testing.T) {
	ctx, store, data := purchaseFixture(t)
	const owner = "browser"
	_, err := store.CreatePurchase(ctx, owner, PurchaseInput{ID: purchaseID, Name: "Закупка", OfferID: data.Offers[0].ID})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.PutCandidate(ctx, owner, purchaseID, "demo-volna", "demo-volna-water"); err != nil {
		t.Fatal(err)
	}
	type attempt struct {
		supplier, text string
		job            *DispatchJob
		err            error
	}
	var attempts [8]attempt
	start := make(chan struct{})
	var clients sync.WaitGroup
	for i := range attempts {
		supplier := []string{data.Supplier.ID, "demo-volna"}[i%2]
		attempts[i] = attempt{supplier: supplier, text: fmt.Sprintf("Запрос %d", i)}
		clients.Go(func() {
			<-start
			a := &attempts[i]
			a.job, a.err = store.QueueDispatch(ctx, owner, purchaseID, a.supplier, a.text)
		})
	}
	close(start)
	clients.Wait()
	stored, err := store.GetDispatch(ctx, owner, purchaseID)
	if err != nil || stored == nil {
		t.Fatalf("read queued job: %+v, %v", stored, err)
	}
	winners := 0
	for _, a := range attempts {
		if a.err != nil || a.job == nil || a.job.ID != stored.ID || a.job.Text != stored.Text || a.job.SupplierID != stored.SupplierID {
			t.Fatalf("conflicting enqueue response: %+v, %v; stored: %+v", a.job, a.err, stored)
		}
		if a.text == stored.Text && a.supplier == stored.SupplierID {
			winners++
		}
	}
	if winners != 1 || stored.Status != "queued" {
		t.Fatalf("expected one original request, got %d: %+v", winners, stored)
	}
}

func TestConcurrentDispatchPublishersSkipLockedJob(t *testing.T) {
	ctx, store, data := purchaseFixture(t)
	var jobs [2]*DispatchJob
	for i, owner := range []string{"first", "second"} {
		if _, err := store.CreatePurchase(ctx, owner, PurchaseInput{ID: purchaseID, Name: "Закупка", OfferID: data.Offers[0].ID}); err != nil {
			t.Fatal(err)
		}
		job, err := store.QueueDispatch(ctx, owner, purchaseID, data.Supplier.ID, "Получить КП")
		if err != nil {
			t.Fatal(err)
		}
		jobs[i] = job
	}
	started := make(chan string, 1)
	release := make(chan struct{})
	publisherDone := make(chan error, 1)
	brokerFailure := errors.New("test broker rejected publication")
	go func() {
		_, err := store.PublishDispatch(ctx, func(ctx context.Context, id string) error {
			started <- id
			select {
			case <-release:
				return brokerFailure
			case <-ctx.Done():
				return ctx.Err()
			}
		})
		publisherDone <- err
	}()
	var held string
	select {
	case held = <-started:
	case err := <-publisherDone:
		t.Fatalf("first publisher returned before claiming work: %v", err)
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	var second string
	sent, err := store.PublishDispatch(ctx, func(_ context.Context, id string) error { second = id; return nil })
	close(release)
	firstErr := <-publisherDone
	differentJobs := (held == jobs[0].ID && second == jobs[1].ID) || (held == jobs[1].ID && second == jobs[0].ID)
	if !errors.Is(firstErr, brokerFailure) || err != nil || !sent || !differentJobs {
		t.Fatalf("publishers claimed %q and %q, sent=%t errors=(%v, %v)", held, second, sent, firstErr, err)
	}
	var retried string
	sent, err = store.PublishDispatch(ctx, func(_ context.Context, id string) error { retried = id; return nil })
	if err != nil || !sent || retried != held {
		t.Fatalf("retry after rollback: %q, sent=%t, err=%v", retried, sent, err)
	}
}

func TestDispatchFailedCommitDoesNotReportSuccess(t *testing.T) {
	ctx, store, data := purchaseFixture(t)
	const owner = "browser"
	p, err := store.CreatePurchase(ctx, owner, PurchaseInput{ID: purchaseID, Name: "Закупка", OfferID: data.Offers[0].ID})
	if err != nil {
		t.Fatal(err)
	}
	// The trigger lives in this test's schema. Fail COMMIT after the store's INSERT/UPDATE has succeeded.
	const trigger = `CREATE CONSTRAINT TRIGGER reject_dispatch_commit AFTER INSERT OR UPDATE ON purchase_dispatch_jobs
		DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_dispatch_commit()`
	exec := func(statement string) {
		t.Helper()
		if _, err := store.Pool.Exec(ctx, statement); err != nil {
			t.Fatal(err)
		}
	}
	isCommitFailure := func(err error) bool {
		var dbErr *pgconn.PgError
		return errors.As(err, &dbErr) && dbErr.Message == "test dispatch commit failure"
	}
	exec(`CREATE FUNCTION fail_dispatch_commit() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'test dispatch commit failure'; END; $$`)
	exec(trigger)
	queue := func() (*DispatchJob, error) {
		return store.QueueDispatch(ctx, owner, purchaseID, data.Supplier.ID, "Запрос КП")
	}
	if job, err := queue(); !isCommitFailure(err) || job != nil {
		t.Fatalf("enqueue commit failed, returned job=%+v err=%v", job, err)
	}
	current, err := store.GetPurchase(ctx, owner, purchaseID)
	if err != nil || current.DispatchStatus != "" || !current.UpdatedAt.Equal(p.UpdatedAt) {
		t.Fatalf("failed enqueue changed purchase: %+v, %v", current.Purchase, err)
	}
	const dropTrigger = `DROP TRIGGER reject_dispatch_commit ON purchase_dispatch_jobs`
	exec(dropTrigger)
	job, err := queue()
	if err != nil {
		t.Fatal(err)
	}
	exec(trigger)
	var published []string
	confirm := func(_ context.Context, id string) error { published = append(published, id); return nil }
	if sent, err := store.PublishDispatch(ctx, confirm); !isCommitFailure(err) || sent {
		t.Fatalf("publication commit failed, returned sent=%t err=%v", sent, err)
	}
	exec(dropTrigger)
	if sent, err := store.PublishDispatch(ctx, confirm); err != nil || !sent {
		t.Fatalf("publication after rollback: sent=%t err=%v", sent, err)
	}
	if len(published) != 2 || published[0] != job.ID || published[1] != job.ID {
		t.Fatalf("expected redelivery of the original job, got %v", published)
	}
}
