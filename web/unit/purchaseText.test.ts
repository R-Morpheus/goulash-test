import { describe, expect, it } from 'vitest'
import { contextSummary, requestText } from '../src/purchases/purchaseText'
import { formatDate, ratingLabel, rub, supplierName, supplierReputation, unitLabel } from '../src/offers/model'
import { candidate, offer, supplier } from './fixtures'

const context = { query: 'вода', destination: 'kazan', quantity: 20, unit: 'l' }

describe('supplier enquiries', () => {
  it('uses the saved city and exact quoted product total, excluding freight', () => {
    const quoted = { ...offer, packQuantity: 5, quote: { quantity: 20, unit: 'l' as const, unitPriceKopecks: 3128, totalKopecks: 62560, currency: 'RUB' as const } }
    const text = requestText(context, { ...candidate, offer: quoted })
    expect(contextSummary(context)).toBe('вода · 20 л · Казань')
    expect(text).toContain('на партию 20 л')
    expect(text).toMatch(/625,60\s₽ без доставки/)
    expect(text).toContain('Пункт доставки — Казань')
    expect(text).not.toContain('Какие варианты фасовки')
  })

  it('asks the supplier to confirm price, packing and delivery when those facts are unknown', () => {
    const text = requestText(context, { ...candidate, supplier: { ...supplier, deliveryScope: 'unknown' },
      offer: { ...offer, quoteReason: 'Индивидуальная цена', category: 'bakery-ingredients' } })
    expect(text).toContain('Индивидуальная цена')
    expect(text).toContain('итоговую стоимость')
    expect(text).toContain('варианты фасовки')
    expect(text).toContain('Возможна ли доставка туда')
    expect(text).toContain('документы о качестве')
    expect(text).not.toContain('По опубликованной цене')
  })

  it('requests minimum order and general shipping terms for nationwide searches without quantity', () => {
    const context = { query: 'ваниль', destination: 'RU' }
    const text = requestText(context, { ...candidate, offer: { ...offer, unit: 'pack-50g' } })
    expect(contextSummary(context)).toBe('ваниль · Россия')
    expect(text).toContain('минимальный объём заказа и цену за уп. по 50 г')
    expect(text).toContain('перевозки по России')
    expect(text).not.toContain('варианты фасовки')
    expect(contextSummary({ query: '', destination: '' })).toBe('')
  })
})

it('formats minor units and displays source information even without a supplier record', () => {
  expect(rub(101)).toMatch(/^1,01\s₽$/)
  expect(rub(100)).toMatch(/^1\s₽$/)
  expect(unitLabel('pcs')).toBe('шт.')
  expect(unitLabel('ящик')).toBe('ящик')
  expect(formatDate('не дата')).toBe('Не указана')
  expect(supplierName({ offer, supplier: null })).toBe('catalog.example')
  expect(supplierName({ offer: { ...offer, sourceUrl: '' }, supplier: null })).toBe('spring')
})

it.each([
  [[], 'unrated', 'Нет оценок', null],
  [[5, 5], 'limited', 'Мало отзывов', 5],
  [[1, 1], 'limited', 'Мало отзывов', 1],
  [[5, 5, 4], 'reliable', 'Надёжный', 14 / 3],
  [[4, 5, 4, 5], 'reliable', 'Надёжный', 4.5],
  [[3, 4, 3, 4], 'concerns', 'Есть замечания', 3.5],
  [[4, 4, 3], 'concerns', 'Есть замечания', 11 / 3],
  [[3, 3, 3], 'risk', 'Повышенный риск', 3],
] as const)('uses the number of reviews and unrounded average (%j)', (ratings, level, label, rating) => {
  const reviews = ratings.map(value => ({ author: 'Закупщик', rating: value, text: '' }))
  expect(supplierReputation({ ...supplier, profile: { warehouseCity: 'kazan', warehouseAddress: '', demo: true, dispatchDays: 2, reviews } }))
    .toMatchObject({ level, label, count: ratings.length, rating })
  if (rating === 14 / 3) expect(ratingLabel(rating)).toBe('4,7')
})
