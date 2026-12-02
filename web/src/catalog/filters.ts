import { units, type Unit } from '../offers/model';
import { resolveDestination } from '../location/destinations';

export interface Filters {
  q: string;
  destination: string | null;
  quantity: string;
  unit: Unit | '';
  category: string;
}

const initial: Filters = { q: 'какао', destination: null, quantity: '10', unit: 'kg', category: '' };
export const allProducts: Filters = { q: '', destination: '', quantity: '', unit: '', category: '' };
export const examples: { label: string; filters: Filters }[] = [
  { label: 'Питьевая вода', filters: { ...initial, q: 'вода', quantity: '20', unit: 'l' } },
  { label: 'Молоко', filters: { ...initial, q: 'молоко', unit: 'l' } },
  { label: 'Яйца', filters: { ...initial, q: 'яйца', quantity: '30', unit: 'pcs' } },
  { label: 'Какао-порошок', filters: initial },
  { label: 'Белый кунжут', filters: { ...initial, q: 'кунжут белый', quantity: '2' } },
  { label: 'Ваниль', filters: { ...initial, q: 'ваниль', quantity: '2', unit: 'pack-50g' } },
  { label: 'Все продукты', filters: allProducts },
];

export function readFilters(search = window.location.search): Filters {
  const params = new URLSearchParams(search);
  if (!['q', 'destination', 'quantity', 'unit', 'offerUnit', 'category'].some(key => params.has(key))) {
    return initial;
  }
  const destination = resolveDestination(params.get('destination') ?? '');
  const quantity = params.get('quantity') ?? '';
  const hasCriteria = ['q', 'quantity', 'unit', 'offerUnit', 'category'].some(key => params.get(key)?.trim());
  return {
    q: (params.get('q') ?? '').slice(0, 160),
    destination: !params.has('destination') && hasCriteria ? null : destination,
    quantity: /^\d+$/.test(quantity) && Number(quantity) >= 1 && Number(quantity) <= 1_000_000 ? String(Number(quantity)) : '',
    unit: units.find(item => item.value === (params.get('offerUnit') ?? params.get('unit')))?.value ?? (quantity ? 'kg' : ''),
    category: params.get('category') === 'bakery-ingredients' ? 'bakery-ingredients' : '',
  };
}

export function queryString(filters: Filters) {
  // Keep q even when blank so a shared full-catalog URL differs from the opening example.
  const params = new URLSearchParams({ q: filters.q.trim() });
  // Missing destination follows the header. An empty destination explicitly searches everywhere.
  if (filters.destination !== null && (filters.destination || filters.q || filters.quantity || filters.unit || filters.category)) {
    params.set('destination', filters.destination);
  }
  if (filters.category) params.set('category', filters.category);
  if (filters.unit) params.set('offerUnit', filters.unit);
  if (filters.quantity && filters.unit) {
    params.set('quantity', filters.quantity);
    params.set('unit', filters.unit);
  }
  return params.toString();
}
