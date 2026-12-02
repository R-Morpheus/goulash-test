package pricing

import (
	"slices"
	"strings"
	"testing"

	"goulash-test/internal/catalog"
)

func recRow(id, name, unit string, kopecks int64) catalog.SupplierOffer {
	return catalog.SupplierOffer{
		Supplier: catalog.Supplier{ID: id, Name: id, DeliveryScope: "RU"},
		Offer: catalog.Offer{ID: id + "-product", SupplierID: id, Name: name, Unit: unit,
			Prices: []catalog.Price{{MinQuantity: 1, UnitPriceKopecks: kopecks}}},
	}
}

func recIDs(recs []Recommendation) []string {
	ids := make([]string, len(recs))
	for i, r := range recs {
		ids[i] = r.Supplier.ID
	}
	return ids
}

func TestRecommendPublishedCocoaAtApplicableVolume(t *testing.T) {
	ingerman := recRow("ingerman", "Какао-порошок натуральный, 5 кг", "kg", 98400)
	ingerman.Offer.PackQuantity = 5
	ingerman.Offer.QuoteRestriction = "Запросите индивидуальную цену партии."
	ingerman.Offer.QuoteOnRequestFrom = 100
	pripravy := recRow("pripravy", "Какао-порошок", "kg", 145100)
	demo := recRow("demo", "Какао порошок", "kg", 1)
	demo.Supplier.Profile = &catalog.SupplierProfile{Demo: true, WarehouseCity: "kazan"}
	rows := []catalog.SupplierOffer{demo, pripravy, ingerman}
	query := catalog.Filter{Query: " КАКАО-порошок "}
	lot := Lot{Destination: "kazan", Quantity: 10, Unit: "kg"}

	recs := Recommend(rows, query, lot)
	if got := recIDs(recs); !slices.Equal(got, []string{"ingerman", "pripravy"}) {
		t.Fatalf("10 kg: %v", got)
	}
	first := recs[0]
	if first.Offer.Quote.TotalKopecks != 984000 || first.Offer.Delivery != nil ||
		!strings.Contains(strings.Join(first.Reasons, " "), "Минимальная") ||
		!strings.Contains(strings.Join(first.Caveats, " "), "доставки") {
		t.Fatalf("published goods quote and missing shipping not explained: %+v", first)
	}

	lot.Quantity = 7
	if got := recIDs(Recommend(rows, query, lot)); !slices.Equal(got, []string{"pripravy"}) {
		t.Errorf("incompatible pack or demo recommended: %v", got)
	}

	lot.Quantity = 100
	recs = Recommend(rows, query, lot)
	if got := recIDs(recs); !slices.Equal(got, []string{"pripravy", "ingerman"}) ||
		recs[1].Offer.Quote != nil || !slices.Contains(recs[1].Caveats, ingerman.Offer.QuoteRestriction) {
		t.Errorf("individual quote should be available for contact, without inventing a price: %+v", recs)
	}
}

func TestRecommendShippingChangesWithCityAndUnknownTariff(t *testing.T) {
	rows := []catalog.SupplierOffer{
		recRow("kazan", "Вода питьевая", "l", 3200),
		recRow("moscow", "Вода питьевая", "l", 3000),
		recRow("unknown", "Вода питьевая", "l", 10),
	}
	for i := range rows {
		rows[i].Supplier.Profile = &catalog.SupplierProfile{Demo: true, WarehouseCity: rows[i].Supplier.ID}
	}
	query := catalog.Filter{Query: "вода"}
	for _, city := range []string{"kazan", "moscow"} {
		result := Recommend(rows, query, Lot{Destination: city, Quantity: 20, Unit: "l"})
		ids := recIDs(result)
		if len(ids) != 3 || ids[0] != city || ids[2] != "unknown" {
			t.Fatalf("%s: wrong contact order %v", city, ids)
		}
		if result[0].Offer.Delivery == nil || !strings.Contains(strings.Join(result[0].Reasons, " "), "с известным тарифом") ||
			result[2].Offer.Delivery != nil || !strings.Contains(strings.Join(result[2].Caveats, " "), "доставки") {
			t.Fatalf("%s: missing explanation of cost basis: %+v", city, result)
		}
	}
}

func TestRecommendAssortmentAndComparableNames(t *testing.T) {
	cheese := recRow("dairy", "Сыр", "kg", 50000)
	butter := recRow("dairy", "Масло", "kg", 100000)
	butter.Offer.ID = "dairy-butter"
	milk := recRow("milk", "Сухое молоко", "kg", 1)
	rows := []catalog.SupplierOffer{milk, cheese, butter, cheese}
	lot := Lot{Quantity: 10, Unit: "kg"}
	result := Recommend(rows, catalog.Filter{Query: "молочные продукты"}, lot)
	if !slices.Equal(recIDs(result), []string{"dairy", "milk"}) ||
		!slices.Contains(result[0].Reasons, "Позиций по вашему запросу в ассортименте — 2.") ||
		strings.Contains(strings.Join(result[0].Reasons, ""), "Минимальная") {
		t.Fatalf("category should rank unique product coverage, not price across products: %+v", result)
	}
	if named := Recommend(rows, catalog.Filter{Query: "молоко"}, lot); !slices.Equal(recIDs(named), []string{"milk"}) {
		t.Fatalf("direct product and category-only matches should not compete: %+v", named)
	}
	if empty := Recommend(rows, catalog.Filter{}, lot); empty == nil || len(empty) != 0 {
		t.Fatalf("no assortment specified: %+v", empty)
	}
}

func TestRecommendRequiresFeasibleLotAndDestination(t *testing.T) {
	wrongUnit := recRow("unit", "Шоколад", "pcs", 123)
	smallLot := recRow("minimum", "Шоколад", "kg", 123)
	smallLot.Offer.Prices[0].MinQuantity = 25
	noCoverage := recRow("scope", "Шоколад", "kg", 123)
	noCoverage.Supplier.DeliveryScope = "unknown"
	request := recRow("request", "Шоколад", "kg", 123)
	request.Offer.Prices = nil
	query := catalog.Filter{Query: "шоколад"}
	rows := []catalog.SupplierOffer{noCoverage, smallLot, request, wrongUnit}
	result := Recommend(rows, query, Lot{Quantity: 20, Unit: "kg", Destination: "moscow"})
	if ids := recIDs(result); !slices.Equal(ids, []string{"request"}) || result[0].Offer.Quote != nil ||
		result[0].Caveats[0] != result[0].Offer.QuoteReason || result[0].Offer.QuoteReason == "" {
		t.Fatalf("unknown price is a follow-up, declared restrictions are hard constraints: %+v", result)
	}
	result = Recommend(rows[:1], query, Lot{})
	if len(result) != 1 || result[0].Offer.Quote != nil ||
		!strings.Contains(strings.Join(result[0].Caveats, ""), "объём") {
		t.Fatalf("missing quantity: %+v", result)
	}
}

func TestRecommendStableDistinctSuppliersAndTieBreaks(t *testing.T) {
	rows := []catalog.SupplierOffer{}
	for _, id := range []string{"z", "b", "c", "a", "d"} {
		r := recRow(id, "Вода", "l", 100)
		r.Supplier.Profile = &catalog.SupplierProfile{Demo: true, WarehouseCity: "moscow"}
		switch id {
		case "z":
			r.Supplier.Profile.Reviews = []catalog.Review{{Rating: 5}, {Rating: 4}, {Rating: 5}}
		case "a":
			r.Supplier.Profile.DispatchDays = 1
		case "c":
			r.Supplier.Profile.Reviews = []catalog.Review{{Rating: 5}}
		}
		rows = append(rows, r)
	}
	duplicate := rows[0]
	duplicate.Offer.ID += "2"
	rows = append(rows, duplicate)
	for range 2 {
		result := Recommend(rows, catalog.Filter{Query: "вода"}, Lot{Destination: "moscow", Quantity: 10, Unit: "l"})
		if ids := recIDs(result); !slices.Equal(ids, []string{"z", "b", "c"}) || result[0].Offer.ID != "z-product" {
			t.Fatalf("ties must be stable and contain up to three suppliers: %+v", result)
		}
		if !slices.Contains(result[0].Reasons, "При равных условиях учитываем высокую оценку покупателей.") {
			t.Fatalf("positive tie-break should cite actual reviews: %v", result[0].Reasons)
		}
		slices.Reverse(rows)
	}
}

func TestRecommendPrefersProductWordsToAccidentalSubstrings(t *testing.T) {
	salt := recRow("salt", "Соль пищевая", "kg", 6000)
	beans := recRow("beans", "Фасоль", "kg", 100)
	lot := Lot{Quantity: 10, Unit: "kg"}
	result := Recommend([]catalog.SupplierOffer{beans, salt}, catalog.Filter{Query: "соль"}, lot)
	if !slices.Equal(recIDs(result), []string{"salt"}) {
		t.Fatalf("the matching word should outrank its occurrence inside beans: %+v", result)
	}
	for _, q := range []string{"соль", "ф"} {
		if got := Recommend([]catalog.SupplierOffer{beans}, catalog.Filter{Query: q}, lot); len(got) != 0 {
			t.Errorf("a partial interior match or lone character is insufficient: %q %+v", q, got)
		}
	}
	if got := Recommend([]catalog.SupplierOffer{salt}, catalog.Filter{Query: "сол"}, lot); len(got) != 1 ||
		!strings.Contains(strings.Join(got[0].Caveats, " "), "частично") {
		t.Errorf("partial word should ask to clarify the product: %+v", got)
	}

	salt.Offer.PackQuantity = 15
	if got := Recommend([]catalog.SupplierOffer{beans, salt}, catalog.Filter{Query: "соль"}, lot); len(got) != 0 {
		t.Errorf("infeasible salt must not suggest a supplier of beans: %+v", got)
	}
}

func TestRecommendCategoryMatchSurvivesUnrelatedSubstring(t *testing.T) {
	seaSalt := recRow("sea-salt", "Морская крупного помола", "kg", 6000)
	seaSalt.Offer.Category = "Соль"
	beans := recRow("beans", "Фасоль", "kg", 100)
	beans.Offer.Category = "Бобовые"
	result := Recommend([]catalog.SupplierOffer{beans, seaSalt}, catalog.Filter{Query: "соль"}, Lot{Quantity: 10, Unit: "kg"})
	if got := recIDs(result); !slices.Equal(got, []string{"sea-salt"}) {
		t.Fatalf("category should outrank an incidental substring: %v", got)
	}
}

func TestRecommendAvoidsPriceClaimsAcrossDifferentProductGroups(t *testing.T) {
	for _, example := range []struct {
		query, first, second, firstCategory, secondCategory string
	}{
		{"масло", "Масло сливочное", "Масло подсолнечное", "dairy", "groceries"},
		{"масло", "Масло сливочное", "Масло подсолнечное", "food", "food"},
		{"мука", "Мука рисовая", "Мука пшеничная", "groceries", "groceries"},
	} {
		a := recRow("a", example.first, "kg", 80000)
		b := recRow("b", example.second, "kg", 9000)
		a.Offer.Category, b.Offer.Category = example.firstCategory, example.secondCategory
		result := Recommend([]catalog.SupplierOffer{b, a}, catalog.Filter{Query: example.query}, Lot{Quantity: 10, Unit: "kg"})
		if !slices.Equal(recIDs(result), []string{"a", "b"}) ||
			!strings.Contains(strings.Join(result[0].Caveats, " "), "разные виды") ||
			strings.Contains(strings.Join(result[0].Reasons, " "), "Минимальная") {
			t.Fatalf("different kinds of %q must not compete on price: %+v", example.query, result)
		}
	}
}

func TestRecommendKeepsNarrowMultiwordMatchComparable(t *testing.T) {
	a := recRow("a", "Мука пшеничная из мягких сортов", "kg", 9000)
	b := recRow("b", "Органическая мука пшеничная", "kg", 5000)
	a.Offer.Category, b.Offer.Category = "grain", "grain"
	result := Recommend([]catalog.SupplierOffer{a, b}, catalog.Filter{Query: "мука пшеничная"}, Lot{Quantity: 10, Unit: "kg"})
	if !slices.Equal(recIDs(result), []string{"b", "a"}) ||
		!strings.Contains(strings.Join(result[0].Reasons, " "), "Минимальная") {
		t.Fatalf("explicit product name in one category must still use price: %+v", result)
	}
}
