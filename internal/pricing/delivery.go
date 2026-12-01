package pricing

import (
	"math"

	"goulash-test/internal/catalog"
	"goulash-test/internal/geo"
)

type DeliveryEstimate struct {
	FromCity                 string `json:"fromCity"`
	ToCity                   string `json:"toCity"`
	CostKopecks              int64  `json:"costKopecks"`
	MinDays                  int    `json:"minDays"`
	MaxDays                  int    `json:"maxDays"`
	TotalWithDeliveryKopecks *int64 `json:"totalWithDeliveryKopecks,omitempty"`
	Estimated                bool   `json:"estimated"`
	Basis                    string `json:"basis,omitempty"`
	DistanceKM               *int   `json:"distanceKm,omitempty"`
}

// These are illustrative tariffs for the seeded warehouses. Dispatch time is
// added to the transit window.
type transitTariff struct {
	baseKopecks      int64
	minDays, maxDays int
}

var demoRoutes = map[[2]string]transitTariff{
	{"moscow", "saint-petersburg"}: {75000, 2, 3},
	{"kazan", "moscow"}:            {85000, 2, 4},
	{"kazan", "saint-petersburg"}:  {110000, 3, 5},
}

var demoUnitRates = map[string]int64{"kg": 800, "l": 800, "pcs": 200, "pack-50g": 40}

func demoTariff(from, to geo.City) (transitTariff, *int) {
	if from.ID == to.ID {
		return transitTariff{30000, 1, 2}, nil
	}
	key := [2]string{min(from.ID, to.ID), max(from.ID, to.ID)}
	if tariff, found := demoRoutes[key]; found {
		return tariff, nil
	}
	km := geo.DistanceKM(from, to)
	minDays := 1 + (km+699)/700
	return transitTariff{30000 + 125*int64(km), minDays, minDays + 2}, &km
}

func estimateDelivery(profile *catalog.SupplierProfile, offer catalog.Offer, lot Lot, price *Quote) *DeliveryEstimate {
	if profile == nil || !profile.Demo || profile.DispatchDays < 0 {
		return nil
	}
	from, fromOK := geo.Lookup(profile.WarehouseCity)
	to, toOK := geo.Lookup(lot.Destination)
	rate, ok := demoUnitRates[lot.Unit]
	if !ok || !fromOK || !toOK || lot.Quantity < 1 || lot.Quantity > 1_000_000 || offer.Unit != lot.Unit {
		return nil
	}
	if offer.PackQuantity > 0 && lot.Quantity%offer.PackQuantity != 0 {
		return nil
	}

	tariff, km := demoTariff(from, to)
	if profile.DispatchDays > math.MaxInt-tariff.maxDays {
		return nil
	}
	cost := tariff.baseKopecks + lot.Quantity*rate
	result := &DeliveryEstimate{
		FromCity: from.ID, ToCity: to.ID, CostKopecks: cost,
		MinDays: profile.DispatchDays + tariff.minDays, MaxDays: profile.DispatchDays + tariff.maxDays,
		Estimated: true,
	}
	if km != nil {
		result.Basis = "distance"
		result.DistanceKM = km
	}
	if price != nil && price.TotalKopecks <= math.MaxInt64-cost {
		total := price.TotalKopecks + cost
		result.TotalWithDeliveryKopecks = &total
	}
	return result
}
