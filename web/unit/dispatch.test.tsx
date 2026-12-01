import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Purchases } from '../src/purchases/Purchases'
import { candidate, offer, supplier } from './fixtures'
import type { DispatchJob, PurchaseDetail } from '../src/purchases/purchaseApi'

const second = { ...candidate, supplier: { ...supplier, name: 'Второй склад', id: 'warehouse' }, offer: { ...offer, id: 'milk', supplierId: 'warehouse' } }
const purchase: PurchaseDetail = {
  id: 'order', name: 'На склад', query: 'вода', destination: 'kazan', quantity: 20, unit: 'l', candidateCount: 2,
  createdAt: offer.checkedAt, updatedAt: offer.checkedAt, candidates: [candidate, second],
}
const text = 'Просим подтвердить объём и условия самовывоза.'
const queued: DispatchJob = { id: 'job', supplierId: supplier.id, text, status: 'queued', queuedAt: offer.checkedAt }

it('submits the edited snapshot once for the purchase and follows it through processing', async () => {
  let accept!: (result: Response) => void
  const posted = new Promise<Response>(resolve => { accept = resolve })
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ items: [purchase] })).mockResolvedValueOnce(Response.json(purchase))
    .mockReturnValueOnce(posted).mockResolvedValueOnce(Response.json({ job: { ...queued, status: 'processing' } }))
    .mockResolvedValueOnce(Response.json({ job: { ...queued, status: 'completed' } }))
  vi.stubGlobal('fetch', fetcher)
  render(<Purchases id="order" onOpen={vi.fn()} />)
  const card = within(await screen.findByRole('article', { name: supplier.name }))
  const other = within(screen.getByRole('article', { name: 'Второй склад' }))
  fireEvent.click(card.getByRole('button', { name: 'Подготовить запрос' }))
  fireEvent.click(other.getByRole('button', { name: 'Подготовить запрос' }))
  const field = card.getByLabelText<HTMLTextAreaElement>('Текст запроса')
  const send = card.getByRole<HTMLButtonElement>('button', { name: 'Отправить' })
  fireEvent.change(field, { target: { value: '  ' } })
  expect(send.disabled).toBe(true)
  fireEvent.change(field, { target: { value: text } })
  fireEvent.click(send)
  expect(other.getByRole<HTMLButtonElement>('button', { name: 'Отправить' }).disabled).toBe(true)
  fireEvent.click(send)
  const posts = fetcher.mock.calls.filter(([, options]) => options?.method === 'POST')
  expect(posts).toHaveLength(1)
  expect(posts[0][0]).toBe('/api/v1/purchases/order/dispatch')
  expect(JSON.parse(String(posts[0][1]?.body))).toEqual({ supplierId: supplier.id, text })
  await act(async () => accept(Response.json({ job: queued }, { status: 202 })))
  const banner = within(await screen.findByRole('region', { name: 'Демоотправка закупки' }))
  await banner.findByText('В обработке')
  await banner.findByText('Обработка завершена', {}, { timeout: 3500 })
  expect(field.readOnly).toBe(true)
  expect(other.getByRole<HTMLButtonElement>('button', { name: 'Закупка уже отправлена' }).disabled).toBe(true)
  expect(card.getByRole<HTMLButtonElement>('button', { name: 'Скопировать запрос' }).disabled).toBe(false)
})

it('recovers the stored job and recipient when the send response was lost', async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ items: [purchase] })).mockResolvedValueOnce(Response.json(purchase))
    .mockRejectedValueOnce(new TypeError('Connection reset')).mockResolvedValueOnce(Response.json({ job: { ...queued, status: 'completed' } }))
  vi.stubGlobal('fetch', fetcher)
  render(<Purchases id="order" onOpen={vi.fn()} />)
  const other = within(await screen.findByRole('article', { name: 'Второй склад' }))
  fireEvent.click(other.getByRole('button', { name: 'Подготовить запрос' }))
  fireEvent.click(other.getByRole('button', { name: 'Отправить' }))
  const banner = within(await screen.findByRole('region', { name: 'Демоотправка закупки' }))
  await banner.findByText('Поставщик · ' + supplier.name)
  expect(other.queryByRole('alert')).toBeNull()
  const first = within(screen.getByRole('article', { name: supplier.name }))
  fireEvent.click(first.getByRole('button', { name: 'Подготовить запрос' }))
  expect(first.getByLabelText<HTMLTextAreaElement>('Текст запроса').value).toBe(text)
})

it('displays the saved status after reopening and can retry a failed snapshot read', async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ items: [purchase] })).mockResolvedValueOnce(Response.json({ ...purchase, dispatchStatus: 'completed' }))
    .mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(Response.json({ job: { ...queued, status: 'completed' } }))
  vi.stubGlobal('fetch', fetcher)
  render(<Purchases id="order" onOpen={vi.fn()} />)
  const banner = within(await screen.findByRole('region', { name: 'Демоотправка закупки' }))
  expect(banner.getByText('Обработка завершена')).toBeTruthy()
  fireEvent.click(await banner.findByRole('button', { name: 'Проверить статус' }))
  await banner.findByText('Поставщик · ' + supplier.name)
  expect(banner.queryByRole('button', { name: 'Проверить статус' })).toBeNull()
  expect(fetcher.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false)
})
