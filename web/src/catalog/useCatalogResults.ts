import { useCallback, useEffect, useRef, useState } from 'react';
import { searchCatalogPage } from '../offers/api';
import type { Entry } from '../offers/model';

const pageSize = 40;
type Loaded = { key: string; entries: Entry[]; nextOffset?: number; failed?: boolean; paging?: 'loading' | 'failed' };

export function useCatalogResults(query: string) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const pendingPage = useRef<AbortController | null>(null);
  const result = loaded?.key === query ? loaded : null;

  useEffect(() => {
    const request = new AbortController();
    setLoaded(null);
    searchCatalogPage(query, request.signal, pageSize).then(page => {
      if (!request.signal.aborted) setLoaded({ key: query, ...page });
    }).catch(() => {
      if (!request.signal.aborted) setLoaded({ key: query, entries: [], failed: true });
    });
    return () => {
      request.abort();
      pendingPage.current?.abort();
      pendingPage.current = null;
    };
  }, [query, attempt]);

  const loadMore = useCallback(async () => {
    if (!result?.nextOffset || pendingPage.current) return;
    const offset = result.nextOffset;
    const request = new AbortController();
    pendingPage.current = request;
    setLoaded({ ...result, paging: 'loading' });
    try {
      const page = await searchCatalogPage(query, request.signal, pageSize, offset);
      if (request.signal.aborted) return;
      setLoaded(current => {
        if (current?.key !== query || current.nextOffset !== offset) return current;
        const seen = new Set(current.entries.map(entry => entry.offer.id));
        const fresh = page.entries.filter(entry => !seen.has(entry.offer.id));
        return { key: query, entries: [...current.entries, ...fresh], nextOffset: page.nextOffset };
      });
    } catch {
      if (!request.signal.aborted) setLoaded(current => current?.key === query ? { ...current, paging: 'failed' } : current);
    } finally {
      if (pendingPage.current === request) pendingPage.current = null;
    }
  }, [query, result]);

  return { result, loadMore, retry: () => setAttempt(n => n + 1) };
}
