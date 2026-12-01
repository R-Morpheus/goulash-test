import { deliveryCityLabel, getDeliveryCity } from './cityDirectory';

const cities = [
  { value: '', label: 'Все направления' }, { value: 'kazan', label: 'Казань' },
  { value: 'moscow', label: 'Москва' }, { value: 'saint-petersburg', label: 'Санкт-Петербург' },
  { value: 'RU', label: 'Россия' },
];

export function cityLabel(slug: string) {
  const city = getDeliveryCity(slug);
  return city ? deliveryCityLabel(city) : cities.find(option => option.value.toLowerCase() === slug.toLowerCase())?.label ?? slug;
}

export function resolveDestination(value: string) {
  const place = value.trim().toLocaleLowerCase('ru');
  if (place === 'ru' || place === 'россия') return 'RU';
  return getDeliveryCity(place)?.id ?? '';
}

export function cityOptions(...destinations: (string | null)[]) {
  const options = [...cities];
  for (const value of destinations) {
    if (!value || options.some(option => option.value === value)) continue;
    const city = getDeliveryCity(value);
    if (city) options.push({ value: city.id, label: deliveryCityLabel(city) });
  }
  return options;
}
