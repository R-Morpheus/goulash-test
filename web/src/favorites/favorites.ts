import { useSyncExternalStore } from 'react';
import { supplierName, type Entry, type Supplier } from '../offers/model';

export type Favorite = { kind: 'supplier'; id: string; name: string }
  | { kind: 'offer'; id: string; name: string; supplierName: string };
type Saved = Favorite & { savedAt: number };

const prefix = 'goulash.favorite.';
const keyOf = (item: Favorite) => prefix + item.kind + '.' + item.id;
const listeners = new Set<() => void>();
let current: Saved[] | undefined;

export function favoriteOffer(entry: Entry): Favorite {
  return { kind: 'offer', id: entry.offer.id, name: entry.offer.name, supplierName: supplierName(entry) };
}

export function favoriteSupplier(supplier: Supplier): Favorite {
  return { kind: 'supplier', id: supplier.id, name: supplier.name };
}

function readRecord(value: string | null, key: string): Saved | null {
  if (!value) return null;
  try {
    const item = JSON.parse(value);
    if (!item || typeof item.id !== 'string' || typeof item.name !== 'string' || !Number.isFinite(item.savedAt)) return null;
    if (item.kind !== 'supplier' && !(item.kind === 'offer' && typeof item.supplierName === 'string')) return null;
    return keyOf(item) === key ? item : null;
  } catch { return null; }
}

function readStorage(): Saved[] {
  try {
    const records: Saved[] = [];
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const item = readRecord(localStorage.getItem(key), key);
      if (item) records.push(item);
    }
    return records.sort((a, b) => b.savedAt - a.savedAt);
  } catch { return current ?? []; }
}

function all() {
  current ??= readStorage();
  return current;
}

function listen(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function sync(event: StorageEvent) {
  if (event.key !== null && !event.key.startsWith(prefix)) return;
  current = readStorage();
  for (const listener of listeners) listener();
}

// Keep the cached list current while the user is on a screen without favorite buttons.
window.addEventListener('storage', sync);
if (import.meta.hot) import.meta.hot.dispose(() => window.removeEventListener('storage', sync));

export function useFavorites() {
  return useSyncExternalStore(listen, all);
}

export function useIsFavorite(item: Favorite) {
  return useSyncExternalStore(listen, () => all().some(saved => saved.kind === item.kind && saved.id === item.id));
}

export function setFavorite(item: Favorite, selected: boolean) {
  const others = all().filter(saved => saved.kind !== item.kind || saved.id !== item.id);
  const record = { ...item, savedAt: Date.now() };
  current = selected ? [record, ...others] : others;
  // Each record has its own key so simultaneous saves in different tabs do not overwrite each other.
  try {
    if (selected) localStorage.setItem(keyOf(item), JSON.stringify(record));
    else localStorage.removeItem(keyOf(item));
  } catch { /* The selection remains usable within this visit if storage is unavailable. */ }
  for (const listener of listeners) listener();
}
