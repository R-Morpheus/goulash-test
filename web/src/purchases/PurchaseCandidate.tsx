import { useId, useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, Copy, ExternalLink, FileText, Send } from 'lucide-react'
import { errorText, getPurchase, PurchaseError, updateCandidate, type Candidate, type ContactStatus, type PurchaseDetail } from './purchaseApi'
import { dispatchLabel, type PurchaseDispatch } from './purchaseDispatch'
import { requestText } from './purchaseText'
import { formatDate, rub } from '../offers/model'
import { SelectMenu } from '../ui/SelectMenu'
import { OfferDialog } from '../offers/OfferDialog'

const statuses = {
  new: 'Новый', contacted: 'Связались', awaiting_quote: 'Ждём КП', declined: 'Отказ',
} satisfies Record<ContactStatus, string>

function RequestDraft({ purchase, candidate, dispatch }: { purchase: PurchaseDetail; candidate: Candidate; dispatch: PurchaseDispatch }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(() => requestText(purchase, candidate))
  const [feedback, setFeedback] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const regionId = useId()
  const supplierId = candidate.supplier.id
  const submitted = dispatch.job?.supplierId === supplierId ? dispatch.job : null
  const text = submitted?.text ?? draft
  const sendError = dispatch.sendError?.supplierId === supplierId ? dispatch.sendError.message : ''
  let buttonText = 'Отправить'
  if (dispatch.sending === supplierId) buttonText = 'Отправляем…'
  else if (submitted) buttonText = dispatchLabel[submitted.status]
  else if (dispatch.status) buttonText = 'Закупка уже отправлена'

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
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
        <textarea ref={field} rows={8} maxLength={8000} value={text} readOnly={Boolean(submitted) || dispatch.sending === supplierId} onChange={event => { setDraft(event.target.value); setFeedback('') }} />
      </label>
      <p className="pu-demo-hint">Демоотправка запускает обработку одного запроса на закупку, без письма поставщику.</p>
      <div className="pu-actions">
        <button className="pu-btn pu-primary" type="button" disabled={Boolean(dispatch.status || dispatch.sending) || !text.trim()}
          onClick={() => dispatch.send(supplierId, text)}><Send size={15} aria-hidden />{buttonText}</button>
        <button className="pu-btn" type="button" disabled={!text.trim()} onClick={copy}><Copy size={15} aria-hidden />Скопировать запрос</button>
        <span className="pu-feedback" role="status">{feedback}</span>
      </div>
      {sendError && <p className="pu-error" role="alert">{sendError}</p>}
    </div>
  </section>
}

export function CandidateEditor({ candidate, purchase, dispatch, onRemove }: { candidate: Candidate; purchase: PurchaseDetail; dispatch: PurchaseDispatch; onRemove: () => void }) {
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
        <textarea rows={1} maxLength={2000} value={note} disabled={busy} onChange={event => { setNote(event.target.value); setSaved(false) }}
          placeholder="Например, срок ответа" />
      </label>
      <button type="submit" className="pu-btn pu-primary pu-editor-save" disabled={busy || !dirty}>
        {busy ? 'Сохраняем…' : conflict ? 'Сохранить мою версию' : 'Сохранить изменения'}
      </button>
      {conflict && <div className="pu-conflict" role="alert">
        <strong>Другая вкладка уже обновила карточку.</strong>
        <p>Сохранённый статус — {statuses[conflict.status]}. Заметка — {conflict.note || 'пусто'}.</p>
        <p>Ваш черновик остался в полях. Можно применить свои изменения или загрузить сохранённую карточку.</p>
        <button type="button" className="pu-btn" disabled={busy} onClick={() => { adopt(conflict); setSaved(false) }}>Загрузить сохранённое</button>
      </div>}
      {error && <p className="pu-error" role="alert">{error}</p>}
      <span className="pu-feedback pu-editor-feedback" role="status">{saved && <><Check size={15} aria-hidden />Изменения сохранены</>}</span>
    </form>
    {showTerms && <OfferDialog entry={{ supplier, offer }} onClose={() => setShowTerms(false)} />}
    <RequestDraft key={offer.id} candidate={base} purchase={purchase} dispatch={dispatch} />
    <button type="button" className="pu-remove" onClick={onRemove} disabled={busy}>Убрать поставщика</button>
  </article>
}
