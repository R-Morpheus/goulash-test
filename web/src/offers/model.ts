export type SearchContext = { query: string; destination: string; quantity?: number; unit?: string }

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

export interface SupplierDocument {
  id: string;
  kind: 'certificate' | 'terms';
  title: string;
  description: string;
  offerId?: string;
  product?: string;
}

export interface SupplierProfile {
  orderCount?: number | null;
  documents?: SupplierDocument[];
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

export const units: { value: Unit; label: string }[] = [
  { value: 'kg', label: 'Кг' }, { value: 'l', label: 'Литры' },
  { value: 'pcs', label: 'Штуки' }, { value: 'pack-50g', label: 'Уп. 50 г' },
];

const reputationLevels = {
  unrated: { label: 'Нет оценок', summary: 'Для оценки надёжности пока нет отзывов.' },
  limited: { label: 'Мало отзывов', summary: 'Для вывода о надёжности нужны хотя бы три отзыва.' },
  reliable: { label: 'Надёжный', summary: 'Средняя оценка от 4,5 из 5 по трём или более отзывам.' },
  concerns: { label: 'Есть замечания', summary: 'Средняя оценка от 3,5 до 4,5. Посмотрите, какие условия отмечали покупатели.' },
  risk: { label: 'Повышенный риск', summary: 'Средняя оценка ниже 3,5. Ознакомьтесь с замечаниями покупателей.' },
} as const;

export function supplierReputation(supplier: Supplier | null) {
  const reviews = supplier?.profile?.reviews ?? [];
  const count = reviews.length;
  const rating = count ? reviews.reduce((sum, review) => sum + review.rating, 0) / count : null;
  const level = rating === null ? 'unrated' : count < 3 ? 'limited' : rating >= 4.5 ? 'reliable' : rating >= 3.5 ? 'concerns' : 'risk';
  return { rating, count, level, ...reputationLevels[level] };
}

export const ratingLabel = (rating: number) => rating.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
