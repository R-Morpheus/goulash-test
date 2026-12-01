// Package geo resolves destinations against the same offline directory as the city picker.
package geo

import (
	_ "embed"
	"encoding/json"
	"math"
	"strings"
	"unicode"
)

type City struct {
	ID     string  `json:"id"`
	Name   string  `json:"name"`
	Region string  `json:"region"`
	Lat    float64 `json:"lat"`
	Lon    float64 `json:"lon"`
}

//go:embed cities.json
var citiesJSON []byte

var byID, byName = indexCities()

func indexCities() (map[string]City, map[string]string) {
	var cities []City
	if err := json.Unmarshal(citiesJSON, &cities); err != nil {
		panic(err)
	}
	ids := make(map[string]City, len(cities))
	names := make(map[string]string, len(cities))
	for _, city := range cities {
		if _, ok := ids[city.ID]; ok || city.ID == "" || city.Name == "" {
			panic("invalid city in directory: " + city.ID)
		}
		ids[city.ID] = city
		name := normalizeName(city.Name)
		if _, seen := names[name]; seen {
			// Several regions can have a city with the same name. Require its ID.
			names[name] = ""
		} else {
			names[name] = city.ID
		}
	}
	return ids, names
}

func normalizeName(s string) string {
	words := strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
		return unicode.IsSpace(r) || unicode.Is(unicode.Pd, r)
	})
	return strings.ReplaceAll(strings.Join(words, " "), "ё", "е")
}

// Lookup accepts a stable city ID or an unambiguous Russian name.
func Lookup(value string) (City, bool) {
	if city, ok := byID[strings.ToLower(strings.TrimSpace(value))]; ok {
		return city, true
	}
	city, ok := byID[byName[normalizeName(value)]]
	return city, ok
}

// DistanceKM is the great-circle distance between city centers, rounded to the nearest km.
func DistanceKM(from, to City) int {
	const toRadians = math.Pi / 180
	const radiusKM = 6371
	latHalf := math.Sin((to.Lat - from.Lat) * toRadians / 2)
	lonHalf := math.Sin((to.Lon - from.Lon) * toRadians / 2)
	a := latHalf*latHalf + math.Cos(from.Lat*toRadians)*math.Cos(to.Lat*toRadians)*lonHalf*lonHalf
	return int(math.Round(2 * radiusKM * math.Asin(math.Sqrt(min(1, a)))))
}
