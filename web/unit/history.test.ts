import { beforeEach, expect, it, vi } from 'vitest'
import { clearRecentSearches, recentSearches, rememberSearch } from '../src/catalog/recentSearches'

const key = 'goulash-recent-searches'
beforeEach(() => localStorage.clear())

it('stores 20 most recent distinct searches with repeated searches moved to the front', () => {
  for (let i = 0; i < 21; i++) rememberSearch('q=товар' + i)
  rememberSearch('q=товар5')
  expect(recentSearches()).toHaveLength(20)
  expect(recentSearches().slice(0, 3)).toEqual(['q=товар5', 'q=товар20', 'q=товар19'])
  expect(recentSearches()).not.toContain('q=товар0')
  expect(new Set(recentSearches()).size).toBe(20)
  clearRecentSearches()
  expect(recentSearches()).toEqual([])
})

it('recovers from invalid JSON and discards malformed entries in legacy data', () => {
  localStorage.setItem(key, '{')
  expect(recentSearches()).toEqual([])
  localStorage.setItem(key, JSON.stringify(['q=молоко', null, 2, '/unexpected', 'q=' + 'x'.repeat(2400)]))
  expect(recentSearches()).toEqual(['q=молоко'])
})

it('allows searching and clearing when storage is denied or full', () => {
  for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
    vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new DOMException('Unavailable') })
  }
  expect(() => rememberSearch('q=вода')).not.toThrow()
  expect(recentSearches()).toEqual([])
  expect(() => clearRecentSearches()).not.toThrow()
})
