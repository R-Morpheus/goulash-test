package httpapi

import (
	"math"
	"strings"

	"goulash-test/internal/catalog"
)

type deliveryEstimate struct {
	FromCity                 string `json:"fromCity"`
	ToCity                   string `json:"toCity"`
	CostKopecks              int64  `json:"costKopecks"`
	MinDays                  int    `json:"minDays"`
	MaxDays                  int    `json:"maxDays"`
	TotalWithDeliveryKopecks *int64 `json:"totalWithDeliveryKopecks,omitempty"`
	Estimated                bool   `json:"estimated"`
}

// These are illustrative tariffs for the seeded warehouses. Dispatch time is
// added to the transit window. Distances and carrier quotes are not required.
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

func deliveryCity(city string) string {
	switch strings.ToLower(strings.TrimSpace(city)) {
	case "москва", "moscow":
		return "moscow"
	case "казань", "kazan":
		return "kazan"
	case "санкт-петербург", "saint-petersburg":
		return "saint-petersburg"
	}
	return ""
}

func estimateDelivery(profile *catalog.SupplierProfile, destination string, offer catalog.Offer, quantity int64, unit string, price *quote) *deliveryEstimate {
	if profile == nil || !profile.Demo || profile.DispatchDays < 0 || profile.DispatchDays > math.MaxInt-5 {
		return nil
	}
	from, to := deliveryCity(profile.WarehouseCity), deliveryCity(destination)
	rate, ok := demoUnitRates[unit]
	if !ok || from == "" || to == "" || quantity < 1 || quantity > 1_000_000 || offer.Unit != unit {
		return nil
	}
	if offer.PackQuantity > 0 && quantity%offer.PackQuantity != 0 {
		return nil
	}

	tariff := transitTariff{30000, 1, 2}
	if from != to {
		key := [2]string{min(from, to), max(from, to)}
		tariff, ok = demoRoutes[key]
		if !ok {
			return nil
		}
	}
	cost := tariff.baseKopecks + quantity*rate
	result := &deliveryEstimate{
		FromCity: from, ToCity: to, CostKopecks: cost,
		MinDays: profile.DispatchDays + tariff.minDays, MaxDays: profile.DispatchDays + tariff.maxDays,
		Estimated: true,
	}
	if price != nil && price.TotalKopecks <= math.MaxInt64-cost {
		total := price.TotalKopecks + cost
		result.TotalWithDeliveryKopecks = &total
	}
	return result
}
