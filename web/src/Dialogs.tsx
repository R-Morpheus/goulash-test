import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Check, Copy, ExternalLink, Mail, X } from 'lucide-react'
import { formatDate, rub, supplierName, unitLabel, type Entry, type Offer } from './types'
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

type Term = { label: string; value: (entry: Entry) => string }
const terms: Term[] = [
  { label: 'Цены по объёму', value: ({ offer }) => tiers(offer) },
  { label: 'Фасовка', value: ({ offer }) => pack(offer) },
  { label: 'Доставка', value: ({ supplier }) => supplier?.deliveryScope === 'RU' ? 'Подтверждена по России' : 'Географию доставки нужно уточнить' },
  { label: 'Условия заказа', value: ({ offer }) => offer.orderNote || 'Уточнить у поставщика' },
  { label: 'Индивидуальная цена', value: ({ offer }) => offer.quoteRestriction || 'Условия не указаны' },
  { label: 'Дата прайса', value: ({ offer }) => offer.priceListDate ? formatDate(offer.priceListDate) : 'Поставщик не указал' },
  { label: 'Проверено', value: ({ offer }) => formatDate(offer.checkedAt) },
]

export function OfferDialog({ entry, onClose, onSave }: { entry: Entry; onClose: () => void; onSave?: () => void }) {
  const { offer } = entry
  return (
    <Modal title={supplierName(entry)} subtitle={offer.name} onClose={onClose}>
      <div className="om-body">
        <div className="om-quote">
          <span>{offer.quote ? 'Стоимость ' + offer.quote.quantity + ' ' + unitLabel(offer.quote.unit) : 'Стоимость партии'}</span>
          <strong>{total(offer)}</strong>
          <p>{offer.quote ? rub(offer.quote.unitPriceKopecks) + ' за ' + unitLabel(offer.unit) + ' · без доставки' : offer.quoteReason}</p>
        </div>
        {onSave && <button type="button" className="details-button save-offer-button" onClick={onSave}>Добавить в закупку</button>}
        <section className="om-section"><h3>Контакт поставщика</h3><Contact entry={entry} /></section>
        <section className="om-section">
          <h3>Условия предложения</h3>
          <dl className="om-dl">{terms.map(term => (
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

function priceDifference({ deltaKopecks, offer }: ComparisonEntry) {
  if (deltaKopecks == null) return offer.quote ? 'Нужна вторая цена' : 'Сумму нужно уточнить'
  return (deltaKopecks > 0 ? '+' : '') + rub(deltaKopecks)
}

type ComparisonProps = {
  entries: ComparisonEntry[]
  subtitle?: string
  children?: ReactNode
  onClose: () => void
}

export function CompareDialog({ entries, onClose, subtitle, children }: ComparisonProps) {
  return <Modal title="Сравнение предложений" subtitle={subtitle} wide onClose={onClose}>
    {children ?? <ComparisonTable entries={entries} />}
  </Modal>
}

function ComparisonTable({ entries }: { entries: ComparisonEntry[] }) {
  const [differencesOnly, setDifferencesOnly] = useState(false)
  const hasSavedPrices = entries.some(entry => entry.deltaKopecks !== undefined)
  const rows: { label: string; value: (entry: ComparisonEntry) => string; render?: (entry: ComparisonEntry) => ReactNode }[] = [
    { label: 'Сумма без доставки', value: ({ offer }) => [total(offer), offer.quoteReason].filter(Boolean).join('\n') },
    ...(hasSavedPrices ? [{ label: 'Разница с минимальной суммой', value: priceDifference }] : []),
    { label: 'Почта', value: entry => entry.supplier?.contactEmail ?? '', render: entry => <Contact entry={entry} /> },
    ...terms,
  ]
  const visible = rows.filter(row => !differencesOnly || different(entries.map(row.value)))
  const showSources = !differencesOnly || different(entries.map(e => Array.from(sources(e).keys()).join('\n')))
  return (
    <>
      <div className="om-toolbar">
        {hasSavedPrices && entries.every(entry => entry.deltaKopecks === null) && <p className="om-price-hint">
          Для расчёта разницы нужны цены как минимум двух поставщиков на объём этой закупки.
        </p>}
        <label><input type="checkbox" checked={differencesOnly} onChange={event => setDifferencesOnly(event.target.checked)} />Только различия</label>
      </div>
      <div className="om-table-scroll" role="region" aria-label="Таблица сравнения" tabIndex={0}>
        <table className="om-table" style={{ minWidth: 170 + entries.length * 190 }}>
          <thead><tr>
            <th scope="col">Условия</th>
            {entries.map(entry => <th scope="col" key={entry.offer.id}>
              <strong>{supplierName(entry)}</strong><small>{entry.offer.name}</small>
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
