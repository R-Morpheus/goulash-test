package httpapi

import (
	_ "embed"
	"html/template"
	"log/slog"
	"net/http"

	"goulash-test/internal/catalog"
)

//go:embed supplier_document.html
var supplierDocumentHTML string

var supplierDocumentPage = template.Must(template.New("document").Parse(supplierDocumentHTML))

func registerSupplierDocuments(mux *http.ServeMux, store offerStore) {
	mux.HandleFunc("GET /api/v1/suppliers/{id}/documents/{documentId}", func(w http.ResponseWriter, r *http.Request) {
		supplier, err := store.GetSupplier(r.Context(), r.PathValue("id"))
		if err != nil {
			storeError(w, err)
			return
		}
		if supplier.Profile != nil && supplier.Profile.Demo {
			for _, doc := range supplier.Profile.Documents {
				if doc.ID != r.PathValue("documentId") {
					continue
				}
				w.Header().Set("Content-Type", "text/html; charset=utf-8")
				err := supplierDocumentPage.Execute(w, struct {
					Supplier catalog.Supplier
					Document catalog.SupplierDocument
				}{supplier, doc})
				if err != nil {
					slog.Error("could not write supplier document", "error", err)
				}
				return
			}
		}
		writeError(w, http.StatusNotFound, "document not found")
	})
}
