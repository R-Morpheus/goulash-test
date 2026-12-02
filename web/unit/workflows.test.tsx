import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import Catalog from '../src/catalog/Catalog'
import { SavePurchaseDialog } from '../src/purchases/SavePurchaseDialog'
import { SupplierPage } from '../src/suppliers/SupplierPage'
import { offer, supplier } from './fixtures'

it('keeps the most recent catalogue results when an old request resolves last', async () => {
  let finishPrevious!: (response: Response) => void
  const previous = new Promise<Response>(resolve => { finishPrevious = resolve })
  const catalogFetch = vi.fn<typeof fetch>().mockReturnValueOnce(previous).mockResolvedValueOnce(Response.json({
    items: [{ ...offer, name: 'Свежая партия' }], suppliers: { spring: supplier },
  }))
  const fetcher = vi.fn<typeof fetch>((url, options) => String(url).startsWith('/api/v1/recommendations?')
    ? Promise.resolve(Response.json({ items: [] })) : catalogFetch(url, options))
  vi.stubGlobal('fetch', fetcher)
  render(<Catalog preferredCity="kazan" cityChange={0} comparisonPage={false} selection={{ query: '', ids: [] }} onSelectionChange={vi.fn()} onSave={vi.fn()} />)
  fireEvent.change(screen.getByLabelText('Что закупаем'), { target: { value: 'Свежая партия' } })
  fireEvent.click(screen.getByRole('button', { name: 'Найти' }))
  const current = await screen.findByRole('article')
  expect(current.textContent).toContain('Свежая партия')
  expect(catalogFetch.mock.calls[0][1]?.signal?.aborted).toBe(true)
  await act(async () => finishPrevious(Response.json({ items: [offer], suppliers: { spring: supplier } })))
  expect(screen.getAllByRole('article')).toHaveLength(1)
  expect(screen.getByRole('article').textContent).toContain('Свежая партия')
})

it('reuses the order ID after a lost response and opens the confirmed purchase on retry', async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ items: [] }))
    .mockRejectedValueOnce(new TypeError('Connection closed after request'))
    .mockResolvedValueOnce(Response.json({ id: 'confirmed', name: 'На склад' }))
  vi.stubGlobal('fetch', fetcher)
  const open = vi.fn()
  render(<SavePurchaseDialog entry={{ offer, supplier }} context={{ query: 'вода', destination: 'kazan' }} onClose={vi.fn()} onOpen={open} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Повторить загрузку' }))
  fireEvent.change(await screen.findByLabelText('Название новой закупки'), { target: { value: 'На склад' } })
  fireEvent.click(screen.getByRole('button', { name: 'Создать и добавить' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Не удалось связаться')
  fireEvent.click(screen.getByRole('button', { name: 'Создать и добавить' }))
  const confirmed = await screen.findByRole('button', { name: 'Открыть закупку' })
  const posts = fetcher.mock.calls.filter(([, options]) => options?.method === 'POST')
  expect(posts).toHaveLength(2)
  const firstBody = JSON.parse(String(posts[0][1]?.body))
  expect(firstBody).toMatchObject({ id: expect.any(String), offerId: 'water', name: 'На склад', destination: 'kazan' })
  expect(JSON.parse(String(posts[1][1]?.body))).toEqual(firstBody)
  expect(document.activeElement).toBe(confirmed)
  fireEvent.click(confirmed)
  expect(open).toHaveBeenCalledExactlyOnceWith('confirmed')
})

it('retries a failed supplier profile and handles an unavailable shipping rate', async () => {
  const warehouse = { ...supplier, profile: { demo: true, warehouseCity: 'kazan', warehouseAddress: 'Склад 1', dispatchDays: 2, reviews: [] } }
  const fetcher = vi.fn<typeof fetch>()
  let first = true
  fetcher.mockImplementation(async url => {
    if (String(url).startsWith('/api/v1/suppliers/')) {
      if (first) { first = false; return new Response(null, { status: 503 }) }
      return Response.json(warehouse)
    }
    return Response.json({ items: [offer], suppliers: { spring: warehouse } })
  })
  vi.stubGlobal('fetch', fetcher)
  render(<SupplierPage id="spring" preferredCity="kazan" routeCity={null} cityChange={0} onSave={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Повторить загрузку' }))
  expect(await screen.findByRole('heading', { name: 'Родник' })).toBeTruthy()
  const estimate = await screen.findByText('Уточните стоимость и сроки доставки у поставщика.')
  expect(within(estimate.parentElement!).queryByText('Товар с доставкой')).toBeNull()
})
