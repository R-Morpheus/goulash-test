package httpapi

import (
	"net/http"

	"goulash-test/internal/pricing"
)

func registerRecommendations(mux *http.ServeMux, store offerStore) {
	mux.HandleFunc("GET /api/v1/recommendations", func(w http.ResponseWriter, r *http.Request) {
		search, err := parseSearch(r.URL.RawQuery, false)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		matches, err := store.RecommendationCandidates(r.Context(), search.filter)
		if err != nil {
			storeError(w, err)
			return
		}
		lot := pricing.Lot{Quantity: search.quantity, Unit: search.unit, Destination: search.filter.Destination}
		writeJSON(w, http.StatusOK, struct {
			Items []pricing.Recommendation `json:"items"`
		}{pricing.Recommend(matches, search.filter, lot)})
	})
}
