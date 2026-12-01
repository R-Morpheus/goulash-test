package httpapi

import (
	"goulash-test/internal/catalog"
	"net/http"
	"strings"
)

type dispatchResponse struct {
	Job *catalog.DispatchJob `json:"job"`
}

func (api purchaseAPI) dispatchStatus(w http.ResponseWriter, r *http.Request) {
	owner := api.existingOwner(w, r)
	if owner == "" {
		return
	}
	job, err := api.store.GetDispatch(r.Context(), owner, r.PathValue("id"))
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, dispatchResponse{job})
}
func (api purchaseAPI) dispatch(w http.ResponseWriter, r *http.Request) {
	owner := api.existingOwner(w, r)
	if owner == "" {
		return
	}
	var supplierID, requestText string
	if !readFields(w, r, map[string]any{"supplierId": &supplierID, "text": &requestText}) {
		return
	}
	if !validCatalogID(supplierID) || strings.TrimSpace(requestText) == "" || !validText(requestText, 8000) {
		writeError(w, http.StatusBadRequest, "provide a supplier and request text of 1 to 8000 characters")
		return
	}
	job, err := api.store.QueueDispatch(r.Context(), owner, r.PathValue("id"), supplierID, requestText)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusAccepted, dispatchResponse{job})
}
