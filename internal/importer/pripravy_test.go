package importer

import (
	_ "embed"
	"fmt"
	"math"
	"reflect"
	"strings"
	"testing"
	"time"

	"goulash-test/internal/catalog"
)

//go:embed testdata/bakery.html
var bakeryHTML string

func TestParseProductUnitsAndTiers(t *testing.T) {
	checkedAt := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	data, err := parse(strings.NewReader(bakeryHTML), checkedAt)
	if err != nil {
		t.Fatal(err)
	}
	if data.Supplier.ContactEmail != "order@pripravy-optom.ru" || data.Supplier.DeliveryScope != "RU" {
		t.Fatalf("unexpected supplier: %+v", data.Supplier)
	}
	if len(data.Offers) != 3 {
		t.Fatalf("got %d offers", len(data.Offers))
	}
	cocoa, vanilla := data.Offers[0], data.Offers[1]
	if !strings.Contains(cocoa.OrderNote, "Малайзия") || !reflect.DeepEqual(cocoa.TermsURLs, []string{website + "/specii/kakao-poroshok/"}) {
		t.Fatalf("missing product provenance: %+v", cocoa)
	}
	if cocoa.ID != "pripravy-optom-kakao-poroshok" || cocoa.Unit != "kg" ||
		!reflect.DeepEqual(cocoa.Prices, []catalog.Price{{MinQuantity: 1, UnitPriceKopecks: 149600}, {MinQuantity: 5, UnitPriceKopecks: 145100}}) {
		t.Fatalf("unexpected cocoa: %+v", cocoa)
	}
	if vanilla.Unit != "pack-50g" || !reflect.DeepEqual(vanilla.Prices, []catalog.Price{{MinQuantity: 1, UnitPriceKopecks: 286600}}) {
		t.Fatalf("unexpected vanilla: %+v", vanilla)
	}
	if vanilla.SourceURL != sourceURL || vanilla.PriceListDate != "2026-10-21" || !vanilla.CheckedAt.Equal(checkedAt) {
		t.Fatalf("unexpected provenance: %+v", vanilla)
	}
}

func TestParseRejectsAmbiguousChanges(t *testing.T) {
	for _, change := range []struct{ old, new string }{
		{"от 5 кг, ₽/кг", "от 10 кг, ₽/кг"},
		{"2&nbsp;866 ₽", "По запросу"},
		{"упак. 50 г", "за коробку"},
		{"vanil-burbon", "kakao-poroshok"},
		{"21.10.2026", "31.02.2026"},
	} {
		modified := strings.Replace(bakeryHTML, change.old, change.new, 1)
		data, err := parse(strings.NewReader(modified), time.Now())
		if err == nil || len(data.Offers) != 0 {
			t.Errorf("expected full snapshot rejection after replacing %q", change.old)
		}
	}
}

func TestUnknownDelivery(t *testing.T) {
	page := strings.Replace(bakeryHTML, "Доставка по всей России.", "Доставка по всей России недоступна.", 1)
	data, err := parse(strings.NewReader(page), time.Now())
	if err != nil || data.Supplier.DeliveryScope != "" {
		t.Fatalf("unconfirmed delivery should be unknown, got %+v and %v", data.Supplier, err)
	}
}

func TestParseRublePrices(t *testing.T) {
	for _, tc := range []struct {
		text string
		want int64
	}{
		{"1\u202f234,5 ₽", 123450}, {"0.01₽", 1}, {"1,00 ₽", 100},
		{"92233720368547758,07 ₽", math.MaxInt64},
		{"92233720368547758,08 ₽", 0}, {"0 ₽", 0}, {"1,001 ₽", 0},
		{"1.2.3 ₽", 0}, {"-1 ₽", 0}, {"100 $", 0}, {"по запросу", 0},
	} {
		got, err := parsePrice(tc.text)
		if got != tc.want || (err != nil) != (tc.want == 0) {
			t.Errorf("parsePrice(%q) = %d, %v; want %d", tc.text, got, err, tc.want)
		}
	}
}

func FuzzRublePriceRoundTrip(f *testing.F) {
	for _, amount := range []int64{1, 10, 99, 100, 145100, math.MaxInt64} {
		f.Add(amount)
	}
	f.Fuzz(func(t *testing.T, amount int64) {
		if amount <= 0 {
			t.Skip()
		}
		price := fmt.Sprintf("%d,%02d ₽", amount/100, amount%100)
		got, err := parsePrice(price)
		if err != nil || got != amount {
			t.Fatalf("%q: got %d, %v; want %d kopecks", price, got, err, amount)
		}
	})
}
