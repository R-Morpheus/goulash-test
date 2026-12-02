import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeftRight, ShoppingCart, X } from 'lucide-react'
import { rub, supplierName, type Entry, type SearchContext } from './model'
import { SelectMenu } from '../ui/SelectMenu'
import { Modal } from '../ui/Modal'
import { SavePurchaseDialog } from '../purchases/SavePurchaseDialog'
import { ComparisonScroller } from './ComparisonScroller'
import { RatingLink } from './Reputation'
import { documentSummary } from '../suppliers/SupplierDocuments'
import { Contact, deliveryTerms, rating, reliability, Reputation, sources, Sources, terms, total, type Term } from './offerDetails'
import './dialogs.css'

function different(values: string[]) { return new Set(values).size > 1 }

type ComparisonEntry = Entry & { deltaKopecks?: number | null }

type TableProps = {
  entries: ComparisonEntry[]
  purchaseContext: SearchContext
  currentPurchaseId?: string
  onCurrentPurchaseSaved?: () => void
  alternatives?: Entry[]
  onReplace?: (oldOfferId: string, newEntry: Entry) => void
  onAdd?: (newEntry: Entry) => void
  onRemove?: (offerId: string) => void
  savedOfferIds?: Set<string>
  alternativesMessage?: ReactNode
  onNavigate?: () => void
}

type ComparisonProps = TableProps & {
  subtitle?: string
  children?: ReactNode
  onClose: () => void
}

export function CompareDialog({ onClose, subtitle, children, ...table }: ComparisonProps) {
  return <Modal title="Сравнение предложений" subtitle={subtitle} wide onClose={onClose}>
    {children ?? <ComparisonTable {...table} onNavigate={onClose} />}
  </Modal>
}

export function ComparisonTable({ entries, purchaseContext, currentPurchaseId, onCurrentPurchaseSaved, alternatives = [], onReplace, onAdd, onRemove, savedOfferIds, alternativesMessage, onNavigate }: TableProps) {
  const [saving, setSaving] = useState<Entry | null>(null)
  const [differencesOnly, setDifferencesOnly] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const swapButtons = useRef<(HTMLButtonElement | null)[]>([])
  const removeButtons = useRef<(HTMLButtonElement | null)[]>([])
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

  function removeColumn(index: number) {
    setEditing(null)
    onRemove?.(entries[index].offer.id)
    const nextIndex = Math.min(index, entries.length - 2)
    requestAnimationFrame(() => (removeButtons.current[nextIndex] ?? addButton.current)?.focus())
  }

  type Row = Term & { render?: (entry: Entry) => ReactNode }
  const rows: Row[] = [
    { label: 'Сумма без доставки', value: ({ offer }) => [total(offer), offer.quoteReason].filter(Boolean).join('\n') },
    { label: 'Разница с минимальной суммой', value: delta },
    ...deliveryTerms,
    { label: 'Рейтинг', value: rating, render: ({ supplier }) => supplier ? <RatingLink supplier={supplier} onNavigate={onNavigate} /> : 'Нет оценок' },
    { label: 'Надёжность', value: reliability, render: entry => <Reputation entry={entry} /> },
    { label: 'Документы на товар', value: documentSummary },
    { label: 'Почта', value: entry => entry.supplier?.contactEmail ?? '', render: entry => <Contact entry={entry} /> },
    ...terms,
  ]
  const filterDifferences = differencesOnly && entries.length >= 2
  const visible = rows.filter(row => !filterDifferences || different(entries.map(row.value)))
  const showSources = !filterDifferences || different(entries.map(e => Array.from(sources(e).keys()).join('\n')))
  return (
    <>
      <div className="om-toolbar">
        <span className="om-count" aria-live="polite">Поставщиков в сравнении · {entries.length} из 10</span>
        {onAdd && entries.length < 10 && (available.length > 0 || alternativesMessage) && <button type="button" ref={addButton}
          className="om-swap" aria-expanded={adding} onClick={() => setEditing(adding ? null : entries.length)}>Добавить поставщика</button>}
        <label><input type="checkbox" disabled={entries.length < 2} checked={filterDifferences} onChange={event => setDifferencesOnly(event.target.checked)} />Только различия</label>
      </div>
      {entries.length === 1 && <p className="om-price-hint">Добавьте второго поставщика, чтобы сравнить условия.</p>}
      {entries.length >= 2 && minTotal === null && <p className="om-price-hint">Для расчёта разницы нужны цены как минимум двух поставщиков на объём этой закупки.</p>}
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
      {entries.length === 0 ? <div className="om-comparison-empty">
        <h3>Сравнение пусто</h3>
        <p>Отметьте товары в каталоге или верните колонку через «Добавить поставщика».</p>
        <a className="compare-button" href="#catalog" onClick={onNavigate}>Перейти в каталог</a>
      </div> : <ComparisonScroller>
        <table className="om-table" style={{ minWidth: 170 + entries.length * 205 }}>
          <thead><tr>
            <th scope="col">Условия</th>
            {entries.map((entry, index) => <th scope="col" key={entry.offer.id}>
              <div className="om-column-title">
                {entry.supplier?.profile?.demo && <span className="om-demo-tag">Демо</span>}
                <strong><a className="om-name-link" href={'#supplier/' + encodeURIComponent(entry.offer.supplierId)} onClick={onNavigate}>{supplierName(entry)}</a></strong>
                {onRemove && <button type="button" className="om-remove" title="Убрать из сравнения"
                  data-tour={index === 0 ? 'comparison-supplier' : undefined}
                  aria-label={'Убрать из сравнения: ' + supplierName(entry)}
                  ref={button => { removeButtons.current[index] = button }}
                  onClick={() => removeColumn(index)}><X size={16} aria-hidden /></button>}
              </div>
              <small>{entry.offer.name}</small>
              {savedOfferIds && <small className="om-origin">{savedOfferIds.has(entry.offer.id) ? 'Сохранено в закупке' : 'Текущий каталог'}</small>}
              <div className="om-column-actions">
                <button type="button" className="om-swap om-purchase" aria-label={'В закупку: ' + supplierName(entry)}
                  onClick={() => setSaving(entry)}><ShoppingCart size={15} aria-hidden />В закупку</button>
                {onReplace && (available.length > 0 || alternativesMessage) && <button type="button" className="om-swap"
                  ref={button => { swapButtons.current[index] = button }}
                  aria-label={'Заменить ' + supplierName(entry)} aria-expanded={editing === index}
                  onClick={() => setEditing(editing === index ? null : index)}><ArrowLeftRight size={14} aria-hidden />Заменить</button>}
              </div>
            </th>)}
          </tr></thead>
          <tbody>
            {visible.map(row => <tr key={row.label}>
              <th scope="row" data-tour={row.label === 'Сумма без доставки' ? 'comparison-terms' : undefined}>{row.label}</th>
              {entries.map(entry => <td key={entry.offer.id}>{row.render ? row.render(entry) : row.value(entry)}</td>)}
            </tr>)}
            {showSources && <tr><th scope="row">Источники</th>{entries.map(entry => <td key={entry.offer.id}><Sources entry={entry} /></td>)}</tr>}
            {!visible.length && !showSources && <tr><td colSpan={entries.length + 1}>У выбранных предложений совпадают все условия.</td></tr>}
          </tbody>
        </table>
      </ComparisonScroller>}
      {saving && <SavePurchaseDialog entry={saving} context={purchaseContext} returnLabel="Продолжить сравнение"
        currentPurchaseId={currentPurchaseId} alreadyInCurrent={savedOfferIds?.has(saving.offer.id)}
        onAdded={id => { if (id === currentPurchaseId) onCurrentPurchaseSaved?.() }}
        onClose={() => setSaving(null)} onOpen={id => {
          setSaving(null)
          onNavigate?.()
          window.location.hash = 'purchases/' + encodeURIComponent(id)
        }} />}
    </>
  )
}
