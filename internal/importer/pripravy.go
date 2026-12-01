// Package importer reads the public bakery price list published by Приправы-Оптом.ру.
package importer

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/mail"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/PuerkitoBio/goquery"

	"goulash-test/internal/catalog"
)

const (
	website    = "https://pripravy-optom.ru"
	sourceURL  = website + "/specii-dlya-pekaren/"
	supplierID = "pripravy-optom"
	maxBytes   = 2 << 20
)

var (
	productPath = regexp.MustCompile(`^/specii/([a-z0-9]+(?:-[a-z0-9]+)*)/$`)
	priceDate   = regexp.MustCompile(`прайс от ([0-9]{2}\.[0-9]{2}\.[0-9]{4})`)
	rubleAmount = regexp.MustCompile(`^([0-9]+)(?:[,.]([0-9]{1,2}))?₽$`)
	russiaWide  = regexp.MustCompile(`(?i)(?:^|[.,!]\s*)доставка по всей россии(?:[.!]|$)`)
)

// Fetch retrieves a complete price list. Any malformed row rejects the snapshot.
func Fetch(ctx context.Context) (catalog.ImportData, error) {
	client := &http.Client{
		Timeout: 20 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if req.URL.Scheme != "https" || req.URL.Host != "pripravy-optom.ru" || len(via) > 3 {
				return fmt.Errorf("unexpected price list redirect")
			}
			return nil
		},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, sourceURL, nil)
	if err != nil {
		return catalog.ImportData{}, err
	}
	req.Header.Set("User-Agent", "GoulashTest/1.0 (supplier catalog importer)")
	req.Header.Set("Accept", "text/html")
	resp, err := client.Do(req)
	if err != nil {
		return catalog.ImportData{}, fmt.Errorf("fetch price list: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return catalog.ImportData{}, fmt.Errorf("price list returned HTTP %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
	if err != nil {
		return catalog.ImportData{}, fmt.Errorf("read price list: %w", err)
	}
	if len(body) > maxBytes {
		return catalog.ImportData{}, fmt.Errorf("price list exceeds %d bytes", maxBytes)
	}
	return parse(bytes.NewReader(body), time.Now().UTC())
}

func parse(r io.Reader, checkedAt time.Time) (catalog.ImportData, error) {
	doc, err := goquery.NewDocumentFromReader(r)
	if err != nil {
		return catalog.ImportData{}, err
	}
	table := doc.Find("table[data-ptable]")
	if table.Length() != 1 {
		return catalog.ImportData{}, fmt.Errorf("expected one bakery price table")
	}
	tiers := table.Find("thead th")
	if normalize(tiers.Eq(2).Text()) != "1–5 кг, ₽/кг" || normalize(tiers.Eq(3).Text()) != "от 5 кг, ₽/кг" {
		return catalog.ImportData{}, fmt.Errorf("unrecognized price tiers or currency")
	}
	dateMatch := priceDate.FindStringSubmatch(normalize(doc.Find(".ptable-note").Text()))
	if dateMatch == nil {
		return catalog.ImportData{}, fmt.Errorf("missing price list publication date")
	}
	date, err := time.Parse("02.01.2006", dateMatch[1])
	if err != nil {
		return catalog.ImportData{}, fmt.Errorf("invalid price list publication date: %w", err)
	}

	footer := doc.Find("footer")
	name := normalize(footer.Find("a.logo").First().Text())
	link, _ := footer.Find(`a[href^="mailto:"]`).First().Attr("href")
	email, err := mail.ParseAddress(strings.TrimSpace(strings.TrimPrefix(link, "mailto:")))
	if name == "" || err != nil {
		return catalog.ImportData{}, fmt.Errorf("supplier name or contact missing from footer")
	}
	supplier := catalog.Supplier{
		ID: supplierID, Name: name, Website: website,
		ContactEmail: email.Address, SourceURL: sourceURL, CheckedAt: checkedAt,
	}
	if russiaWide.MatchString(normalize(footer.Find("p").First().Text())) {
		supplier.DeliveryScope = "RU"
	}

	rows := table.Find("tbody tr")
	if rows.Length() == 0 {
		return catalog.ImportData{}, fmt.Errorf("empty price list")
	}
	offers := make([]catalog.Offer, 0, rows.Length())
	ids := make(map[string]bool)
	for i := 0; i < rows.Length(); i++ {
		offer, err := parseOffer(rows.Eq(i), date.Format(time.DateOnly), checkedAt)
		if err != nil {
			return catalog.ImportData{}, fmt.Errorf("price table row %d: %w", i+1, err)
		}
		if ids[offer.ID] {
			return catalog.ImportData{}, fmt.Errorf("duplicate product %s", offer.ID)
		}
		ids[offer.ID] = true
		offers = append(offers, offer)
	}
	return catalog.ImportData{Supplier: supplier, Offers: offers}, nil
}

func parseOffer(row *goquery.Selection, date string, checkedAt time.Time) (catalog.Offer, error) {
	link := row.Find(".c-name a").First()
	name := normalize(link.Text())
	slug := productPath.FindStringSubmatch(link.AttrOr("href", ""))
	if name == "" || slug == nil {
		return catalog.Offer{}, fmt.Errorf("missing product name or stable product link")
	}
	cells := row.ChildrenFiltered("td")
	base := cells.Eq(2)
	bulk := cells.Eq(3)
	unit := "kg"
	pack := normalize(base.Find("small").Text())
	packFlag := row.Find("button[data-pack]").AttrOr("data-pack", "")
	if packFlag == "1" && pack == "упак. 50 г" {
		unit = "pack-50g"
	} else if packFlag != "0" || pack != "" {
		return catalog.Offer{}, fmt.Errorf("unrecognized packaging for %s", name)
	}
	kopecks, err := parsePrice(base.Find(".nw").Text())
	if err != nil {
		return catalog.Offer{}, err
	}
	prices := []catalog.Price{{MinQuantity: 1, UnitPriceKopecks: kopecks}}
	if normalize(bulk.Text()) != "—" {
		if unit != "kg" {
			return catalog.Offer{}, fmt.Errorf("unexpected per-kilogram tier for packaged product")
		}
		kopecks, err = parsePrice(bulk.Text())
		if err != nil {
			return catalog.Offer{}, err
		}
		prices = append(prices, catalog.Price{MinQuantity: 5, UnitPriceKopecks: kopecks})
	}
	return catalog.Offer{
		ID: supplierID + "-" + slug[1], SupplierID: supplierID, Name: name, Category: "bakery-ingredients",
		Unit: unit, Prices: prices, SourceURL: sourceURL, CheckedAt: checkedAt, PriceListDate: date,
	}, nil
}

func normalize(s string) string { return strings.Join(strings.Fields(s), " ") }

func parsePrice(value string) (int64, error) {
	m := rubleAmount.FindStringSubmatch(strings.Join(strings.Fields(value), ""))
	if m == nil {
		return 0, fmt.Errorf("unrecognized ruble price %q", value)
	}
	fraction := m[2] + "00"
	kopecks, err := strconv.ParseInt(m[1]+fraction[:2], 10, 64)
	if err != nil || kopecks <= 0 {
		return 0, fmt.Errorf("invalid ruble price %q", value)
	}
	return kopecks, nil
}
