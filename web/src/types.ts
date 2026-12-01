export type Unit = 'kg' | 'pack-50g';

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

export interface Offer {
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

export interface Supplier {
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
  style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2,
});
const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Moscow',
});

export function rub(kopecks: number) {
  return moneyFormat.format(kopecks / 100);
}

export function unitLabel(unit: string) {
  if (unit === 'kg') return 'кг';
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
