import { useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { supplierName, type Entry, type SearchContext } from '../offers/model'
import { addCandidate, clientUUID, createPurchase, errorText, listPurchases } from './purchaseApi'
import { candidateCount, contextSummary } from './purchaseText'
import { Loading, useLoad } from './purchaseLoading'
import './purchases.css'

export function SavePurchaseDialog({ entry, context, onClose, onOpen, currentPurchaseId, alreadyInCurrent, onAdded, returnLabel = 'Продолжить поиск' }: {
  entry: Entry; context: SearchContext; onClose: () => void; onOpen: (id: string) => void
  currentPurchaseId?: string; alreadyInCurrent?: boolean; onAdded?: (id: string) => void; returnLabel?: string
}) {
  const { data: purchases, error: loadError, retry } = useLoad(listPurchases)
  const summary = contextSummary(context) || entry.offer.name
  const [name, setName] = useState(summary.slice(0, 120))
  const [choice, setTarget] = useState(alreadyInCurrent ? 'new' : currentPurchaseId ?? 'new')
  const target = purchases?.some(item => item.id === choice) ? choice : 'new'
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<{ id: string; name: string } | null>(null)
  const requestId = useRef<{ name: string; id: string } | null>(null)
  const selected = purchases?.find(item => item.id === target)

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
        onAdded?.(selected.id)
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
          <button autoFocus className="pu-btn pu-primary" onClick={() => onOpen(saved.id)}>Открыть закупку<ArrowRight size={16} aria-hidden /></button>
          <button className="pu-btn" onClick={onClose}>{returnLabel}</button>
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
              <input type="radio" name="destination" value={item.id} checked={target === item.id} disabled={alreadyInCurrent && item.id === currentPurchaseId}
                aria-labelledby={'purchase-name-' + item.id} aria-describedby={'purchase-details-' + item.id}
                onChange={() => chooseTarget(item.id)} />
              <span><strong id={'purchase-name-' + item.id}>{item.name}</strong>
                <small id={'purchase-details-' + item.id}>{[contextSummary(item), candidateCount(item.candidateCount), alreadyInCurrent && item.id === currentPurchaseId && 'Уже в закупке'].filter(Boolean).join(' · ')}</small></span>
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
