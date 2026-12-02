import { useEffect, useState } from 'react';
import { getRecommendations, type RecommendedOffer } from '../offers/api';

type ResponseState = { query: string; items: RecommendedOffer[]; failed?: boolean };

export function useRecommendations(query: string | null) {
  const [response, setResponse] = useState<ResponseState | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!query) return;
    const request = new AbortController();
    getRecommendations(query, request.signal).then(({ items }) => {
      if (!request.signal.aborted) setResponse({ query, items });
    }).catch(() => {
      if (!request.signal.aborted) setResponse({ query, items: [], failed: true });
    });
    return () => request.abort();
  }, [query, attempt]);

  const current = response?.query === query ? response : null;
  return {
    items: current?.items ?? [],
    loading: !!query && !current,
    failed: !!current?.failed,
    retry() { setResponse(null); setAttempt(value => value + 1); },
  };
}
