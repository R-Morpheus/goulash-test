import type { Entry, Offer, Supplier } from './types';

async function readJSON<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function searchCatalog(query: string, signal: AbortSignal): Promise<Entry[]> {
  const { items } = await readJSON<{ items: Offer[] }>(`/api/v1/offers?${query}&limit=100`, signal);
  const ids = [...new Set(items.map(item => item.supplierId))];
  const suppliers = new Map<string, Supplier | null>(await Promise.all(ids.map(async id => {
    try {
      const path = `/api/v1/suppliers/${encodeURIComponent(id)}`;
      return [id, await readJSON<Supplier>(path, signal)] as const;
    } catch (error) {
      if (signal.aborted) throw error;
      return [id, null] as const;
    }
  })));
  return items.map(offer => ({ offer, supplier: suppliers.get(offer.supplierId) ?? null }));
}
