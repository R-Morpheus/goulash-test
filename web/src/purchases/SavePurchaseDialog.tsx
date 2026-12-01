import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { supplierName, type Entry, type SearchContext } from '../offers/model'
import { addCandidate, createPurchase, errorText, listPurchases } from './purchaseApi'
import { candidateCount, contextSummary } from './purchaseText'
import { Loading, useLoad } from './purchaseLoading'
import './purchases.css'

function clientUUID() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

export function SavePurchaseDialog({ entry, context, onClose, onOpen }: {
  entry: Entry; context: SearchContext; onClose: () => void; onOpen: (id: string) => void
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
