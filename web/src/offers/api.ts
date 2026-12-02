import type { Entry, Offer, Supplier } from './model';

export class CatalogRequestError extends Error {
  constructor(public readonly status: number) { super('HTTP ' + status); }
}

async function readJSON<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new CatalogRequestError(response.status);
  return response.json();
}

export async function getOffer(id: string, signal: AbortSignal): Promise<Offer> {
  const offer = await readJSON<Omit<Offer, 'quote'>>('/api/v1/offers/' + encodeURIComponent(id), signal);
  return { ...offer, quote: null };
}

export function getSupplier(id: string, signal: AbortSignal) {
  return readJSON<Supplier>('/api/v1/suppliers/' + encodeURIComponent(id), signal);
}

export async function searchCatalogPage(query: string, signal: AbortSignal, limit: number, offset = 0) {
  const params = new URLSearchParams(query);
  params.set('limit', String(limit));
  if (offset > 0) params.set('offset', String(offset));
  const data = await readJSON<{ items: Offer[]; suppliers: Record<string, Supplier>; nextOffset?: number }>('/api/v1/offers?' + params, signal);
  const entries = data.items.map(offer => ({ offer, supplier: data.suppliers[offer.supplierId] ?? null }));
  return { entries, nextOffset: data.nextOffset };
}

export async function searchCatalog(query: string, signal: AbortSignal): Promise<Entry[]> {
  const page = await searchCatalogPage(query, signal, 100);
  return page.entries;
}

export interface RecommendedOffer extends Entry {
  supplier: Supplier;
  reasons: string[];
  caveats?: string[];
}

export function getRecommendations(query: string, signal: AbortSignal) {
  return readJSON<{ items: RecommendedOffer[] }>('/api/v1/recommendations?' + query, signal);
}
