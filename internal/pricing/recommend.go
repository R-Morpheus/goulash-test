package pricing

import (
	"cmp"
	"fmt"
	"math"
	"slices"
	"strings"
	"unicode/utf8"

	"goulash-test/internal/catalog"
	"goulash-test/internal/geo"
)

// Recommendation explains why one offer represents a supplier in this search.
type Recommendation struct {
	Offer    EvaluatedOffer   `json:"offer"`
	Supplier catalog.Supplier `json:"supplier"`
	Reasons  []string         `json:"reasons"`
	Caveats  []string         `json:"caveats"`
}

type rankedOffer struct {
	supplier      catalog.Supplier
	offer         EvaluatedOffer
	priceBasis    int
	cost          int64
	maxDays       int
	reviewAverage float64
}

const (
	deliveredPrice = iota
	goodsPrice
	unquoted
)

// Recommend takes all matches of the search, before pagination. Only feasible
// lots compete. Published suppliers and simulated tariffs form separate cohorts.
func Recommend(rows []catalog.SupplierOffer, filter catalog.Filter, lot Lot) []Recommendation {
	query := catalog.SearchText(filter.Query)
	if query == "" && catalog.SearchText(filter.Category) == "" {
		return []Recommendation{}
	}

	candidates := make([]rankedOffer, 0, len(rows))
	match := insideWord
	for _, row := range rows {
		match = max(match, offerMatch(row.Offer, query))
		if fitsLot(row, lot) {
			candidates = append(candidates, rankOffer(row, lot))
		}
	}
	// A substring inside another word is too weak to suggest a first contact.
	// Keep an ineligible exact match from turning into an unrelated suggestion.
	if match == insideWord || utf8.RuneCountInString(query) == 1 {
		return []Recommendation{}
	}
	candidates = slices.DeleteFunc(candidates, func(c rankedOffer) bool {
		return offerMatch(c.offer.Offer, query) != match
	})
	if slices.ContainsFunc(candidates, func(c rankedOffer) bool { return !isDemo(c.supplier) }) {
		candidates = slices.DeleteFunc(candidates, func(c rankedOffer) bool { return isDemo(c.supplier) })
	}

	// A single word can describe different goods even within one category.
	// Only compare a shared name prefix or a full multiword term in one category.
	compareCost := match == wholeWords && sameProductFamily(candidates, query)
	names := make(map[string]map[string]struct{})
	best := make(map[string]rankedOffer)
	for _, c := range candidates {
		id := c.supplier.ID
		if names[id] == nil {
			names[id] = make(map[string]struct{})
		}
		names[id][catalog.SearchText(c.offer.Name)] = struct{}{}
		if prior, ok := best[id]; !ok || compareRank(c, prior, compareCost) < 0 {
			best[id] = c
		}
	}
	shortlist := make([]rankedOffer, 0, len(best))
	for _, c := range best {
		shortlist = append(shortlist, c)
	}
	slices.SortFunc(shortlist, func(a, b rankedOffer) int {
		if !compareCost {
			if diff := cmp.Compare(len(names[b.supplier.ID]), len(names[a.supplier.ID])); diff != 0 {
				return diff
			}
		}
		return compareRank(a, b, compareCost)
	})
	limit := min(len(shortlist), 3)
	result := make([]Recommendation, 0, limit)
	for i, c := range shortlist[:limit] {
		// A comparative claim needs two comparable suppliers, not just two SKUs.
		cheapest := compareCost && i == 0 && len(shortlist) > 1 && c.priceBasis != unquoted && c.priceBasis == shortlist[1].priceBasis
		reasons, caveats := explain(c, lot, match, compareCost, len(names[c.supplier.ID]), cheapest)
		result = append(result, Recommendation{Offer: c.offer, Supplier: c.supplier, Reasons: reasons, Caveats: caveats})
	}
	return result
}

type matchStrength int

const (
	insideWord matchStrength = iota
	byCategory
	wordPrefix
	wholeWords
)

func offerMatch(offer catalog.Offer, query string) matchStrength {
	if query == "" {
		return byCategory
	}
	name := " " + catalog.SearchText(offer.Name) + " "
	switch {
	case strings.Contains(name, " "+query+" "):
		return wholeWords
	case strings.Contains(name, " "+query):
		return wordPrefix
	case strings.Contains(name, query) && !strings.Contains(catalog.SearchText(offer.Category), query):
		return insideWord
	default:
		return byCategory
	}
}

func sameProductFamily(candidates []rankedOffer, query string) bool {
	if len(candidates) == 0 {
		return false
	}
	prefix := func(name string) string {
		words := strings.Fields(catalog.SearchText(name))
		return strings.Join(words[:min(len(words), 2)], " ")
	}
	singleCategory, samePrefix := true, true
	first := candidates[0].offer
	firstPrefix := prefix(first.Name)
	for _, c := range candidates[1:] {
		singleCategory = singleCategory && c.offer.Category == first.Category
		samePrefix = samePrefix && prefix(c.offer.Name) == firstPrefix
	}
	return samePrefix || (singleCategory && strings.Contains(query, " "))
}

func fitsLot(row catalog.SupplierOffer, lot Lot) bool {
	if lot.Destination != "" && row.Supplier.DeliveryScope != "RU" {
		return false
	}
	if lot.Quantity == 0 {
		return true
	}
	o := row.Offer
	if o.Unit != lot.Unit || (o.PackQuantity > 0 && lot.Quantity%o.PackQuantity != 0) {
		return false
	}
	// Missing prices can be requested. A published minimum is an actual constraint.
	return len(o.Prices) == 0 || slices.ContainsFunc(o.Prices, func(p catalog.Price) bool {
		return p.MinQuantity <= float64(lot.Quantity)
	})
}

func rankOffer(row catalog.SupplierOffer, lot Lot) rankedOffer {
	o := Evaluate(row.Offer, row.Supplier, lot)
	c := rankedOffer{supplier: row.Supplier, offer: o, priceBasis: unquoted, maxDays: math.MaxInt}
	if o.Quote != nil {
		c.priceBasis, c.cost = goodsPrice, o.Quote.TotalKopecks
	}
	if o.Delivery != nil {
		c.maxDays = o.Delivery.MaxDays
		if o.Delivery.TotalWithDeliveryKopecks != nil {
			c.priceBasis, c.cost = deliveredPrice, *o.Delivery.TotalWithDeliveryKopecks
		}
	}
	if profile := row.Supplier.Profile; profile != nil && len(profile.Reviews) >= 3 {
		var sum int
		for _, review := range profile.Reviews {
			sum += review.Rating
		}
		c.reviewAverage = float64(sum) / float64(len(profile.Reviews))
	}
	return c
}

func isDemo(s catalog.Supplier) bool { return s.Profile != nil && s.Profile.Demo }

func compareRank(a, b rankedOffer, compareCost bool) int {
	if diff := cmp.Compare(a.priceBasis, b.priceBasis); diff != 0 {
		return diff
	}
	if compareCost {
		if diff := cmp.Compare(a.cost, b.cost); diff != 0 {
			return diff
		}
	}
	if diff := cmp.Compare(a.maxDays, b.maxDays); diff != 0 {
		return diff
	}
	goodA, goodB := a.reviewAverage >= 4.5, b.reviewAverage >= 4.5
	if goodA != goodB {
		if goodA {
			return -1
		}
		return 1
	}
	return cmp.Or(cmp.Compare(a.supplier.Name, b.supplier.Name),
		cmp.Compare(a.supplier.ID, b.supplier.ID), cmp.Compare(a.offer.Name, b.offer.Name),
		cmp.Compare(a.offer.ID, b.offer.ID))
}

func explain(c rankedOffer, lot Lot, match matchStrength, compareCost bool, coverage int, cheapest bool) ([]string, []string) {
	reasons, caveats := []string{}, []string{}
	if !compareCost {
		reasons = append(reasons, fmt.Sprintf("Позиций по вашему запросу в ассортименте — %d.", coverage))
	}
	if match == wordPrefix {
		caveats = append(caveats, "Название совпало частично. Уточните товар для сравнения цен.")
	} else if match == wholeWords && !compareCost {
		caveats = append(caveats, "Найдены разные виды товаров. Уточните название для сравнения цен.")
	}
	switch c.priceBasis {
	case deliveredPrice:
		if cheapest {
			reasons = append(reasons, "Самая низкая расчётная сумма среди вариантов с известным тарифом доставки.")
		} else {
			reasons = append(reasons, "Есть расчёт партии с доставкой в выбранный город.")
		}
	case goodsPrice:
		if cheapest {
			reasons = append(reasons, "Минимальная известная стоимость товара для этой партии.")
		} else {
			reasons = append(reasons, "Стоимость товара рассчитана на указанный объём.")
		}
	default:
		if compareCost {
			reasons = append(reasons, "В ассортименте есть товар по вашему запросу.")
		}
		if lot.Quantity == 0 {
			caveats = append(caveats, "Укажите объём, чтобы рассчитать стоимость партии.")
		} else {
			caveats = append(caveats, c.offer.QuoteReason)
		}
	}
	if estimate := c.offer.Delivery; estimate != nil {
		reasons = append(reasons, fmt.Sprintf("Ориентировочный срок доставки — %d–%d дн.", estimate.MinDays, estimate.MaxDays))
	} else if _, city := geo.Lookup(lot.Destination); city {
		caveats = append(caveats, "Уточните стоимость и условия доставки у поставщика.")
	} else if lot.Quantity > 0 {
		caveats = append(caveats, "Выберите город, чтобы проверить условия доставки.")
	}
	if c.reviewAverage >= 4.5 {
		rating := strings.ReplaceAll(fmt.Sprintf("%.1f", c.reviewAverage), ".", ",")
		reasons = append(reasons, fmt.Sprintf("Оценка %s из 5, отзывов — %d.", rating, len(c.supplier.Profile.Reviews)))
	}
	return reasons, caveats
}
