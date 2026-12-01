package geo

import "testing"

func TestLookup(t *testing.T) {
	for _, tt := range []struct{ input, want string }{
		{"  MOSCOW  ", "moscow"},
		{" Санкт–Петербург ", "saint-petersburg"},
		{"САНКТ ПЕТЕРБУРГ", "saint-petersburg"},
		{" королев ", "city-819d6910-b4d1-474f-ad10-c1fa944dfca4"},
		{"Кировск", ""}, // Cities in both the Leningrad and Murmansk regions.
		{"city-f658a2c0-1f7d-4423-9465-e55d3553bf86", "city-f658a2c0-1f7d-4423-9465-e55d3553bf86"},
		{"Атлантида", ""}, {"", ""}, {"RU", ""},
	} {
		got, ok := Lookup(tt.input)
		if got.ID != tt.want || ok != (tt.want != "") {
			t.Errorf("Lookup(%q) = %q, %t; want %q", tt.input, got.ID, ok, tt.want)
		}
	}
}

func TestDirectoryLabelsAndCoordinates(t *testing.T) {
	regions := map[string]map[string]bool{}
	for id, city := range byID {
		if city.Lat < -90 || city.Lat > 90 || city.Lon < -180 || city.Lon > 180 || city.Lat == 0 && city.Lon == 0 {
			t.Errorf("%s has unusable coordinates: %+v", id, city)
		}
		if got, ok := Lookup(id); !ok || got != city {
			t.Errorf("city not reachable by its ID: %+v", city)
		}
		name := normalizeName(city.Name)
		if regions[name] == nil {
			regions[name] = map[string]bool{}
		}
		if city.Region == "" || regions[name][city.Region] {
			t.Errorf("indistinguishable city label: %s (%s)", city.Name, city.Region)
		}
		regions[name][city.Region] = true
	}
	for name, matches := range regions {
		got, ok := Lookup(name)
		if ok != (len(matches) == 1) || ok && normalizeName(got.Name) != name {
			t.Errorf("%s has %d matches, lookup = %+v, %t", name, len(matches), got, ok)
		}
	}
}

func TestGreatCircleDistances(t *testing.T) {
	for _, tc := range []struct {
		name     string
		from, to City
		km       int
	}{
		{"same place", City{Lat: 55, Lon: 37}, City{Lat: 55, Lon: 37}, 0},
		{"equator", City{Lat: 0, Lon: 0}, City{Lat: 0, Lon: 1}, 111},
		{"cross date line", City{Lat: 0, Lon: 179}, City{Lat: 0, Lon: -179}, 222},
		{"opposite meridians", City{Lat: 0, Lon: 0}, City{Lat: 0, Lon: 180}, 20015},
		{"one degree at 60 north", City{Lat: 60, Lon: 0}, City{Lat: 60, Lon: 1}, 56},
	} {
		t.Run(tc.name, func(t *testing.T) {
			forward, back := DistanceKM(tc.from, tc.to), DistanceKM(tc.to, tc.from)
			if forward != tc.km || back != tc.km {
				t.Fatalf("distances forward/back = %d/%d, want %d km", forward, back, tc.km)
			}
		})
	}
}
