import { useCallback, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronRight, Columns3, FolderOpen, LoaderCircle, Send, Trash2 } from 'lucide-react'
import { PageTourButton } from '../guides/PageTour'
import { Modal } from '../ui/Modal'
import { RepeatPurchase } from './RepeatPurchase'
import { CandidateEditor } from './PurchaseCandidate'
import { errorText, getPurchase, listPurchases, removeCandidate, removePurchase, type Candidate, type PurchaseDetail } from './purchaseApi'
import { dispatchLabel, usePurchaseDispatch } from './purchaseDispatch'
import { candidateCount, contextSummary } from './purchaseText'
import { Loading, useLoad } from './purchaseLoading'
import { SavedComparison } from './SavedComparison'
import { clearRecentSearches, recentSearches } from '../catalog/recentSearches'
import { cityLabel } from '../location/destinations'
import { formatDate, unitLabel } from '../offers/model'
import './purchases.css'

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
    <div className="pu-title"><div><h1>Мои закупки</h1><p>Закупки доступны в этом браузере, пока сохранены файлы cookie сайта.</p></div>{(data || error) && <PageTourButton page="purchases" />}</div>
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
    <div className="guide-heading pu-page-nav">
      <button className="pu-back" onClick={() => onOpen(null)}><ArrowLeft size={16} aria-hidden />Все закупки</button>
      {(data || error) && <PageTourButton page="purchase" />}
    </div>
    {!data ? <Loading error={error} retry={retry} /> : <>
      <div className="pu-title pu-detail-title"><div><h1>{data.name}</h1>
        <p>{[contextSummary(data), candidateCount(data.candidateCount)].filter(Boolean).join(' · ')}</p>
      </div><div className="pu-actions">
        <button type="button" className="pu-btn pu-primary" disabled={data.candidates.length < 2}
          aria-describedby={data.candidates.length < 2 ? 'compare-minimum' : undefined} onClick={() => setComparing(true)}>
          <Columns3 size={16} aria-hidden />Сравнить поставщиков
        </button>
        <RepeatPurchase sourceId={id} onOpen={onOpen} />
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
      {comparing && <SavedComparison purchase={data} onPurchaseSaved={retry} onClose={() => setComparing(false)} />}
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
