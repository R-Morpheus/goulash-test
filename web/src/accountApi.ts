import type { PurchaseSummary } from './purchaseApi';

export interface Account {
  id: string;
  email: string;
  city: string;
}

export interface HistoryItem {
  query: string;
  destination: string;
  quantity: number;
  unit: string;
  offerUnit: string;
  category?: string;
  createdAt: string;
}

export class AccountError extends Error {
  constructor(public status: number) {
    super(`HTTP ${status}`);
  }
}

async function request<T>(path: string, method: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/v1/' + path, {
    method, signal, credentials: 'same-origin', cache: 'no-store',
    headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new AccountError(response.status);
  if (response.status === 204) return undefined as T;
  return response.json();
}

export async function getAccount(signal?: AbortSignal) {
  try { return await request<Account>('me', 'GET', undefined, signal); }
  catch (error) {
    if (error instanceof AccountError && error.status === 401) return null;
    throw error;
  }
}

export const register = (email: string, password: string, city: string) =>
  request<Account>('auth/register', 'POST', { email, password, city });
export const login = (email: string, password: string) => request<Account>('auth/login', 'POST', { email, password });
export const logout = () => request<void>('auth/logout', 'POST');
export const updateCity = (city: string) => request<Account>('me', 'PATCH', { city });
export const claimPurchases = (signal?: AbortSignal) => request<void>('purchases/claim', 'POST', undefined, signal);

const pendingHistory = new Set<Promise<void>>();
export async function getHistory(signal?: AbortSignal) {
  await Promise.allSettled([...pendingHistory]);
  return (await request<{ items: HistoryItem[] }>('me/history', 'GET', undefined, signal)).items;
}
export async function saveHistory(item: Omit<HistoryItem, 'createdAt'>, signal?: AbortSignal) {
  const pending = request<void>('me/history', 'POST', item, signal);
  pendingHistory.add(pending);
  try { await pending; }
  finally { pendingHistory.delete(pending); }
}

// A profile request belongs to a single signed-in user and is cancelled when that profile unmounts.
export async function getAccountPurchases(signal: AbortSignal) {
  return (await request<{ items: PurchaseSummary[] }>('purchases', 'GET', undefined, signal)).items;
}
