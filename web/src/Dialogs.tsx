import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowLeftRight, Check, Copy, ExternalLink, Mail, Store, X } from 'lucide-react'
import { cityLabel, formatDate, rub, supplierName, supplierReputation, unitLabel, type Entry, type Offer } from './types'
import { SelectMenu } from './SelectMenu'
import './dialogs.css'

type ModalProps = {
  title: string
  subtitle?: string
  wide?: boolean
  onClose: () => void
  children: ReactNode
}

export function Modal({ title, subtitle, wide, onClose, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const opener = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.showModal()
    return () => {
      dialog.close()
      document.body.style.overflow = previousOverflow
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'offer-modal offer-modal--wide' : 'offer-modal'}
      aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <div className="om-panel">
        <header className="om-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="om-close" onClick={onClose} aria-label="Закрыть окно" autoFocus>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

function Contact({ entry }: { entry: Entry }) {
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

function sources(entry: Entry) {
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

function Sources({ entry }: { entry: Entry }) {
  if (entry.supplier?.profile?.demo) return <span className="om-muted">Демонстрационные данные</span>
  return <div className="om-sources">{Array.from(sources(entry), ([url, label]) => (
    <a key={url} href={url} target="_blank" rel="noopener noreferrer">{label}<ExternalLink size={14} aria-hidden="true" /></a>
  ))}</div>
}

function pack(offer: Offer) {
  if (offer.unit === 'pack-50g' && !offer.packQuantity) return 'Упаковка 50 г'
  return offer.packQuantity ? offer.packQuantity + ' ' + unitLabel(offer.unit) : 'Фасовку нужно уточнить'
}

function total(offer: Offer) {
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

function rating({ supplier }: Entry) {
  const { rating, count } = supplierReputation(supplier)
  return rating === null ? 'Нет оценок' : rating.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' / 5 · отзывов ' + count
}

function reliability(entry: Entry) {
  const { label, summary } = supplierReputation(entry.supplier)
  return [label, summary].filter(Boolean).join(' · ')
}

function Reputation({ entry }: { entry: Entry }) {
  const { label, summary } = supplierReputation(entry.supplier)
  return <details className="om-reputation"><summary>{label}</summary><p>{summary}</p></details>
}

type Term = { label: string; value: (entry: Entry) => string }
const terms: Term[] = [
  { label: 'Цены по объёму', value: ({ offer }) => tiers(offer) },
  { label: 'Фасовка', value: ({ offer }) => pack(offer) },
  { label: 'Доставка', value: ({ supplier }) => supplier?.deliveryScope === 'RU'
    ? (supplier.profile?.demo ? 'По России · демо' : 'Подтверждена по России') : 'Географию доставки нужно уточнить' },
  { label: 'Условия заказа', value: ({ offer }) => offer.orderNote || 'Уточнить у поставщика' },
  { label: 'Индивидуальная цена', value: ({ offer }) => offer.quoteRestriction || 'Условия не указаны' },
  { label: 'Дата прайса', value: ({ offer }) => offer.priceListDate ? formatDate(offer.priceListDate) : 'Поставщик не указал' },
  { label: 'Проверено', value: ({ offer }) => formatDate(offer.checkedAt) },
]

const deliveryTerms: Term[] = [
  { label: 'Склад', value: warehouse },
  { label: 'Доставка до города', value: freight },
  { label: 'Срок доставки', value: deliveryTime },
  { label: 'Сумма с доставкой', value: deliveredTotal },
]

export function OfferDialog({ entry, onClose, onSave }: { entry: Entry; onClose: () => void; onSave?: () => void }) {
  const { offer } = entry
  return (
    <Modal title={supplierName(entry)} subtitle={offer.name + (entry.supplier?.profile?.demo ? ' · Демо' : '')} onClose={onClose}>
      <div className="om-body om-offer-body">
        <div className="om-price-group">
          <div className="om-quote">
            <span>{offer.quote ? 'Стоимость ' + offer.quote.quantity + ' ' + unitLabel(offer.quote.unit) : 'Стоимость партии'}</span>
            <strong>{total(offer)}</strong>
            <p>{offer.quote ? rub(offer.quote.unitPriceKopecks) + ' за ' + unitLabel(offer.unit) + ' · без доставки' : offer.quoteReason}</p>
          </div>
          {onSave && <button type="button" className="details-button save-offer-button" onClick={onSave}>Добавить в закупку</button>}
        </div>
        <section className="om-section"><h3>Поставщик</h3>
          <a className="details-button om-profile-button" href={'#supplier/' + encodeURIComponent(offer.supplierId)} onClick={onClose}>
            <Store size={17} aria-hidden />Профиль и ассортимент
          </a>
          <Contact entry={entry} />
        </section>
        <section className="om-section">
          <h3>Условия предложения</h3>
          <dl className="om-dl">{[...deliveryTerms, ...terms].map(term => (
            <div key={term.label}><dt>{term.label}</dt><dd>{term.value(entry)}</dd></div>
          ))}</dl>
        </section>
        <section className="om-section"><h3>Источники</h3><Sources entry={entry} /></section>
      </div>
    </Modal>
  )
}

function different(values: string[]) { return new Set(values).size > 1 }

type ComparisonEntry = Entry & { deltaKopecks?: number | null }

type ComparisonProps = {
  entries: ComparisonEntry[]
  alternatives?: Entry[]
  onReplace?: (oldOfferId: string, newEntry: Entry) => void
  onAdd?: (newEntry: Entry) => void
  savedOfferIds?: Set<string>
  alternativesMessage?: ReactNode
  subtitle?: string
  children?: ReactNode
  onClose: () => void
}

export function CompareDialog({ onClose, subtitle, children, ...table }: ComparisonProps) {
  return <Modal title="Сравнение предложений" subtitle={subtitle} wide onClose={onClose}>
    {children ?? <ComparisonTable {...table} onClose={onClose} />}
  </Modal>
}

function ComparisonTable({ entries, alternatives = [], onReplace, onAdd, savedOfferIds, alternativesMessage, onClose }: ComparisonProps) {
  const [differencesOnly, setDifferencesOnly] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const swapButtons = useRef<(HTMLButtonElement | null)[]>([])
  const selector = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const adding = editing === entries.length
  const selectedSuppliers = new Set(entries.map(entry => entry.offer.supplierId))
  const available = alternatives.filter(entry => !selectedSuppliers.has(entry.offer.supplierId))
  const totals = entries.flatMap(entry => entry.offer.quote ? [entry.offer.quote.totalKopecks] : [])
  const minTotal = totals.length > 1 ? Math.min(...totals) : null
  function delta(entry: Entry) {
    if (!entry.offer.quote) return 'Сумму нужно уточнить'
    if (minTotal === null) return 'Нужна вторая цена'
    const amount = entry.offer.quote.totalKopecks - minTotal
    return (amount ? '+' : '') + rub(amount)
  }
  useEffect(() => {
    if (editing !== null) selector.current?.querySelector<HTMLButtonElement>('[role="combobox"]')?.focus()
  }, [editing])

  function finishSwap() {
    const position = editing
    setEditing(null)
    if (position !== null) requestAnimationFrame(() => (swapButtons.current[position] ?? addButton.current)?.focus({ preventScroll: true }))
  }

  type Row = Term & { render?: (entry: Entry) => ReactNode }
  const rows: Row[] = [
    { label: 'Сумма без доставки', value: ({ offer }) => [total(offer), offer.quoteReason].filter(Boolean).join('\n') },
    { label: 'Разница с минимальной суммой', value: delta },
    ...deliveryTerms,
    { label: 'Рейтинг', value: rating },
    { label: 'Надёжность', value: reliability, render: entry => <Reputation entry={entry} /> },
    { label: 'Почта', value: entry => entry.supplier?.contactEmail ?? '', render: entry => <Contact entry={entry} /> },
    ...terms,
  ]
  const visible = rows.filter(row => !differencesOnly || different(entries.map(row.value)))
  const showSources = !differencesOnly || different(entries.map(e => Array.from(sources(e).keys()).join('\n')))
  return (
    <>
      <div className="om-toolbar">
        <span className="om-count">Поставщиков в сравнении · {entries.length} из 10</span>
        {onAdd && entries.length < 10 && (available.length > 0 || alternativesMessage) && <button type="button" ref={addButton}
          className="om-swap" aria-expanded={adding} onClick={() => setEditing(adding ? null : entries.length)}>Добавить поставщика</button>}
        <label><input type="checkbox" checked={differencesOnly} onChange={event => setDifferencesOnly(event.target.checked)} />Только различия</label>
      </div>
      {minTotal === null && <p className="om-price-hint">Для расчёта разницы нужны цены как минимум двух поставщиков на объём этой закупки.</p>}
      {editing !== null && (entries[editing] || adding) && <div ref={selector} className="om-swap-panel">
        <div><strong>{adding ? 'Добавить поставщика в сравнение' : 'Заменить «' + supplierName(entries[editing]) + '»'}</strong>
          <button type="button" className="om-swap-cancel" onClick={finishSwap}>Отмена</button></div>
        {available.length > 0 && <SelectMenu label="Новый поставщик" value=""
          options={[{ value: '', label: 'Выберите предложение' }, ...available.map(entry => ({
            value: entry.offer.id,
            label: supplierName(entry) + ' · ' + entry.offer.name + (savedOfferIds ? (savedOfferIds.has(entry.offer.id) ? ' · Из закупки' : ' · Текущий каталог') : ''),
          }))]} onChange={id => {
            const next = available.find(item => item.offer.id === id)
            if (!next) return
            if (adding) onAdd?.(next)
            else onReplace?.(entries[editing].offer.id, next)
            finishSwap()
          }} />}
        {alternativesMessage}
        {!available.length && !alternativesMessage && <p>Других поставщиков для замены нет.</p>}
      </div>}
      <div className="om-table-scroll" role="region" aria-label="Таблица сравнения" tabIndex={0}>
        <table className="om-table" style={{ minWidth: 170 + entries.length * 205 }}>
          <thead><tr>
            <th scope="col">Условия</th>
            {entries.map((entry, index) => <th scope="col" key={entry.offer.id}>
              {entry.supplier?.profile?.demo && <span className="om-demo-tag">Демо</span>}
              <strong><a className="om-name-link" href={'#supplier/' + encodeURIComponent(entry.offer.supplierId)} onClick={onClose}>{supplierName(entry)}</a></strong>
              <small>{entry.offer.name}</small>
              {savedOfferIds && <small className="om-origin">{savedOfferIds.has(entry.offer.id) ? 'Сохранено в закупке' : 'Текущий каталог'}</small>}
              {onReplace && (available.length > 0 || alternativesMessage) && <button type="button" className="om-swap"
                ref={button => { swapButtons.current[index] = button }}
                aria-label={'Заменить ' + supplierName(entry)} aria-expanded={editing === index}
                onClick={() => setEditing(editing === index ? null : index)}><ArrowLeftRight size={14} aria-hidden />Заменить</button>}
            </th>)}
          </tr></thead>
          <tbody>
            {visible.map(row => <tr key={row.label}>
              <th scope="row">{row.label}</th>
              {entries.map(entry => <td key={entry.offer.id}>{row.render ? row.render(entry) : row.value(entry)}</td>)}
            </tr>)}
            {showSources && <tr><th scope="row">Источники</th>{entries.map(entry => <td key={entry.offer.id}><Sources entry={entry} /></td>)}</tr>}
            {!visible.length && !showSources && <tr><td colSpan={entries.length + 1}>У выбранных предложений совпадают все условия.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}
