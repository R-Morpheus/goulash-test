import { useEffect, useState } from 'react';
import { getRecommendations, type RecommendedOffer } from '../offers/api';

type ResponseState = { query: string; items: RecommendedOffer[]; failed?: boolean };

const emptyItems: RecommendedOffer[] = [];

export function useRecommendations(query: string | null, enabled = true) {
  const [response, setResponse] = useState<ResponseState | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!query || !enabled) return;
    const request = new AbortController();
    getRecommendations(query, request.signal).then(({ items }) => {
      if (!request.signal.aborted) setResponse({ query, items });
    }).catch(() => {
      if (!request.signal.aborted) setResponse({ query, items: [], failed: true });
    });
    return () => request.abort();
  }, [query, attempt, enabled]);

  const current = response?.query === query ? response : null;
  return {
    items: current?.items ?? emptyItems,
    loading: !!query && !current,
    failed: !!current?.failed,
    retry() { setResponse(null); setAttempt(value => value + 1); },
  };
}
