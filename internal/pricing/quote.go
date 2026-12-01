// Package pricing calculates lot prices and shipping estimates from catalog snapshots.
package pricing

import (
	"fmt"
	"math"

	"goulash-test/internal/catalog"
)

type EvaluatedOffer struct {
	catalog.Offer
	Quote       *Quote            `json:"quote"`
	QuoteReason string            `json:"quoteReason,omitempty"`
	Delivery    *DeliveryEstimate `json:"delivery,omitempty"`
}

type Quote struct {
	Quantity         int64  `json:"quantity"`
	Unit             string `json:"unit"`
	UnitPriceKopecks int64  `json:"unitPriceKopecks"`
	TotalKopecks     int64  `json:"totalKopecks"`
	Currency         string `json:"currency"`
}

// Lot describes the quantity and destination shared by the offers being evaluated.
type Lot struct {
	Quantity          int64
	Unit, Destination string
}

// Evaluate applies the same price and shipping rules to a live offer or a saved snapshot.
func Evaluate(offer catalog.Offer, supplier catalog.Supplier, lot Lot) EvaluatedOffer {
	price, reason := quoteFor(offer, lot.Quantity, lot.Unit)
	return EvaluatedOffer{
		Offer: offer, Quote: price, QuoteReason: reason,
		Delivery: estimateDelivery(supplier.Profile, offer, lot, price),
	}
}

var unitNames = map[string]string{"kg": "кг", "l": "л", "pcs": "шт.", "pack-50g": "уп. по 50 г"}

func SupportsUnit(unit string) bool {
	_, ok := unitNames[unit]
	return ok
}

func quoteFor(offer catalog.Offer, quantity int64, unit string) (*Quote, string) {
	if quantity <= 0 {
		return nil, ""
	}
	unitLabel, ok := unitNames[offer.Unit]
	if !ok {
		unitLabel = offer.Unit
	}
	if unit != offer.Unit {
		return nil, fmt.Sprintf("Укажите количество в единицах предложения (%s).", unitLabel)
	}
	if offer.PackQuantity > 0 && quantity%offer.PackQuantity != 0 {
		return nil, fmt.Sprintf("Кратность заказа — %d %s. Уточните возможность дробления партии.", offer.PackQuantity, unitLabel)
	}
	if offer.QuoteRestriction != "" && quantity >= offer.QuoteOnRequestFrom {
		return nil, offer.QuoteRestriction
	}
	var tier *catalog.Price
	for i := range offer.Prices {
		price := &offer.Prices[i]
		if price.MinQuantity <= float64(quantity) && (tier == nil || price.MinQuantity > tier.MinQuantity) {
			tier = price
		}
	}
	if tier == nil {
		return nil, "Уточните у поставщика цену для указанного объёма."
	}
	if tier.UnitPriceKopecks <= 0 || tier.UnitPriceKopecks > math.MaxInt64/quantity {
		return nil, "Уточните у поставщика стоимость этой партии."
	}
	return &Quote{Quantity: quantity, Unit: unit, UnitPriceKopecks: tier.UnitPriceKopecks, TotalKopecks: quantity * tier.UnitPriceKopecks, Currency: "RUB"}, ""
}
