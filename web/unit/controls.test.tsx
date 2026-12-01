import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SelectMenu } from '../src/ui/SelectMenu'
import { OfferDialog } from '../src/offers/OfferDialog'
import { offer, supplier } from './fixtures'

const options = [{ value: 'l', label: 'Литры' }, { value: 'kg', label: 'Килограммы' }, { value: 'pcs', label: 'Штуки' }]
it('keeps the selected option when keyboard browsing is cancelled and commits typeahead on Enter', () => {
  const change = vi.fn()
  render(<SelectMenu label="Единица" value="kg" options={options} onChange={change} />)
  const trigger = screen.getByRole('combobox', { name: 'Единица' })
  fireEvent.keyDown(trigger, { key: 'End' })
  const last = screen.getByRole('option', { name: 'Штуки' })
  expect(trigger.getAttribute('aria-activedescendant')).toBe(last.id)
  expect(screen.getByRole('option', { selected: true }).textContent).toBe('Килограммы')
  fireEvent.keyDown(trigger, { key: 'Escape' })
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(change).not.toHaveBeenCalled()
  fireEvent.keyDown(trigger, { key: 'л' })
  fireEvent.keyDown(trigger, { key: 'Enter' })
  expect(change).toHaveBeenCalledExactlyOnceWith('l')
  expect(document.activeElement).toBe(trigger)
})

it('keeps the dropdown inside its dialog and closes it on an outside pointer', () => {
  render(<dialog open><SelectMenu label="Статус" value="l" options={options} onChange={vi.fn()} /></dialog>)
  fireEvent.click(screen.getByRole('combobox'))
  expect(within(screen.getByRole('dialog')).getByRole('listbox')).toBeTruthy()
  fireEvent.pointerDown(document.body)
  expect(screen.queryByRole('listbox')).toBeNull()
})

it('lets the buyer select and copy an email manually when clipboard access fails', async () => {
  const writeText = vi.fn().mockRejectedValue(new Error('Permission denied'))
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  render(<OfferDialog entry={{ offer, supplier }} onClose={vi.fn()} />)
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByRole('link', { name: supplier.contactEmail }).getAttribute('href')).toBe('mailto:sales@example.com')
  fireEvent.click(within(dialog).getByRole('button', { name: /Скопировать почту/ }))
  const input = await within(dialog).findByRole<HTMLInputElement>('textbox', { name: 'Скопируйте выделенный адрес' })
  expect(writeText).toHaveBeenCalledWith(supplier.contactEmail)
  expect(input.value).toBe(supplier.contactEmail)
  await waitFor(() => {
    expect(document.activeElement).toBe(input)
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, supplier.contactEmail.length])
  })
})

it('keeps the existing city while an input method is composing and when a search has no matches', async () => {
  const { DeliveryLocation } = await import('../src/location/DeliveryLocation')
  const choose = vi.fn()
  render(<DeliveryLocation location={{ city: 'kazan', choose, retry: vi.fn(), status: 'idle', selection: { city: 'kazan', source: 'manual', revision: 1 } }} />)
  const trigger = screen.getByRole('button', { name: 'Место доставки: Казань' })
  fireEvent.click(trigger)
  const input = screen.getByRole('searchbox', { name: 'Поиск города' })
  fireEvent.change(input, { target: { value: 'мск' } })
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  expect(choose).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: 'неизвестный город' } })
  expect(screen.getByText(/Город не найден/)).toBeTruthy()
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(choose).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(screen.queryByRole('searchbox')).toBeNull()
  expect(document.activeElement).toBe(trigger)
})
