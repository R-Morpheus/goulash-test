import { useEffect, useRef, useState } from 'react'
import { Check, Copy, ExternalLink, Mail } from 'lucide-react'
import { ReputationBadge } from './Reputation'
import { cityLabel } from '../location/destinations'
import { formatDate, rub, supplierReputation, unitLabel, type Entry, type Offer } from './model'

export function Contact({ entry }: { entry: Entry }) {
  const email = entry.supplier?.contactEmail?.trim()
  const [copyState, setCopyState] = useState<'idle' | 'done' | 'manual'>('idle')
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (copyState === 'manual') {
      field.current?.focus()
      field.current?.select()
    }
  }, [copyState])
  if (entry.supplier?.profile?.demo) return <span className="om-muted">Демонстрационный поставщик</span>
  if (!email) return <span className="om-muted">Почту можно уточнить на сайте поставщика.</span>

  async function copyEmail() {
    if (!email) return
    try {
      await navigator.clipboard.writeText(email)
      setCopyState('done')
    } catch {
      setCopyState('manual')
      field.current?.select()
    }
  }
  return (
    <div className="om-contact">
      <a href={'mailto:' + encodeURIComponent(email).replace('%40', '@')}>
        <Mail size={16} aria-hidden="true" /><span>{email}</span>
      </a>
      <button type="button" className="om-copy" onClick={copyEmail} aria-label={'Скопировать почту ' + email}>
        {copyState === 'done' ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
        {copyState === 'done' ? 'Скопировано' : 'Скопировать'}
      </button>
      <span className="om-live" role="status">{copyState === 'done' ? 'Адрес скопирован' : ''}</span>
      {copyState === 'manual' && <label className="om-manual">Скопируйте выделенный адрес
        <input ref={field} readOnly value={email} onFocus={event => event.target.select()} />
      </label>}
    </div>
  )
}

export function sources(entry: Entry) {
  const result = new Map<string, string>()
  function add(url: string | undefined, label: string) {
    if (url && /^https?:\/\//i.test(url) && !result.has(url)) result.set(url, label)
  }
  add(entry.offer.sourceUrl, 'Источник цены')
  for (const [index, url] of (entry.offer.termsUrls ?? []).entries()) {
    let label = 'Условия поставщика'
    if (url.includes('dostavka')) label = 'Оплата и доставка'
    else if (url.includes('skidok')) label = 'Оптовые условия'
    else if (url.includes('/specii/')) label = 'Карточка товара'
    else if ((entry.offer.termsUrls?.length ?? 0) > 1) label += ' ' + (index + 1)
    add(url, label)
  }
  add(entry.supplier?.sourceUrl, 'Источник сведений о поставщике')
  add(entry.supplier?.website, 'Сайт поставщика')
  return result
}

export function Sources({ entry }: { entry: Entry }) {
  if (entry.supplier?.profile?.demo) return <span className="om-muted">Демонстрационные данные</span>
  return <div className="om-sources">{Array.from(sources(entry), ([url, label]) => (
    <a key={url} href={url} target="_blank" rel="noopener noreferrer">{label}<ExternalLink size={14} aria-hidden="true" /></a>
  ))}</div>
}

function pack(offer: Offer) {
  if (offer.unit === 'pack-50g' && !offer.packQuantity) return 'Упаковка 50 г'
  return offer.packQuantity ? offer.packQuantity + ' ' + unitLabel(offer.unit) : 'Фасовку нужно уточнить'
}

export function total(offer: Offer) {
  if (offer.quote) return rub(offer.quote.totalKopecks)
  return offer.quoteReason ? 'Требует уточнения' : 'Укажите объём'
}

function tiers(offer: Offer) {
  if (!offer.prices.length) return 'Цена по запросу'
  return offer.prices.map(price => (
    'От ' + price.minQuantity + ' ' + unitLabel(offer.unit) + ' — ' + rub(price.unitPriceKopecks) + ' за ' + unitLabel(offer.unit)
  )).join('\n')
}

function warehouse({ supplier }: Entry) {
  const profile = supplier?.profile
  return profile?.warehouseCity
    ? [cityLabel(profile.warehouseCity), profile.warehouseAddress].filter(Boolean).join(', ')
    : 'Склад не указан'
}

function freight({ offer, supplier }: Entry) {
  if (offer.delivery) return '≈ ' + rub(offer.delivery.costKopecks) + ' · ' + cityLabel(offer.delivery.toCity)
    + (offer.delivery.distanceKm != null ? ' · ' + offer.delivery.distanceKm.toLocaleString('ru-RU') + ' км по прямой' : '')
  return supplier?.profile?.warehouseCity ? 'Для оценки нужны город и объём в единицах товара' : 'Запросить тариф'
}

function deliveryTime({ offer }: Entry) {
  const estimate = offer.delivery
  if (!estimate) return 'Уточнить срок'
  const range = estimate.minDays === estimate.maxDays ? String(estimate.minDays) : estimate.minDays + '–' + estimate.maxDays
  return '≈ ' + range + ' дн.'
}

function deliveredTotal({ offer }: Entry) {
  const amount = offer.delivery?.totalWithDeliveryKopecks
  return amount == null ? 'Требует уточнения' : '≈ ' + rub(amount)
}

export function rating({ supplier }: Entry) {
  const { rating, count } = supplierReputation(supplier)
  return rating === null ? 'Нет оценок' : rating.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' / 5 · отзывов ' + count
}

export function reliability(entry: Entry) {
  const { label, summary } = supplierReputation(entry.supplier)
  return [label, summary].filter(Boolean).join(' · ')
}

export function Reputation({ entry }: { entry: Entry }) {
  const score = supplierReputation(entry.supplier)
  return <details className="om-reputation">
    <summary><ReputationBadge score={score} inComparison /></summary>
    <p>{score.summary}</p>
  </details>
}

export type Term = { label: string; value: (entry: Entry) => string }
export const terms: Term[] = [
  { label: 'Цены по объёму', value: ({ offer }) => tiers(offer) },
  { label: 'Фасовка', value: ({ offer }) => pack(offer) },
  { label: 'Доставка', value: ({ supplier }) => supplier?.deliveryScope === 'RU'
    ? (supplier.profile?.demo ? 'По России · демо' : 'Подтверждена по России') : 'Географию доставки нужно уточнить' },
  { label: 'Условия заказа', value: ({ offer }) => offer.orderNote || 'Уточнить у поставщика' },
  { label: 'Индивидуальная цена', value: ({ offer }) => offer.quoteRestriction || 'Условия не указаны' },
  { label: 'Дата прайса', value: ({ offer }) => offer.priceListDate ? formatDate(offer.priceListDate) : 'Поставщик не указал' },
  { label: 'Проверено', value: ({ offer }) => formatDate(offer.checkedAt) },
]

export const deliveryTerms: Term[] = [
  { label: 'Склад', value: warehouse },
  { label: 'Доставка до города', value: freight },
  { label: 'Срок доставки', value: deliveryTime },
  { label: 'Сумма с доставкой', value: deliveredTotal },
]
