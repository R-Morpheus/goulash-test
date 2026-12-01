package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"

	"goulash-test/internal/catalog"
)

func TestDispatchLifecycle(t *testing.T) {
	api, store := databaseAPI(t)
	ctx := t.Context()
	created := purchaseRequest(t, api, "POST", purchasePath, `{"name":"Вода","offerId":"demo-volna-water"}`, nil)
	if created.Code != 201 {
		t.Fatalf("create: %d %s", created.Code, created.Body)
	}
	cookie := created.Result().Cookies()[0]
	path := created.Header().Get("Location")
	request := func(method, body string, owner *http.Cookie, want int) *catalog.DispatchJob {
		t.Helper()
		w := purchaseRequest(t, api, method, path+"/dispatch", body, owner)
		if w.Code != want {
			t.Fatalf("%s: %d %s, expected %d", method, w.Code, w.Body, want)
		}
		if want >= 400 {
			return nil
		}
		var response dispatchResponse
		if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		return response.Job
	}
	if j := request("GET", "", cookie, 200); j != nil {
		t.Fatal(j)
	}
	stranger := purchaseRequest(t, api, "GET", purchasePath, "", nil).Result().Cookies()[0]
	body := `{"supplierId":"demo-volna","text":"КП на 20 л"}`
	request("POST", body, stranger, 404)
	request("GET", "", stranger, 404)
	request("POST", `{"supplierId":"other","text":"demo"}`, cookie, 404)
	request("POST", `{"supplierId":"demo-volna","text":"  "}`, cookie, 400)
	request("POST", `{"supplierId":"demo-volna","text":"`+strings.Repeat("a", 8001)+`"}`, cookie, 400)
	original := request("POST", body, cookie, 202)
	if original == nil || original.Status != "queued" || original.Text != "КП на 20 л" || original.SupplierID != "demo-volna" || original.QueuedAt.IsZero() {
		t.Fatalf("initial: %+v", original)
	}
	if replay := request("POST", `{"supplierId":"other","text":"new"}`, cookie, 202); replay.ID != original.ID || replay.Text != original.Text || replay.SupplierID != original.SupplierID {
		t.Fatalf("changed snapshot: %+v", replay)
	}
	unavailable := errors.New("broker unavailable")
	if sent, err := store.PublishDispatch(ctx, func(context.Context, string) error { return unavailable }); sent || !errors.Is(err, unavailable) {
		t.Fatalf("publication failure lost: %v %v", sent, err)
	}
	publish := func(_ context.Context, id string) error {
		if id != original.ID {
			t.Fatalf("published %s", id)
		}
		return nil
	}
	if sent, err := store.PublishDispatch(ctx, publish); !sent || err != nil {
		t.Fatalf("failed retry: %v %v", sent, err)
	}
	if sent, err := store.PublishDispatch(ctx, publish); sent || err != nil {
		t.Fatalf("redundant confirmation: %v %v", sent, err)
	}
	started, err := store.StartDispatch(ctx, original.ID)
	if err != nil || started.IsZero() {
		t.Fatalf("start %v %v", started, err)
	}
	again, err := store.StartDispatch(ctx, original.ID)
	if err != nil || !again.Equal(started) {
		t.Fatalf("redelivery reset timer: %v %v", again, err)
	}
	if running := request("GET", "", cookie, 200); running.Status != "processing" || running.StartedAt == nil || running.CompletedAt != nil {
		t.Fatalf("processing: %+v", running)
	}
	if err = store.CompleteDispatch(ctx, original.ID); err != nil {
		t.Fatal(err)
	}
	done := request("GET", "", cookie, 200)
	if done.Status != "completed" || done.CompletedAt == nil || done.CompletedAt.Before(started) {
		t.Fatalf("completed: %+v", done)
	}
	if again, err = store.StartDispatch(ctx, original.ID); err != nil || !again.IsZero() {
		t.Fatalf("completed dispatch restarted: %v %v", again, err)
	}
	list := purchaseRequest(t, api, "GET", purchasePath, "", cookie)
	if !strings.Contains(list.Body.String(), `"dispatchStatus":"completed"`) {
		t.Fatalf("list: %s", list.Body)
	}
	detail := purchaseRequest(t, api, "GET", path, "", cookie)
	if !strings.Contains(detail.Body.String(), `"dispatchStatus":"completed"`) {
		t.Fatalf("detail: %s", detail.Body)
	}
	deleted := purchaseRequest(t, api, "DELETE", path, "", cookie)
	if deleted.Code != 204 {
		t.Fatal(deleted.Body)
	}
	request("GET", "", cookie, 404)
	var count int
	if err = store.Pool.QueryRow(ctx, `SELECT count(*) FROM purchase_dispatch_jobs`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("orphaned job: %d %v", count, err)
	}
}
