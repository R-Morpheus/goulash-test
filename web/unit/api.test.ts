import { beforeEach, expect, it, vi } from 'vitest'
import { getSupplier, searchCatalog } from '../src/offers/api'
import { candidate, offer, supplier } from './fixtures'

beforeEach(() => vi.resetModules())

it('joins offers with suppliers by ID, preserves missing records and propagates cancellation', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
    items: [offer, { ...offer, supplierId: 'absent' }], suppliers: { spring: supplier },
  }))
  vi.stubGlobal('fetch', fetcher)
  const controller = new AbortController()
  const results = await searchCatalog('q=water', controller.signal)
  expect(results.map(entry => entry.supplier?.name ?? null)).toEqual(['Родник', null])
  expect(fetcher).toHaveBeenCalledWith('/api/v1/offers?q=water&limit=100', expect.objectContaining({ signal: controller.signal }))
  controller.abort()
  fetcher.mockRejectedValueOnce(controller.signal.reason)
  await expect(getSupplier('a/b', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetcher).toHaveBeenLastCalledWith('/api/v1/suppliers/a%2Fb', expect.objectContaining({ signal: controller.signal }))
})

it('reports HTTP failures to the catalogue instead of returning an empty list', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })))
  await expect(searchCatalog('', new AbortController().signal)).rejects.toThrow('HTTP 503')
})

it('combines concurrent session initialisation, then allows a fresh read after failure and success', async () => {
  const { listPurchases } = await import('../src/purchases/purchaseApi')
  const fetcher = vi.fn<typeof fetch>()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json({ items: [{ id: 'a' }] }))
    .mockResolvedValueOnce(Response.json({ items: [{ id: 'b' }] }))
  vi.stubGlobal('fetch', fetcher)
  const firstResults = await Promise.allSettled([listPurchases(), listPurchases()])
  expect(firstResults.map(result => result.status)).toEqual(['rejected', 'rejected'])
  expect(fetcher).toHaveBeenCalledTimes(1)
  await expect(Promise.all([listPurchases(), listPurchases()])).resolves.toEqual([[{ id: 'a' }], [{ id: 'a' }]])
  await expect(listPurchases()).resolves.toEqual([{ id: 'b' }])
  expect(fetcher).toHaveBeenCalledTimes(3)
})

it('sends the revision on edit, encodes both path segments, and accepts an empty delete response', async () => {
  const { updateCandidate, removeCandidate } = await import('../src/purchases/purchaseApi')
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(candidate)).mockResolvedValueOnce(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetcher)
  const patch = { version: 3, note: 'Жду прайс' }
  await expect(updateCandidate('order/1', 'A&B', patch)).resolves.toEqual(candidate)
  const path = '/api/v1/purchases/order%2F1/candidates/A%26B'
  expect(fetcher).toHaveBeenCalledWith(path, expect.objectContaining({ method: 'PATCH', credentials: 'same-origin', body: JSON.stringify(patch) }))
  await expect(removeCandidate('order/1', 'A&B')).resolves.toBeUndefined()
  expect(fetcher).toHaveBeenLastCalledWith(path, expect.objectContaining({ method: 'DELETE' }))
})

it.each([[400, 'заполненные поля'], [404, 'недоступны'], [409, 'другой вкладке'], [503, 'временно недоступен']] as const)(
  'preserves status %i and gives an actionable message for a rejected purchase request', async (status, message) => {
    const { getPurchase, PurchaseError, errorText } = await import('../src/purchases/purchaseApi')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })))
    const error = await getPurchase('deleted').catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(PurchaseError)
    expect(error).toMatchObject({ status })
    expect(errorText(error)).toContain(message)
  },
)
