import directory from '../../../internal/geo/cities.json' with { type: 'json' };

export type DeliveryCity = { id: string; name: string; region: string; lat: number; lon: number };

function normalize(value: string) {
  return value.trim().toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const byId = new Map<string, DeliveryCity>();
const byName = new Map<string, DeliveryCity[]>();
const indexed = directory.map(city => {
  const name = normalize(city.name);
  byId.set(city.id, city);
  byName.set(name, [...(byName.get(name) ?? []), city]);
  return { city, name, fullName: name + ' ' + normalize(city.region) };
});

export function getDeliveryCity(value: string) {
  const city = byId.get(value.trim().toLowerCase());
  if (city) return city;
  const matches = byName.get(normalize(value));
  return matches?.length === 1 ? matches[0] : undefined;
}

export function deliveryCityLabel(city: DeliveryCity) {
  return byName.get(normalize(city.name))!.length > 1 ? city.name + ', ' + city.region : city.name;
}

const popular = ['Москва', 'Санкт-Петербург', 'Казань', 'Екатеринбург', 'Новосибирск', 'Нижний Новгород', 'Самара', 'Ростов-на-Дону']
  .map(name => getDeliveryCity(name)!).filter(Boolean);
const aliases: Record<string, string> = { спб: 'санкт петербург', питер: 'санкт петербург', мск: 'москва', екб: 'екатеринбург', нск: 'новосибирск' };

export function findDeliveryCities(input: string): DeliveryCity[] {
  if (!input.trim()) return popular;
  const normalized = normalize(input);
  if (!normalized) return [];
  const query = Object.hasOwn(aliases, normalized) ? aliases[normalized] : normalized;
  const words = query.split(' ');
  return indexed.flatMap(({ city, name, fullName }) => {
    if (!words.every(word => fullName.includes(word))) return [];
    const rank = name === query ? 0 : name.startsWith(query) ? 1 : name.includes(query) ? 2 : 3;
    return [{ city, rank }];
  }).sort((a, b) => a.rank - b.rank || a.city.name.localeCompare(b.city.name, 'ru') || a.city.region.localeCompare(b.city.region, 'ru'))
    .slice(0, 30).map(result => result.city);
}
