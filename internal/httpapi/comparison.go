package httpapi

import (
	"net/http"

	"goulash-test/internal/pricing"
)

func (api purchaseAPI) comparison(w http.ResponseWriter, r *http.Request) {
	if p := api.loadPurchase(w, r); p != nil {
		writeJSON(w, http.StatusOK, struct {
			Items []pricing.ComparisonItem `json:"items"`
		}{pricing.Compare(p)})
	}
}
