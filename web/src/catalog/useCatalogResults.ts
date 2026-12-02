import { useCallback, useEffect, useRef, useState } from 'react';
import { searchCatalogPage } from '../offers/api';
import type { Entry } from '../offers/model';
import type { ResultPreferences } from './ResultControls';

type Loaded = { key: string; entries: Entry[]; visibleLimit: number; nextOffset?: number; failed?: boolean; paging?: 'loading' | 'failed' };

export function useCatalogResults(query: string, { sort, size }: ResultPreferences) {
  const params = new URLSearchParams(query);
  if (sort !== 'default') params.set('sort', sort);
  params.set('limit', String(size));
  const requestQuery = params.toString();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = attempt + '|' + requestQuery;
  const pendingPage = useRef<AbortController | null>(null);
  const result = loaded?.key === key ? loaded : null;

  useEffect(() => {
    const request = new AbortController();
    searchCatalogPage(requestQuery, request.signal, size).then(page => {
      if (!request.signal.aborted) setLoaded({ key, ...page, visibleLimit: size });
    }).catch(() => {
      if (!request.signal.aborted) setLoaded({ key, entries: [], visibleLimit: size, failed: true });
    });
    return () => {
      request.abort();
      pendingPage.current?.abort();
      pendingPage.current = null;
    };
  }, [key, requestQuery, size]);

  const loadMore = useCallback(async (reveal = false) => {
    if (!result || pendingPage.current) return;
    if (reveal && result.entries.length > result.visibleLimit) {
      setLoaded(current => current?.key === key ? { ...current, visibleLimit: current.visibleLimit + size } : current);
      return;
    }
    if (!result.nextOffset) return;
    const offset = result.nextOffset;
    const request = new AbortController();
    pendingPage.current = request;
    setLoaded({ ...result, paging: 'loading' });
    try {
      const page = await searchCatalogPage(requestQuery, request.signal, size, offset);
      if (request.signal.aborted) return;
      setLoaded(current => {
        if (current?.key !== key || current.nextOffset !== offset) return current;
        const seen = new Set(current.entries.map(entry => entry.offer.id));
        const fresh = page.entries.filter(entry => !seen.has(entry.offer.id));
        return { key, entries: [...current.entries, ...fresh], nextOffset: page.nextOffset,
          visibleLimit: current.visibleLimit + (reveal ? size : 0) };
      });
    } catch {
      if (!request.signal.aborted) setLoaded(current => current?.key === key ? { ...current, paging: 'failed' } : current);
    } finally {
      if (pendingPage.current === request) pendingPage.current = null;
    }
  }, [key, requestQuery, result, size]);

  const visibleEntries = loaded?.entries.slice(0, loaded.visibleLimit) ?? [];
  const hasMore = !!loaded && (loaded.entries.length > loaded.visibleLimit || !!loaded.nextOffset);
  return { result, displayed: loaded, visibleEntries, hasMore, loadMore, retry: () => setAttempt(n => n + 1) };
}
