import { useId, useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, Copy, ExternalLink, FileText } from 'lucide-react'
import { errorText, getPurchase, PurchaseError, updateCandidate, type Candidate, type ContactStatus, type PurchaseDetail } from './purchaseApi'
import { requestText } from './purchaseText'
import { formatDate, rub } from './types'
import { SelectMenu } from './SelectMenu'
import { OfferDialog } from './Dialogs'

const statuses = {
  new: 'Новый', contacted: 'Связались', awaiting_quote: 'Ждём КП', declined: 'Отказ',
} satisfies Record<ContactStatus, string>

function RequestDraft({ purchase, candidate }: { purchase: PurchaseDetail; candidate: Candidate }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(() => requestText(purchase, candidate))
  const [feedback, setFeedback] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const regionId = useId()
  async function copy() {
    try {
      await navigator.clipboard.writeText(draft)
      setFeedback('Текст скопирован')
    } catch {
      field.current?.focus()
      field.current?.select()
      setFeedback('Текст выделен. Выберите «Копировать» в меню или нажмите Ctrl+C / ⌘C.')
    }
  }
  return <section className="pu-request">
    <button className="pu-request-toggle" type="button" aria-expanded={open} aria-controls={regionId} onClick={() => setOpen(v => !v)}>
      <FileText size={17} aria-hidden />Подготовить запрос<ChevronDown className={open ? 'pu-flipped' : ''} size={16} aria-hidden />
    </button>
    <div id={regionId} hidden={!open}>
      <label className="pu-field">Текст запроса
        <textarea ref={field} rows={8} value={draft} onChange={event => { setDraft(event.target.value); setFeedback('') }} />
      </label>
      <div className="pu-actions">
        <button className="pu-btn" type="button" disabled={!draft.trim()} onClick={copy}><Copy size={15} aria-hidden />Скопировать запрос</button>
        <span className="pu-feedback" role="status">{feedback}</span>
      </div>
    </div>
  </section>
}

export function CandidateEditor({ candidate, purchase, onRemove }: { candidate: Candidate; purchase: PurchaseDetail; onRemove: () => void }) {
  const [base, setBase] = useState(candidate)
  const [showTerms, setShowTerms] = useState(false)
  const [status, setStatus] = useState(candidate.status)
  const [note, setNote] = useState(candidate.note)
  const [conflict, setConflict] = useState<Candidate | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const dirty = status !== base.status || note !== base.note
  function adopt(updated: Candidate) {
    setBase(updated)
    setNote(updated.note)
    setStatus(updated.status)
    setConflict(null)
    setError('')
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || !dirty) return
    setBusy(true)
    setError('')
    setSaved(false)
    try {
      const updated = await updateCandidate(purchase.id, base.supplier.id, {
        version: (conflict ?? base).version,
        ...(status !== base.status && { status }),
        ...(note !== base.note && { note }),
      })
      adopt(updated)
      setSaved(true)
    } catch (cause) {
      if (cause instanceof PurchaseError && cause.status === 409) {
        try {
          const latest = (await getPurchase(purchase.id)).candidates.find(c => c.supplier.id === base.supplier.id)
          if (latest) setConflict(latest)
          else setError('Поставщик удалён в другой вкладке. Вашу заметку можно скопировать из поля.')
        } catch (readError) { setError(errorText(readError)) }
      } else setError(errorText(cause))
    } finally { setBusy(false) }
  }
  const { supplier, offer } = base
  const email = supplier.profile?.demo ? undefined : supplier.contactEmail?.trim()
  return <article className="pu-card" aria-label={supplier.name}>
    <header className="pu-card-head">
      <div><h2><a className="om-name-link" href={'#supplier/' + encodeURIComponent(supplier.id)}>{supplier.name}</a></h2><p>{offer.name}{supplier.profile?.demo && ' · Демо'}</p></div>
      <span className={'pu-status pu-status-' + base.status}>{statuses[base.status]}</span>
    </header>
    <div className="pu-facts">
      <div><span>Стоимость партии</span><strong>{offer.quote ? rub(offer.quote.totalKopecks) : 'Требует уточнения'}</strong>
        <small>{offer.quote ? 'Без доставки' : offer.quoteReason || 'Объём закупки не указан'}</small>
        <small>Прайс проверен {formatDate(offer.checkedAt)}</small>
        <button type="button" className="pu-source pu-terms" onClick={() => setShowTerms(true)}>Сохранённые условия</button></div>
      <div><span>Контакт поставщика</span>{email ? <a href={'mailto:' + encodeURIComponent(email).replace('%40', '@')}>{email}</a> : <small>Почта не указана</small>}
        {/^https?:\/\//i.test(offer.sourceUrl) && <a className="pu-source" href={offer.sourceUrl} target="_blank" rel="noopener noreferrer">Источник предложения<ExternalLink size={12} aria-hidden /></a>}</div>
    </div>
    <form className="pu-editor" onSubmit={save}>
      <div className="pu-field"><span>Статус контакта</span>
        <SelectMenu label="Статус контакта" value={status} disabled={busy}
          options={Object.entries(statuses).map(([value, label]) => ({ value, label }))}
          onChange={value => { setStatus(value as ContactStatus); setSaved(false) }} />
      </div>
      <label className="pu-field">Заметка
        <textarea rows={2} maxLength={2000} value={note} disabled={busy} onChange={event => { setNote(event.target.value); setSaved(false) }}
          placeholder="Например, когда поставщик обещал прислать КП" />
      </label>
      {conflict && <div className="pu-conflict" role="alert">
        <strong>Другая вкладка уже обновила карточку.</strong>
        <p>Сохранённый статус — {statuses[conflict.status]}. Заметка — {conflict.note || 'пусто'}.</p>
        <p>Ваш черновик остался в полях. Можно применить свои изменения или загрузить сохранённую карточку.</p>
        <button type="button" className="pu-btn" disabled={busy} onClick={() => { adopt(conflict); setSaved(false) }}>Загрузить сохранённое</button>
      </div>}
      {error && <p className="pu-error" role="alert">{error}</p>}
      <div className="pu-actions">
        <button type="submit" className="pu-btn pu-primary" disabled={busy || !dirty}>{busy ? 'Сохраняем…' : conflict ? 'Сохранить мою версию' : 'Сохранить изменения'}</button>
        <span className="pu-feedback" role="status">{saved && <><Check size={15} aria-hidden />Изменения сохранены</>}</span>
      </div>
    </form>
    {showTerms && <OfferDialog entry={{ supplier, offer }} onClose={() => setShowTerms(false)} />}
    <RequestDraft key={offer.id} candidate={base} purchase={purchase} />
    <button type="button" className="pu-remove" onClick={onRemove} disabled={busy}>Убрать поставщика</button>
  </article>
}
