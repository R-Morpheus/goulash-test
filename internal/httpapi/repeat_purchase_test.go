package httpapi

import (
	"encoding/json"
	"testing"
)

func TestRepeatPurchaseHTTPWithPostgres(t *testing.T) {
	handler, _ := databaseAPI(t)
	source := purchaseRequest(t, handler, "POST", purchasePath, `{"name":"Черновик"}`, nil)
	if source.Code != 201 {
		t.Fatalf("create source: %d %s", source.Code, source.Body)
	}
	owner := source.Result().Cookies()[0]
	sourcePath := source.Header().Get("Location")
	endpoint := sourcePath + "/repeat"
	const target = "9a7ca2be-f0a9-4395-a30d-db3781aa00e8"
	const body = `{"id":"` + target + `"}`
	if w := purchaseRequest(t, handler, "POST", endpoint, body, nil); w.Code != 404 {
		t.Fatalf("without cookie: %d", w.Code)
	}
	var purchase struct{ ID string }
	if err := json.Unmarshal(source.Body.Bytes(), &purchase); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []string{`{}`, `{"id":"no"}`, `{"id":"` + purchase.ID + `"}`, `{"id":null}`, `{"id":"` + target + `","owner":"other"}`} {
		if w := purchaseRequest(t, handler, "POST", endpoint, invalid, owner); w.Code != 400 {
			t.Errorf("invalid %s: %d %s", invalid, w.Code, w.Body)
		}
	}
	for _, status := range []int{201, 200} {
		w := purchaseRequest(t, handler, "POST", endpoint, body, owner)
		if w.Code != status || w.Header().Get("Location") != purchasePath+"/"+target || w.Body.String() != body+"\n" {
			t.Fatalf("repeat: %d %s %v", w.Code, w.Body, w.Header())
		}
	}
	newSource := purchaseRequest(t, handler, "POST", purchasePath, `{"name":"Ещё одна закупка"}`, owner)
	if w := purchaseRequest(t, handler, "POST", newSource.Header().Get("Location")+"/repeat", body, owner); w.Code != 409 {
		t.Fatalf("conflicting retry: %d %s", w.Code, w.Body)
	}
}
