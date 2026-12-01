import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Purchases } from '../src/purchases/Purchases'
import { candidate, offer, supplier } from './fixtures'
import type { PurchaseDetail } from '../src/purchases/purchaseApi'

const purchase: PurchaseDetail = {
  id: 'order', name: 'На склад', query: 'вода', destination: 'kazan', quantity: 20, unit: 'l', candidateCount: 1,
  createdAt: offer.checkedAt, updatedAt: offer.checkedAt, candidates: [candidate],
}

it('loads the newer server revision on conflict, then edits against that revision', async () => {
  const latest = { ...candidate, note: 'Доставка до четверга', status: 'awaiting_quote', version: 3 }
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ items: [purchase] })).mockResolvedValueOnce(Response.json(purchase))
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ ...purchase, candidates: [latest] }))
    .mockResolvedValueOnce(Response.json({ ...latest, note: 'Обновлённая договорённость', version: 4 }))
  vi.stubGlobal('fetch', fetcher)
  render(<Purchases id="order" onOpen={vi.fn()} />)
  const card = within(await screen.findByRole('article', { name: supplier.name }))
  const note = card.getByLabelText<HTMLTextAreaElement>('Заметка')
  fireEvent.change(note, { target: { value: 'Свой черновик' } })
  fireEvent.click(card.getByRole('button', { name: 'Сохранить изменения' }))
  const conflict = await card.findByRole('alert')
  expect(conflict.textContent).toContain(latest.note)
  expect(note.value).toBe('Свой черновик')
  fireEvent.click(within(conflict).getByRole('button', { name: 'Загрузить сохранённое' }))
  expect(note.value).toBe(latest.note)
  expect(card.getByRole('combobox').textContent).toContain('Ждём КП')
  expect(card.getByRole<HTMLButtonElement>('button', { name: 'Сохранить изменения' }).disabled).toBe(true)
  fireEvent.change(note, { target: { value: 'Обновлённая договорённость' } })
  fireEvent.click(card.getByRole('button', { name: 'Сохранить изменения' }))
  await card.findByText('Изменения сохранены')
  expect(JSON.parse(String(fetcher.mock.lastCall?.[1]?.body))).toEqual({ version: 3, note: 'Обновлённая договорённость' })
})

it('retains the candidate on a failed removal and updates the empty state after retry', async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ items: [purchase] })).mockResolvedValueOnce(Response.json(purchase))
    .mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetcher)
  render(<Purchases id="order" onOpen={vi.fn()} />)
  const card = await screen.findByRole('article')
  fireEvent.click(within(card).getByRole('button', { name: 'Убрать поставщика' }))
  const confirmation = within(screen.getByRole('dialog', { name: 'Убрать поставщика?' }))
  const remove = confirmation.getByRole('button', { name: 'Убрать поставщика' })
  fireEvent.click(remove)
  await confirmation.findByRole('alert')
  expect(card.isConnected).toBe(true)
  fireEvent.click(remove)
  await screen.findByRole('heading', { name: 'В закупке пока нет поставщиков' })
  expect(card.isConnected).toBe(false)
})

it('keeps saved comparisons usable when looking up replacement suppliers fails', async () => {
  const second = { ...candidate, supplier: { ...supplier, name: 'Второй склад', id: 'warehouse' }, offer: { ...offer, id: 'milk', supplierId: 'warehouse' } }
  const candidates = [candidate, second]
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ items: [purchase] }))
    .mockResolvedValueOnce(Response.json({ ...purchase, candidateCount: 2, candidates }))
    .mockResolvedValueOnce(Response.json({ items: candidates }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ items: [], suppliers: {} }))
  vi.stubGlobal('fetch', fetcher)
  render(<Purchases id="order" onOpen={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Сравнить поставщиков' }))
  const comparison = within(await screen.findByRole('dialog'))
  await comparison.findByRole('columnheader', { name: /Второй склад/ })
  fireEvent.click(await comparison.findByRole('button', { name: 'Заменить Родник' }))
  fireEvent.click(await comparison.findByRole('button', { name: 'Повторить поиск' }))
  await comparison.findByText('Других поставщиков для замены нет.')
  expect(comparison.getByRole('table')).toBeTruthy()
  fireEvent.click(comparison.getByRole('checkbox', { name: 'Только различия' }))
  expect(comparison.getByText('У выбранных предложений совпадают все условия.')).toBeTruthy()
})
