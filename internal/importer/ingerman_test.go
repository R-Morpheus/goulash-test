package importer

import (
	"os"
	"strings"
	"testing"
	"time"

	"github.com/PuerkitoBio/goquery"
)

func ingermanFixture(t *testing.T, name, old, replacement string) *goquery.Document {
	t.Helper()
	data, err := os.ReadFile("testdata/ingerman-" + name + ".html")
	if err != nil {
		t.Fatal(err)
	}
	s := string(data)
	if old != "" {
		if !strings.Contains(s, old) {
			t.Fatalf("fixture %s does not contain %q", name, old)
		}
		s = strings.Replace(s, old, replacement, 1)
	}
	doc, err := goquery.NewDocumentFromReader(strings.NewReader(s))
	if err != nil {
		t.Fatal(err)
	}
	return doc
}

func TestIngermanSelectedPackageAndTerms(t *testing.T) {
	product := ingermanFixture(t, "cocoa", "", "")
	delivery := ingermanFixture(t, "delivery", "", "")
	b2b := ingermanFixture(t, "b2b", "", "")
	now := time.Now().UTC()
	data, err := parseIngerman(product, delivery, b2b, now)
	if err != nil {
		t.Fatal(err)
	}
	if len(data.Offers) != 1 || data.Supplier.ContactEmail != "order@ingershop.ru" || data.Supplier.DeliveryScope != "RU" {
		t.Fatalf("unexpected supplier or offer count: %+v", data)
	}
	o := data.Offers[0]
	if o.PackQuantity != 5 || o.Unit != "kg" || len(o.Prices) != 1 || o.Prices[0].UnitPriceKopecks != 98400 ||
		o.Prices[0].MinQuantity != 5 || o.QuoteOnRequestFrom != 100 || o.QuoteRestriction == "" ||
		o.SourceURL != ingermanCocoa || len(o.TermsURLs) != 2 || o.TermsURLs[0] != ingermanDelivery || o.TermsURLs[1] != ingermanB2B ||
		o.PriceListDate != "" || !o.CheckedAt.Equal(now) {
		t.Fatalf("wrong cocoa offer or scope: %+v", o)
	}
}

func TestIngermanRequiresBothBulkThresholds(t *testing.T) {
	product := ingermanFixture(t, "cocoa", "", "")
	delivery := ingermanFixture(t, "delivery", "Есть, пункты выдачи СДЭК", "Уточнить")
	b2b := ingermanFixture(t, "b2b", "12 тыс", "120 тыс")
	data, err := parseIngerman(product, delivery, b2b, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	// 121 kg costs less than 120,000 RUB. The API also enforces 5 kg packs.
	if data.Offers[0].QuoteOnRequestFrom != 122 || data.Supplier.DeliveryScope != "unknown" {
		t.Fatalf("wrong custom price threshold or geography: %+v", data)
	}
}

func TestIngermanRejectsAmbiguousChanges(t *testing.T) {
	for _, tc := range []struct{ file, old, replacement string }{
		{"cocoa", "4920 ₽", "4919 ₽"},
		{"cocoa", "active_tr", "previous_tr"},
		{"cocoa", "опт. цена", "розница"},
		{"cocoa", "201041/3", "999999"},
		{"cocoa", "order@ingershop.ru", "уточнить"},
		{"b2b", "100 кг", "индивидуально"},
		{"delivery", "заказы от 50 руб.", "по согласованию"},
		{"delivery", "заказы от 50", "заказы от 13000"},
		{"b2b", "Цена из прайса", "Только для розничных покупателей"},
		{"b2b", "12 тыс", "0 тыс"},
	} {
		t.Run(tc.file+"/"+tc.old, func(t *testing.T) {
			docs := map[string]*goquery.Document{}
			for _, name := range []string{"cocoa", "delivery", "b2b"} {
				old := ""
				if tc.file == name {
					old = tc.old
				}
				docs[name] = ingermanFixture(t, name, old, tc.replacement)
			}
			data, err := parseIngerman(docs["cocoa"], docs["delivery"], docs["b2b"], time.Now())
			if err == nil || len(data.Offers) != 0 {
				t.Fatalf("expected rejection, got data=%+v err=%v", data, err)
			}
		})
	}
}

func TestIngermanSmallParcelMinimumUsesPublishedPrice(t *testing.T) {
	product := ingermanFixture(t, "cocoa", "", "")
	delivery := ingermanFixture(t, "delivery", "заказы от 50 руб.", "заказы от 6 000 руб.")
	b2b := ingermanFixture(t, "b2b", "", "")
	data, err := parseIngerman(product, delivery, b2b, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	o := data.Offers[0]
	// Six kg at 984 ₽ still falls short of CDEK's 6000 ₽ minimum.
	if o.Prices[0].MinQuantity != 7 || o.PackQuantity != 5 || !strings.Contains(o.OrderNote, "6000 ₽") {
		t.Fatalf("wrong shipping threshold or package: %+v", o)
	}
}
