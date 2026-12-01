import type { Offer, SearchContext, Supplier } from '../offers/model'

export type ContactStatus = 'new' | 'contacted' | 'awaiting_quote' | 'declined'
export type DispatchStatus = 'queued' | 'processing' | 'completed'
export type DispatchJob = { id: string; supplierId: string; text: string; status: DispatchStatus; queuedAt: string; startedAt?: string; completedAt?: string }
export type PurchaseSummary = SearchContext & {
  id: string
  name: string
  dispatchStatus?: DispatchStatus
  candidateCount: number
  createdAt: string
  updatedAt: string
}
export type Candidate = { supplier: Supplier; offer: Offer; note: string; status: ContactStatus; version: number }
export type ComparisonItem = { supplier: Supplier; offer: Offer; deltaKopecks: number | null }
export type PurchaseDetail = PurchaseSummary & { candidates: Candidate[] }

const root = '/api/v1/purchases'
const purchaseURL = (id: string) => root + '/' + encodeURIComponent(id)
const candidateURL = (id: string, supplierId: string) => purchaseURL(id) + '/candidates/' + encodeURIComponent(supplierId)

export function clientUUID() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

export class PurchaseError extends Error {
  constructor(public status: number) {
    super({
      400: 'Проверьте заполненные поля.',
      404: 'Закупка или поставщик больше недоступны. Возможно, запись удалена в другой вкладке.',
      409: 'Запись изменилась в другой вкладке.',
    }[status] ?? 'Сервис закупок временно недоступен. Попробуйте ещё раз.')
  }
}

async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    method,
    signal,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) throw new PurchaseError(response.status)
  if (response.status === 204) return undefined as T
  return response.json()
}

// Share the first in-flight request so simultaneous mounts use one anonymous session.
let pendingList: Promise<PurchaseSummary[]> | undefined
let initialized = false
const readList = () => request<{ items: PurchaseSummary[] }>(root)
export function listPurchases() {
  if (pendingList) return pendingList
  const active = (async () => {
    const data = !initialized && navigator.locks
      ? await navigator.locks.request('goulash-purchase-session', readList)
      : await readList()
    return data.items
  })()
  pendingList = active
  return active.then(items => {
    if (pendingList === active) initialized = true
    return items
  }).finally(() => { if (pendingList === active) pendingList = undefined })
}

export const getPurchase = (id: string) => request<PurchaseDetail>(purchaseURL(id))
export const getDispatch = (id: string, signal?: AbortSignal) =>
  request<{ job: DispatchJob | null }>(purchaseURL(id) + '/dispatch', 'GET', undefined, signal)
export const submitDispatch = (id: string, supplierId: string, text: string) =>
  request<{ job: DispatchJob }>(purchaseURL(id) + '/dispatch', 'POST', { supplierId, text })
export const getPurchaseComparison = (id: string) => request<{ items: ComparisonItem[] }>(purchaseURL(id) + '/comparison')
export const createPurchase = (data: SearchContext & { id: string; name: string; offerId: string }) =>
  request<PurchaseDetail>(root, 'POST', { ...data, unit: data.quantity === undefined ? undefined : data.unit })
export const repeatPurchase = (sourceId: string, draftId: string) =>
  request<{ id: string }>(purchaseURL(sourceId) + '/repeat', 'POST', { id: draftId })
export const addCandidate = (id: string, supplierId: string, offerId: string) =>
  request<Candidate>(candidateURL(id, supplierId), 'PUT', { offerId })
export const updateCandidate = (id: string, supplierId: string, data: { version: number; status?: ContactStatus; note?: string }) =>
  request<Candidate>(candidateURL(id, supplierId), 'PATCH', data)
export const removeCandidate = (id: string, supplierId: string) => request<void>(candidateURL(id, supplierId), 'DELETE')
export const removePurchase = (id: string) => request<void>(purchaseURL(id), 'DELETE')

export const errorText = (error: unknown) =>
  error instanceof PurchaseError ? error.message : 'Не удалось связаться с сервисом. Проверьте соединение и повторите попытку.'
