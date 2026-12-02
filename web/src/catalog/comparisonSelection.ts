import { queryString, readFilters } from './filters';

const storageKey = 'goulash.comparison';

export type ComparisonSelection = { query: string; ids: string[] };

export function readComparisonSelection(): ComparisonSelection {
  const currentQuery = queryString(readFilters());
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (raw) {
      const saved = JSON.parse(raw);
      if (typeof saved?.query === 'string' && Array.isArray(saved.ids) &&
          (!window.location.search || queryString(readFilters(saved.query)) === currentQuery)) {
        const ids = [...new Set<string>(saved.ids.filter((id: unknown) => typeof id === 'string' && id.length > 0))].slice(0, 10);
        return { query: queryString(readFilters(saved.query)), ids };
      }
    }
  } catch { /* An unavailable or outdated session starts with an empty comparison. */ }
  return { query: currentQuery, ids: [] };
}

export function storeComparisonSelection(selection: ComparisonSelection) {
  try {
    if (selection.ids.length) sessionStorage.setItem(storageKey, JSON.stringify(selection));
    else sessionStorage.removeItem(storageKey);
  } catch { /* Selection remains available for the lifetime of the page. */ }
}
