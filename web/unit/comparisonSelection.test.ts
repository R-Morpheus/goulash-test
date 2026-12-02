import { beforeEach, expect, it, vi } from 'vitest';
import { readComparisonSelection, storeComparisonSelection } from '../src/catalog/comparisonSelection';
import { queryString, readFilters } from '../src/catalog/filters';

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState(null, '', '/#comparison');
});
const water = queryString(readFilters('q=вода&unit=l&quantity=20&destination=kazan'));

it('restores a comparison in a bare bookmark and clears a conflicting explicit search', () => {
  storeComparisonSelection({ query: water, ids: ['water', 'spring'] });
  expect(readComparisonSelection()).toEqual({ query: water, ids: ['water', 'spring'] });
  window.history.replaceState(null, '', '/?destination=kazan&q=вода&unit=l&quantity=20#comparison');
  expect(readComparisonSelection().ids).toEqual(['water', 'spring']);
  window.history.replaceState(null, '', '/?q=молоко#catalog');
  expect(readComparisonSelection().ids).toEqual([]);
});

it('ignores malformed session data, duplicate IDs and selections over ten', () => {
  sessionStorage.setItem('goulash.comparison', '{');
  expect(readComparisonSelection().ids).toEqual([]);
  const valid = Array.from({ length: 10 }, (_, index) => String(index));
  sessionStorage.setItem('goulash.comparison', JSON.stringify({ query: water, ids: ['', 10, '0', ...valid, 'another'] }));
  expect(readComparisonSelection().ids).toEqual(valid);
  storeComparisonSelection({ query: water, ids: [] });
  expect(sessionStorage.getItem('goulash.comparison')).toBeNull();
});

it('keeps the comparison usable when session storage is denied', () => {
  for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
    vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new DOMException('Unavailable'); });
  }
  expect(readComparisonSelection().ids).toEqual([]);
  expect(() => storeComparisonSelection({ query: water, ids: ['water'] })).not.toThrow();
});
