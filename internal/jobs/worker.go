// Package jobs dispatches saved demo requests. The broker carries job IDs; request text stays in PostgreSQL.
package jobs

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	amqp "github.com/rabbitmq/amqp091-go"
	"golang.org/x/sync/errgroup"

	"goulash-test/internal/catalog"
)

const queueName = "goulash.purchase.dispatch.v1"
const demoProcessingTime = 4 * time.Second

func Run(ctx context.Context, store *catalog.Store, address string) error {
	if _, err := amqp.ParseURI(address); address == "" || err != nil {
		return errors.New("set AMQP_URL to a valid broker URL")
	}
	for ctx.Err() == nil {
		err := session(ctx, store, address, queueName)
		if ctx.Err() != nil {
			break
		}
		slog.Warn("dispatch worker reconnecting", "error", err)
		if err := wait(ctx, 2*time.Second); err != nil {
			break
		}
	}
	return nil
}

func session(ctx context.Context, store *catalog.Store, address, queue string) error {
	conn, err := amqp.DialConfig(address, amqp.Config{Dial: amqp.DefaultDial(5 * time.Second)})
	if err != nil {
		return err
	}
	defer func() { _ = conn.Close() }()
	writer, err := conn.Channel()
	if err != nil {
		return err
	}
	if _, err = writer.QueueDeclare(queue, true, false, false, false, nil); err != nil {
		return err
	}
	if err = writer.Confirm(false); err != nil {
		return err
	}
	returns := writer.NotifyReturn(make(chan amqp.Return, 1))
	reader, err := conn.Channel()
	if err != nil {
		return err
	}
	if err = reader.Qos(1, 0, false); err != nil {
		return err
	}
	// Unacknowledged IDs are returned to the queue when this session closes.
	deliveries, err := reader.ConsumeWithContext(ctx, queue, "", false, false, false, false, nil)
	if err != nil {
		return err
	}
	group, ctx := errgroup.WithContext(ctx)
	group.Go(func() error { return publishPending(ctx, store, writer, returns, queue) })
	group.Go(func() error { return consume(ctx, store, deliveries) })
	slog.Info("dispatch worker ready", "queue", queue)
	return group.Wait()
}

func publishPending(ctx context.Context, store *catalog.Store, writer *amqp.Channel, returns <-chan amqp.Return, queue string) error {
	publish := func(ctx context.Context, id string) error {
		confirm, err := writer.PublishWithDeferredConfirmWithContext(ctx, "", queue, true, false, amqp.Publishing{
			DeliveryMode: amqp.Persistent, ContentType: "text/plain", MessageId: id, Body: []byte(id),
		})
		if err != nil {
			return err
		}
		ok, err := confirm.WaitContext(ctx)
		if err != nil {
			return err
		}
		if !ok {
			return errors.New("broker did not confirm dispatch")
		}
		select {
		case <-returns:
			return errors.New("broker could not route dispatch")
		default:
			return nil
		}
	}
	for {
		attempt, cancel := context.WithTimeout(ctx, 10*time.Second)
		sent, err := store.PublishDispatch(attempt, publish)
		cancel()
		if err != nil {
			return err
		}
		if !sent {
			if err := wait(ctx, 500*time.Millisecond); err != nil {
				return err
			}
		}
	}
}

func consume(ctx context.Context, store *catalog.Store, deliveries <-chan amqp.Delivery) error {
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case msg, ok := <-deliveries:
			if !ok {
				if ctx.Err() != nil {
					return ctx.Err()
				}
				return errors.New("broker closed dispatch consumer")
			}
			var uuid pgtype.UUID
			id := string(msg.Body)
			if err := uuid.Scan(id); err != nil {
				if err = msg.Reject(false); err != nil {
					return err
				}
				continue
			}
			started, err := store.StartDispatch(ctx, id)
			if err != nil {
				return err
			}
			if !started.IsZero() {
				// No external service is contacted. Only simulate the wait once across redeliveries.
				if err = wait(ctx, time.Until(started.Add(demoProcessingTime))); err != nil {
					return err
				}
				if err = store.CompleteDispatch(ctx, id); err != nil {
					return err
				}
			}
			if err = msg.Ack(false); err != nil {
				return err
			}
		}
	}
}

func wait(ctx context.Context, d time.Duration) error {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}
