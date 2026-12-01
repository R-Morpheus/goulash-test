const key = 'goulash-recent-searches';

export function recentSearches(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(saved) ? saved.filter((value): value is string =>
      typeof value === 'string' && value.startsWith('q=') && value.length < 2400).slice(0, 20) : [];
  } catch { return []; }
}

export function rememberSearch(query: string) {
  try { localStorage.setItem(key, JSON.stringify([query, ...recentSearches().filter(item => item !== query)].slice(0, 20))); }
  catch { /* Search also works when the browser disables storage. */ }
}

export function clearRecentSearches() {
  try { localStorage.removeItem(key); } catch { /* Storage is optional. */ }
}
