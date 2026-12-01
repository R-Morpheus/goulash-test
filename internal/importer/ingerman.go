package importer

import (
	"bytes"
	"context"
	"fmt"
	"net/mail"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/PuerkitoBio/goquery"

	"goulash-test/internal/catalog"
)

const (
	ingermanSite     = "https://ingershop.ru"
	ingermanCocoa    = ingermanSite + "/kazan/kakao-poroshok-naturalnyy-rossiya-5-kg/"
	ingermanDelivery = ingermanSite + "/kazan/oplata-i-dostavka/"
	ingermanB2B      = ingermanSite + "/kazan/sistema-skidok/"
)

var (
	// Prices for the other package sizes in the same table belong to different SKUs.
	ingermanShippingMinimums = regexp.MustCompile(`^Для самовывоза в Москве \(Долгопрудный\) и Санкт-Петербурге или отправки транспортными компаниями в регионы РФ, Казахстан, Беларусь [-–—] от ([0-9][0-9 ]*) руб\. Для отправки СДЭК [-–—] заказы от ([0-9][0-9 ]*) руб\.?$`)
	ingermanBulkMinimums     = regexp.MustCompile(`^ПРИ ЗАКАЗЕ от ([0-9][0-9 ]*) кг \([0-9]+ кг для сублиматов и чая\) и не менее ([0-9][0-9 ]*) тыс\.? руб\.?\s*\*?$`)
)

// FetchIngerman reads one pilot SKU and both pages that govern its B2B terms.
func FetchIngerman(ctx context.Context) (catalog.ImportData, error) {
	var docs [3]*goquery.Document
	for i, address := range []string{ingermanCocoa, ingermanDelivery, ingermanB2B} {
		if i > 0 {
			// The site's rules for general crawlers specify a five-second crawl delay.
			select {
			case <-ctx.Done():
				return catalog.ImportData{}, ctx.Err()
			case <-time.After(5 * time.Second):
			}
		}
		body, err := fetchHTML(ctx, address)
		if err != nil {
			return catalog.ImportData{}, fmt.Errorf("fetch %s: %w", address, err)
		}
		docs[i], err = goquery.NewDocumentFromReader(bytes.NewReader(body))
		if err != nil {
			return catalog.ImportData{}, fmt.Errorf("read %s: %w", address, err)
		}
	}
	return parseIngerman(docs[0], docs[1], docs[2], time.Now().UTC())
}

func parseIngerman(product, delivery, b2b *goquery.Document, checkedAt time.Time) (catalog.ImportData, error) {
	card := product.Find("article.product-page")
	name := normalize(card.Find("h1[itemprop=name]").Text())
	if card.Length() != 1 || !strings.Contains(strings.ToLower(name), "какао-порошок натуральный") || normalize(card.Find(".product-sku__sku").Text()) != "201041/3" {
		return catalog.ImportData{}, fmt.Errorf("expected Ingerman natural cocoa SKU 201041/3")
	}
	table := card.Find("#s-product-form table.prices_table")
	head := table.Find("th")
	row := table.Find("tr.active_tr")
	cells := row.ChildrenFiltered("td")
	if head.Length() != 3 || strings.Join(strings.Fields(head.Eq(1).Text()), "") != "опт.цена(упак.)" ||
		strings.Join(strings.Fields(head.Eq(2).Text()), "") != "опт.цена(1кг)" ||
		row.Length() != 1 || cells.Length() != 3 || normalize(cells.Eq(0).Text()) != "5 кг" {
		return catalog.ImportData{}, fmt.Errorf("unrecognized wholesale columns or selected cocoa package")
	}
	packPrice, err := parsePrice(cells.Eq(1).Text())
	if err != nil {
		return catalog.ImportData{}, err
	}
	perKg, err := parsePrice(cells.Eq(2).Text())
	if err != nil || packPrice%5 != 0 || packPrice/5 != perKg {
		return catalog.ImportData{}, fmt.Errorf("inconsistent prices per package and per kg")
	}

	contact := product.Find(".footer__item[itemtype$='/Organization']")
	supplierName := normalize(contact.Find("[itemprop=name]").Text())
	email, err := mail.ParseAddress(normalize(contact.Find("[itemprop=email]").Text()))
	if err != nil || supplierName == "" {
		return catalog.ImportData{}, fmt.Errorf("missing supplier or sales contact")
	}
	shipping := ingermanTableValue(delivery, "Минимальная сумма заказа")
	minimums := ingermanShippingMinimums.FindStringSubmatch(shipping)
	if minimums == nil {
		return catalog.ImportData{}, fmt.Errorf("unrecognized domestic shipping minimums")
	}
	carrierRub, err := positiveWholeNumber(minimums[1])
	if err != nil {
		return catalog.ImportData{}, err
	}
	cdekRub, err := positiveWholeNumber(minimums[2])
	if err != nil || cdekRub > carrierRub {
		return catalog.ImportData{}, fmt.Errorf("unrecognized CDEK order minimum")
	}
	scope := "unknown"
	if ingermanTableValue(delivery, "Возможность доставки в пункты выдачи по всей России") == "Есть, пункты выдачи СДЭК" {
		scope = "RU"
	}

	minKg, minThousands, err := ingermanCustomPrice(b2b)
	if err != nil {
		return catalog.ImportData{}, err
	}
	// A single-SKU order must meet both the weight and basket-value thresholds.
	minRub := minThousands * 1000
	customPriceFrom := max(minKg, 1+(minRub*100-1)/perKg)
	lowestQuantity := max(int64(5), 1+(cdekRub*100-1)/perKg)

	supplier := catalog.Supplier{ID: "ingerman", Name: supplierName, Website: ingermanSite,
		ContactEmail: email.Address, DeliveryScope: scope, SourceURL: ingermanCocoa, CheckedAt: checkedAt}
	offer := catalog.Offer{
		ID: "ingerman-cocoa-natural-5kg", SupplierID: supplier.ID, Name: name, Category: "bakery-ingredients",
		SourceURL: ingermanCocoa, TermsURLs: []string{ingermanDelivery, ingermanB2B}, CheckedAt: checkedAt,
		Unit: "kg", PackQuantity: 5, Prices: []catalog.Price{{MinQuantity: float64(lowestQuantity), UnitPriceKopecks: perKg}},
		OrderNote:          fmt.Sprintf("Цена для юридических лиц. Фасовка 5 кг. Минимум заказа для СДЭК — %d ₽, для отправки в регион другой транспортной компанией — %d ₽. Стоимость доставки уточняется отдельно.", cdekRub, carrierRub),
		QuoteOnRequestFrom: customPriceFrom,
		QuoteRestriction:   fmt.Sprintf("Для какао от %d кг при сумме заказа от %d ₽ поставщик рассчитывает индивидуальную цену. Запросите её у менеджера.", minKg, minRub),
	}
	return catalog.ImportData{Supplier: supplier, Offers: []catalog.Offer{offer}}, nil
}

func ingermanTableValue(doc *goquery.Document, label string) string {
	rows := doc.Find("table.status_table tr").FilterFunction(func(_ int, row *goquery.Selection) bool {
		return normalize(row.ChildrenFiltered("td").First().Text()) == label
	})
	if rows.Length() != 1 {
		return ""
	}
	return normalize(rows.ChildrenFiltered("td").Eq(1).Text())
}

func ingermanCustomPrice(doc *goquery.Document) (int64, int64, error) {
	headers := doc.Find("p > b")
	base := headers.FilterFunction(func(_ int, header *goquery.Selection) bool {
		return normalize(header.Text()) == "ПРИ ЛЮБОМ ЗАКАЗЕ *"
	})
	if base.Length() != 1 || !strings.Contains(base.Parent().Find(".infopage_skidka_span").Text(), "Цена из прайса") {
		return 0, 0, fmt.Errorf("unconfirmed B2B list-price applicability")
	}
	bulk := headers.FilterFunction(func(_ int, header *goquery.Selection) bool {
		return strings.HasPrefix(normalize(header.Text()), "ПРИ ЗАКАЗЕ от")
	})
	match := ingermanBulkMinimums.FindStringSubmatch(normalize(bulk.Text()))
	// The live page spells 'индивидуальная' as 'индивдуальная'.
	description := strings.ToLower(bulk.Parent().ChildrenFiltered("span").Text())
	if bulk.Length() != 1 || match == nil || (!strings.Contains(description, "индивидуальная цена") && !strings.Contains(description, "индивдуальная цена")) {
		return 0, 0, fmt.Errorf("unrecognized B2B custom pricing condition")
	}
	weight, err := positiveWholeNumber(match[1])
	if err != nil {
		return 0, 0, err
	}
	thousands, err := positiveWholeNumber(match[2])
	return weight, thousands, err
}

func positiveWholeNumber(s string) (int64, error) {
	n, err := strconv.ParseInt(strings.ReplaceAll(s, " ", ""), 10, 32)
	if err != nil || n <= 0 {
		return 0, fmt.Errorf("invalid supplier threshold %q", s)
	}
	return n, nil
}
