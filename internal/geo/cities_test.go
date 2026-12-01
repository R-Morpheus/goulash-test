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
