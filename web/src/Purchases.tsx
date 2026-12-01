import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronRight, Columns3, FolderOpen, LoaderCircle, Send, Trash2 } from 'lucide-react'
import { CompareDialog, Modal } from './Dialogs'
import { searchCatalog } from './api'
import { CandidateEditor } from './PurchaseCandidate'
import {
  addCandidate, createPurchase, errorText, getPurchase, getPurchaseComparison, listPurchases, removeCandidate, removePurchase,
  type Candidate, type PurchaseContext, type PurchaseDetail,
} from './purchaseApi'
import { dispatchLabel, usePurchaseDispatch } from './purchaseDispatch'
import { contextSummary } from './purchaseText'
import { clearRecentSearches, recentSearches } from './recentSearches'
import { cityLabel, formatDate, supplierName, unitLabel, type Entry } from './types'
import './purchases.css'

function useLoad<T>(loader: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    setError('')
    loader().then(result => {
      if (current) setData(result)
    }).catch(cause => {
      if (current) setError(errorText(cause))
    })
    return () => { current = false }
  }, [loader, attempt])
  return { data, setData, error, retry: () => setAttempt(n => n + 1) }
}

function Loading({ error, retry }: { error: string; retry: () => void }) {
  if (error) return <div className="pu-load"><p role="alert">{error}</p><button className="pu-btn" onClick={retry}>Повторить загрузку</button></div>
  return <p className="pu-muted" role="status">Загружаем закупки…</p>
}

function clientUUID() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

export function SavePurchaseDialog({ entry, context, onClose, onOpen }: {
  entry: Entry; context: PurchaseContext; onClose: () => void; onOpen: (id: string) => void
}) {
  const { data: purchases, error: loadError, retry } = useLoad(listPurchases)
  const summary = contextSummary(context) || entry.offer.name
  const [name, setName] = useState(summary.slice(0, 120))
  const [target, setTarget] = useState('new')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<{ id: string; name: string } | null>(null)
  const requestId = useRef<{ name: string; id: string } | null>(null)
  const openButton = useRef<HTMLButtonElement>(null)
  const selected = purchases?.find(item => item.id === target)
  useEffect(() => { if (saved) openButton.current?.focus() }, [saved])

  function chooseTarget(id: string) {
    setTarget(id)
    setError('')
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || !purchases) return
    setError('')
    setBusy(true)
    try {
      if (target === 'new') {
        const title = name.trim()
        if (!title) { setError('Введите название закупки.'); return }
        if (requestId.current?.name !== title) requestId.current = { id: clientUUID(), name: title }
        const purchase = await createPurchase({ ...context, name: title, id: requestId.current.id, offerId: entry.offer.id })
        setSaved({ id: purchase.id, name: purchase.name })
      } else if (selected) {
        await addCandidate(selected.id, entry.offer.supplierId, entry.offer.id)
        setSaved({ id: selected.id, name: selected.name })
      }
    } catch (cause) {
      setError(errorText(cause))
    } finally { setBusy(false) }
  }
  return <Modal title="Сохранить в закупку" subtitle={supplierName(entry) + ' · ' + entry.offer.name} onClose={() => { if (!busy) onClose() }}>
    <div className="om-body pu-dialog-body">
      {saved ? <>
        <div className="pu-saved" role="status"><Check size={19} aria-hidden />Предложение сохранено</div>
        <p>Закупка «{saved.name}»</p>
        <div className="pu-actions">
          <button ref={openButton} className="pu-btn pu-primary" onClick={() => onOpen(saved.id)}>Открыть закупку<ArrowRight size={16} aria-hidden /></button>
          <button className="pu-btn" onClick={onClose}>Продолжить поиск</button>
        </div>
      </> : !purchases ? <Loading error={loadError} retry={retry} /> : <form onSubmit={save} className="pu-form">
        {purchases.length > 0 && <fieldset className="pu-destinations" disabled={busy}>
          <legend>Куда сохранить</legend>
          <div className="pu-destination-list">
            <label className="pu-destination">
              <input type="radio" name="destination" value="new" checked={target === 'new'} onChange={() => chooseTarget('new')} />
              <strong>Создать новую закупку</strong>
            </label>
            {purchases.map(item => <label className="pu-destination" key={item.id}>
              <input type="radio" name="destination" value={item.id} checked={target === item.id}
                aria-labelledby={'purchase-name-' + item.id} aria-describedby={'purchase-details-' + item.id}
                onChange={() => chooseTarget(item.id)} />
              <span><strong id={'purchase-name-' + item.id}>{item.name}</strong>
                <small id={'purchase-details-' + item.id}>{[contextSummary(item), candidateCount(item.candidateCount)].filter(Boolean).join(' · ')}</small></span>
            </label>)}
          </div>
        </fieldset>}
        {target === 'new' && <>
          <label className="pu-field">Название новой закупки
            <input required maxLength={120} value={name} onChange={event => setName(event.target.value)} disabled={busy} />
          </label>
          <p className="pu-context">Параметры закупки · {summary}</p>
        </>}
        {selected && <p className="pu-context">Если поставщик уже есть в этой закупке, предложение обновится. Заметка и статус сохранятся.</p>}
        {error && <p className="pu-error" role="alert">{error}</p>}
        <div className="pu-actions"><button className="pu-btn pu-primary" disabled={busy || (target === 'new' && !name.trim())}>{busy ? 'Сохраняем…' : target === 'new' ? 'Создать и добавить' : 'Добавить в закупку'}</button>
          <button type="button" className="pu-btn" onClick={onClose} disabled={busy}>Отмена</button>
        </div>
      </form>}
    </div>
  </Modal>
}

const forms = new Intl.PluralRules('ru')
function candidateCount(count: number) {
  const names: Record<string, string> = { one: 'поставщик', few: 'поставщика', many: 'поставщиков' }
  return count + ' ' + (names[forms.select(count)] ?? 'поставщиков')
}

function RecentSearches() {
  const [items, setItems] = useState(recentSearches)
  if (!items.length) return null
  return <details className="pu-recent">
    <summary>История поиска в этом браузере</summary>
    <ul>{items.map(query => {
      const params = new URLSearchParams(query)
      const unit = params.get('unit') || params.get('offerUnit') || ''
      const details = [cityLabel(params.get('destination') || ''), [params.get('quantity'), unitLabel(unit)].filter(Boolean).join(' ')].filter(Boolean).join(' · ')
      return <li key={query}><a href={'/?' + query + '#catalog'}>{params.get('q') || 'Все продукты'} <small>{details}</small></a></li>
    })}</ul>
    <button type="button" className="pu-btn" onClick={() => { clearRecentSearches(); setItems([]) }}>Очистить историю</button>
  </details>
}

function PurchaseList({ onOpen }: { onOpen: (id: string) => void }) {
  const { data, error, retry } = useLoad(listPurchases)
  return <>
    <div className="pu-title"><div><h1>Мои закупки</h1><p>Закупки доступны в этом браузере, пока сохранены файлы cookie сайта.</p></div></div>
    {!data ? <Loading error={error} retry={retry} /> : data.length ? <ul className="pu-list">
      {data.map(p => <li key={p.id}><button type="button" className="pu-list-item" aria-label={p.name} onClick={() => onOpen(p.id)}>
        <span className="pu-folder"><FolderOpen size={22} aria-hidden /></span>
        <span className="pu-list-main"><strong>{p.name}</strong><small>{contextSummary(p) || 'Без условий поиска'}</small></span>
        <span className="pu-list-meta">{p.dispatchStatus && <span className={'pu-status pu-dispatch-' + p.dispatchStatus}>{dispatchLabel[p.dispatchStatus]}</span>}{candidateCount(p.candidateCount)}<small>Обновлено {formatDate(p.updatedAt)}</small></span>
        <ChevronRight className="pu-chevron" size={18} aria-hidden />
      </button></li>)}
    </ul> : <div className="pu-empty"><FolderOpen size={28} aria-hidden /><h2>Пока нет закупок</h2>
      <p>Откройте каталог и сохраните предложение в новую закупку. Здесь появятся выбранные поставщики и ваши заметки.</p>
      <a className="pu-btn pu-primary" href="#catalog">Перейти в каталог<ArrowRight size={16} aria-hidden /></a>
    </div>}
    <RecentSearches />
  </>
}

function SavedComparison({ purchase, onClose }: { purchase: PurchaseDetail; onClose: () => void }) {
  const loader = useCallback(() => getPurchaseComparison(purchase.id), [purchase.id])
  const { data, error, retry } = useLoad(loader)
  const [picked, setPicked] = useState<string[] | null>(null)
  const [catalog, setCatalog] = useState<Entry[] | null>(null)
  const [catalogError, setCatalogError] = useState(false)
  const [catalogAttempt, setCatalogAttempt] = useState(0)
  const saved = data?.items ?? []
  const canCompare = saved.length >= 2
  useEffect(() => {
    if (!canCompare) return
    const request = new AbortController()
    const params = new URLSearchParams({ q: purchase.query, destination: purchase.destination })
    if (purchase.quantity && purchase.unit) {
      params.set('quantity', String(purchase.quantity))
      params.set('unit', purchase.unit)
      params.set('offerUnit', purchase.unit)
    }
    setCatalogError(false)
    searchCatalog(params.toString(), request.signal).then(result => {
      if (!request.signal.aborted) setCatalog(result)
    }).catch(() => {
      if (!request.signal.aborted) setCatalogError(true)
    })
    return () => request.abort()
  }, [canCompare, purchase.query, purchase.destination, purchase.quantity, purchase.unit, catalogAttempt])
  const savedSuppliers = new Set(saved.map(entry => entry.offer.supplierId))
  const options = [...saved, ...(catalog ?? []).filter(entry => !savedSuppliers.has(entry.offer.supplierId))]
  const byID = new Map(options.map(option => [option.offer.id, option]))
  const ids = picked ?? saved.slice(0, 10).map(item => item.offer.id)
  const visible = ids.flatMap(id => {
    const entry = byID.get(id)
    return entry ? [entry] : []
  })
  const subtitle = [purchase.name, contextSummary(purchase)].filter(Boolean).join(' · ')
  return <CompareDialog entries={visible} alternatives={options} subtitle={subtitle} onClose={onClose}
    savedOfferIds={new Set(saved.map(entry => entry.offer.id))}
    onReplace={(oldId, next) => setPicked(ids.map(id => id === oldId ? next.offer.id : id))}
    onAdd={next => setPicked([...ids, next.offer.id])}
    alternativesMessage={catalogError
      ? <div className="om-alt-status"><span>Другие предложения каталога временно недоступны.</span>
          <button type="button" className="om-swap" onClick={() => setCatalogAttempt(n => n + 1)}>Повторить поиск</button></div>
      : !catalog && canCompare ? <span role="status">Ищем другие предложения…</span> : undefined}>
    {!data ? <div className="om-body pu-load">
      {error ? <><p role="alert">{error}</p><button className="pu-btn" onClick={retry}>Повторить загрузку</button></>
        : <p role="status">Загружаем сохранённые предложения…</p>}
    </div> : data.items.length < 2 ? <div className="om-body pu-load">
      <p role="status">В закупке сейчас {candidateCount(data.items.length)}. Для сравнения нужны предложения хотя бы двух поставщиков.</p>
      <button className="pu-btn" onClick={onClose}>Вернуться к закупке</button>
    </div> : null}
  </CompareDialog>
}

function PurchasePage({ id, onOpen }: { id: string; onOpen: (id: string | null) => void }) {
  const loader = useCallback(async () => { await listPurchases(); return getPurchase(id) }, [id])
  const { data, setData, error, retry } = useLoad<PurchaseDetail>(loader)
  const dispatch = usePurchaseDispatch(data?.id, data?.dispatchStatus)
  const recipient = data?.candidates.find(c => c.supplier.id === dispatch.job?.supplierId)?.supplier.name
  const [comparing, setComparing] = useState(false)
  const [toDelete, setToDelete] = useState<'purchase' | Candidate | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [message, setMessage] = useState('')
  function confirmDelete(item: 'purchase' | Candidate) { setDeleteError(''); setToDelete(item) }
  async function performDelete() {
    if (!toDelete || deleting) return
    setDeleting(true)
    setDeleteError('')
    try {
      if (toDelete === 'purchase') { await removePurchase(id); onOpen(null); return }
      await removeCandidate(id, toDelete.supplier.id)
      setData(current => {
        if (!current) return current
        const candidates = current.candidates.filter(c => c.supplier.id !== toDelete.supplier.id)
        return { ...current, candidates, candidateCount: candidates.length }
      })
      setMessage('Поставщик «' + toDelete.supplier.name + '» убран из закупки.')
      setToDelete(null)
    } catch (cause) { setDeleteError(errorText(cause)) }
    finally { setDeleting(false) }
  }
  return <>
    <button className="pu-back" onClick={() => onOpen(null)}><ArrowLeft size={16} aria-hidden />Все закупки</button>
    {!data ? <Loading error={error} retry={retry} /> : <>
      <div className="pu-title"><div><h1>{data.name}</h1>
        <p>{[contextSummary(data), candidateCount(data.candidateCount)].filter(Boolean).join(' · ')}</p>
      </div><div className="pu-actions">
        <button type="button" className="pu-btn pu-primary" disabled={data.candidates.length < 2}
          aria-describedby={data.candidates.length < 2 ? 'compare-minimum' : undefined} onClick={() => setComparing(true)}>
          <Columns3 size={16} aria-hidden />Сравнить поставщиков
        </button>
        <button className="pu-btn pu-danger" onClick={() => confirmDelete('purchase')}><Trash2 size={15} aria-hidden />Удалить закупку</button>
      </div></div>
      {(dispatch.status || dispatch.syncError) && <section className="pu-dispatch" aria-label="Демоотправка закупки">
        <div role="status" className="pu-dispatch-state">
          {dispatch.status === 'completed' ? <Check size={19} aria-hidden /> : dispatch.status === 'processing' ? <LoaderCircle size={19} aria-hidden /> : <Send size={18} aria-hidden />}
          <div><small>Демоотправка закупки</small><strong>{dispatch.status ? dispatchLabel[dispatch.status] : 'Уточняем статус'}</strong>
            {dispatch.job && <span>{recipient ? 'Поставщик · ' + recipient : 'Поставщик убран из закупки'}</span>}</div>
        </div>
        {dispatch.syncError && <div className="pu-actions"><span>Не удалось обновить статус.</span><button type="button" className="pu-btn" onClick={dispatch.refresh}>Проверить статус</button></div>}
      </section>}
      {data.candidates.length < 2 && <p id="compare-minimum" className="pu-muted">Для сравнения добавьте в закупку предложения хотя бы двух поставщиков.</p>}
      {comparing && <SavedComparison purchase={data} onClose={() => setComparing(false)} />}
      {message && <p className="pu-saved" role="status">{message}</p>}
      {data.candidates.length ? <div className="pu-candidates">{data.candidates.map(c =>
        <CandidateEditor key={c.supplier.id} candidate={c} purchase={data} dispatch={dispatch} onRemove={() => confirmDelete(c)} />
      )}</div> : <div className="pu-empty"><FolderOpen size={28} aria-hidden /><h2>В закупке пока нет поставщиков</h2>
        <p>Сохраните подходящее предложение из каталога в эту закупку.</p><a className="pu-btn" href="#catalog">Перейти в каталог</a></div>}
      {toDelete && <Modal title={toDelete === 'purchase' ? 'Удалить закупку?' : 'Убрать поставщика?'} onClose={() => { if (!deleting) setToDelete(null) }}>
        <div className="om-body pu-dialog-body">
          <p>{toDelete === 'purchase' ? 'Закупка «' + data.name + '» будет удалена вместе со всеми контактными статусами и заметками.' :
            'Поставщик «' + toDelete.supplier.name + '» и ваша заметка о нём будут удалены из этой закупки.'}</p>
          {deleteError && <p className="pu-error" role="alert">{deleteError}</p>}
          <div className="pu-actions"><button className="pu-btn" onClick={() => setToDelete(null)} disabled={deleting}>Отмена</button>
            <button className="pu-btn pu-danger-solid" onClick={performDelete} disabled={deleting}>{toDelete === 'purchase' ? 'Удалить закупку' : 'Убрать поставщика'}</button></div>
        </div>
      </Modal>}
    </>}
  </>
}

export function Purchases({ id, onOpen }: { id: string | null; onOpen: (id: string | null) => void }) {
  return <section className="pu-workspace" id="purchases">{id
    ? <PurchasePage key={id} id={id} onOpen={onOpen} /> : <PurchaseList onOpen={onOpen} />}</section>
}
