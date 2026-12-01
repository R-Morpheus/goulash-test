import type { Entry, Offer, Supplier } from './types';

async function readJSON<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}

export function getSupplier(id: string, signal: AbortSignal) {
  return readJSON<Supplier>('/api/v1/suppliers/' + encodeURIComponent(id), signal);
}

export async function searchCatalog(query: string, signal: AbortSignal): Promise<Entry[]> {
  const data = await readJSON<{ items: Offer[]; suppliers: Record<string, Supplier> }>('/api/v1/offers?' + query + '&limit=100', signal);
  return data.items.map(offer => ({ offer, supplier: data.suppliers[offer.supplierId] ?? null }));
}
