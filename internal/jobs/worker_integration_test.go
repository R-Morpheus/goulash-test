package jobs

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"

	"goulash-test/internal/catalog"
	"goulash-test/internal/testutil/testpostgres"
)

func TestDispatchWorkerResumesInterruptedJob(t *testing.T) {
	url := os.Getenv("TEST_AMQP_URL")
	if url == "" {
		t.Skip("set TEST_AMQP_URL and TEST_DATABASE_URL for the worker integration test")
	}
	ctx, pool := testpostgres.New(t)
	store := &catalog.Store{Pool: pool}
	if err := store.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	conn, err := amqp.Dial(url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	ch, err := conn.Channel()
	if err != nil {
		t.Fatal(err)
	}
	queue := fmt.Sprintf("goulash.test.%d.%d", os.Getpid(), time.Now().UnixNano())
	t.Cleanup(func() { _, _ = ch.QueueDelete(queue, false, false, false) })
	const owner = "demo-browser"
	p, err := store.CreatePurchase(ctx, owner, catalog.PurchaseInput{ID: "a89a68bb-c1ab-4839-9b23-b269bcc698c5", Name: "Закупка", OfferID: "demo-volna-water"})
	if err != nil {
		t.Fatal(err)
	}
	job, err := store.QueueDispatch(ctx, owner, p.ID, "demo-volna", "Демонстрационный запрос")
	if err != nil {
		t.Fatal(err)
	}
	if job.Status != "queued" {
		t.Fatalf("initial: %+v", job)
	}
	start := func() func() {
		run, cancel := context.WithCancel(ctx)
		done := make(chan error, 1)
		go func() { done <- session(run, store, url, queue) }()
		stop := func() {
			cancel()
			select {
			case err := <-done:
				if err != nil && !errors.Is(err, context.Canceled) {
					t.Errorf("worker: %v", err)
				}
			case <-time.After(4 * time.Second):
				t.Error("worker did not stop")
			}
		}
		return stop
	}
	waitFor := func(status string) *catalog.DispatchJob {
		t.Helper()
		deadline := time.Now().Add(10 * time.Second)
		for time.Now().Before(deadline) {
			job, err := store.GetDispatch(ctx, owner, p.ID)
			if err != nil {
				t.Fatal(err)
			}
			if job.Status == status {
				return job
			}
			time.Sleep(40 * time.Millisecond)
		}
		t.Fatalf("job did not reach %s", status)
		return nil
	}
	// Stop the consumer before acknowledging. The publisher has already confirmed this ID.
	var processing *catalog.DispatchJob
	func() { stop := start(); defer stop(); processing = waitFor("processing") }()
	stop := start()
	defer stop()
	completed := waitFor("completed")
	if completed.ID != job.ID || completed.StartedAt == nil || processing.StartedAt == nil || !completed.StartedAt.Equal(*processing.StartedAt) || completed.CompletedAt == nil || completed.Text != job.Text {
		t.Fatalf("redelivery produced a different job: %+v", completed)
	}
}
