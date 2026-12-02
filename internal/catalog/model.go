package catalog

import (
	"strings"
	"time"
	"unicode"

	"goulash-test/internal/geo"
)

type Review struct {
	Author string `json:"author"`
	Rating int    `json:"rating"`
	Text   string `json:"text"`
}

type SupplierDocument struct {
	ID          string `json:"id"`
	Kind        string `json:"kind"`
	Title       string `json:"title"`
	Description string `json:"description"`
	OfferID     string `json:"offerId,omitempty"`
	Product     string `json:"product,omitempty"`
}

type SupplierProfile struct {
	Demo             bool               `json:"demo"`
	WarehouseCity    string             `json:"warehouseCity"`
	WarehouseAddress string             `json:"warehouseAddress"`
	DispatchDays     int                `json:"dispatchDays"`
	OrderCount       *int64             `json:"orderCount,omitempty"`
	Reviews          []Review           `json:"reviews"`
	Documents        []SupplierDocument `json:"documents,omitempty"`
}

type Supplier struct {
	ID            string           `json:"id"`
	Name          string           `json:"name"`
	Website       string           `json:"website"`
	ContactEmail  string           `json:"contactEmail"`
	DeliveryScope string           `json:"deliveryScope"`
	SourceURL     string           `json:"sourceUrl"`
	CheckedAt     time.Time        `json:"checkedAt"`
	Profile       *SupplierProfile `json:"profile,omitempty"`
}

type SupplierOffer struct {
	Offer    Offer
	Supplier Supplier
}

type Price struct {
	MinQuantity      float64 `json:"minQuantity"`
	UnitPriceKopecks int64   `json:"unitPriceKopecks"`
}

type Offer struct {
	ID                 string    `json:"id"`
	SupplierID         string    `json:"supplierId"`
	Name               string    `json:"name"`
	Category           string    `json:"category"`
	Unit               string    `json:"unit"`
	PackQuantity       int64     `json:"packQuantity,omitempty"`
	OrderNote          string    `json:"orderNote,omitempty"`
	QuoteRestriction   string    `json:"quoteRestriction,omitempty"`
	QuoteOnRequestFrom int64     `json:"quoteOnRequestFrom,omitempty"`
	TermsURLs          []string  `json:"termsUrls,omitempty"`
	SourceURL          string    `json:"sourceUrl"`
	PriceListDate      string    `json:"priceListDate"`
	Prices             []Price   `json:"prices"`
	CheckedAt          time.Time `json:"checkedAt"`
}

type ImportData struct {
	Supplier Supplier
	Offers   []Offer
}

type Filter struct {
	Query, Category, Destination, SupplierID, Unit, Sort string
	Limit, Offset                                        int
}

func SupportsDestination(s string) bool {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "", "россия", "ru":
		return true
	default:
		_, found := geo.Lookup(s)
		return found
	}
}

// SearchText normalizes offer names, categories and queries independently of database locale.
func SearchText(s string) string {
	words := strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsNumber(r)
	})
	return strings.ReplaceAll(strings.Join(words, " "), "ё", "е")
}
