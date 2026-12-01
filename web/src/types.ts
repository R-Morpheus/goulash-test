import { deliveryCityLabel, getDeliveryCity } from './cityDirectory';

export type Unit = 'kg' | 'l' | 'pcs' | 'pack-50g';

export interface Price {
  minQuantity: number;
  unitPriceKopecks: number;
}

export interface Quote {
  quantity: number;
  unit: Unit;
  unitPriceKopecks: number;
  totalKopecks: number;
  currency: 'RUB';
}

export interface Delivery {
  fromCity: string;
  toCity: string;
  costKopecks: number;
  minDays: number;
  maxDays: number;
  totalWithDeliveryKopecks?: number;
  estimated: true;
  basis?: 'distance';
  distanceKm?: number;
}

export interface Offer {
  delivery?: Delivery;
  id: string;
  supplierId: string;
  name: string;
  category: string;
  unit: string;
  packQuantity?: number;
  orderNote?: string;
  termsUrls?: string[];
  quoteRestriction?: string;
  quoteOnRequestFrom?: number;
  sourceUrl: string;
  checkedAt: string;
  priceListDate: string;
  prices: Price[];
  quote: Quote | null;
  quoteReason?: string;
}

export interface SupplierProfile {
  demo: boolean;
  warehouseCity: string;
  warehouseAddress: string;
  dispatchDays: number;
  reviews: { author: string; rating: number; text: string }[];
}

export interface Supplier {
  profile?: SupplierProfile;
  id: string;
  name: string;
  website: string;
  contactEmail: string;
  deliveryScope: 'RU' | 'unknown';
  sourceUrl: string;
  checkedAt: string;
}

export interface Entry {
  offer: Offer;
  supplier: Supplier | null;
}

const moneyFormat = new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 0,
});
const preciseMoneyFormat = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' });
const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Moscow',
});

export function rub(kopecks: number) {
  return (kopecks % 100 ? preciseMoneyFormat : moneyFormat).format(kopecks / 100);
}

export function unitLabel(unit: string) {
  if (unit === 'kg') return 'кг';
  if (unit === 'l') return 'л';
  if (unit === 'pcs') return 'шт.';
  if (unit === 'pack-50g') return 'уп. по 50 г';
  return unit;
}

export function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Не указана' : dateFormat.format(date);
}

export function supplierName({ offer, supplier }: Entry) {
  if (supplier?.name) return supplier.name;
  try {
    return new URL(offer.sourceUrl).hostname;
  } catch {
    return offer.supplierId;
  }
}

const cities = [
  { value: '', label: 'Все направления' }, { value: 'kazan', label: 'Казань' },
  { value: 'moscow', label: 'Москва' }, { value: 'saint-petersburg', label: 'Санкт-Петербург' },
  { value: 'RU', label: 'Россия' },
];
export const units: { value: Unit; label: string }[] = [
  { value: 'kg', label: 'Кг' }, { value: 'l', label: 'Литры' },
  { value: 'pcs', label: 'Штуки' }, { value: 'pack-50g', label: 'Уп. 50 г' },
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

export function supplierReputation(supplier: Supplier | null) {
  const reviews = supplier?.profile?.reviews ?? [];
  if (!reviews.length) return { rating: null, count: 0, label: 'Нет оценок', summary: 'Для оценки надёжности пока нет отзывов.' };
  const rating = reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length;
  const label = reviews.length < 3 ? 'Мало отзывов' : rating >= 4.5 ? 'Надёжный' : rating >= 3.5 ? 'Есть замечания' : 'Повышенный риск';
  const summary = reviews.length < 3 ? 'Для вывода о надёжности нужны хотя бы три отзыва.'
    : rating >= 4.5 ? 'Средняя оценка от 4,5 из 5 по трём или более отзывам.'
    : rating >= 3.5 ? 'Средняя оценка от 3,5 до 4,5. Посмотрите, какие условия отмечали покупатели.'
    : 'Средняя оценка ниже 3,5. Ознакомьтесь с замечаниями покупателей.';
  return { rating, count: reviews.length, label, summary };
}

export const ratingLabel = (rating: number) => rating.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
