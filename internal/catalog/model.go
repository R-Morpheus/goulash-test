package catalog

import (
	"strings"
	"time"
	"unicode"
)

type Review struct {
	Author string `json:"author"`
	Rating int    `json:"rating"`
	Text   string `json:"text"`
}

type SupplierProfile struct {
	Demo             bool     `json:"demo"`
	WarehouseCity    string   `json:"warehouseCity"`
	WarehouseAddress string   `json:"warehouseAddress"`
	DispatchDays     int      `json:"dispatchDays"`
	Reviews          []Review `json:"reviews"`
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
	Query, Category, Destination, SupplierID, Unit string
	Limit                                          int
}

func SupportsDestination(s string) bool {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "", "казань", "kazan", "москва", "moscow", "санкт-петербург", "saint-petersburg", "россия", "ru":
		return true
	default:
		return false
	}
}

// Keep Cyrillic search independent of the database server's locale.
func searchText(s string) string {
	words := strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsNumber(r)
	})
	return strings.ReplaceAll(strings.Join(words, " "), "ё", "е")
}
