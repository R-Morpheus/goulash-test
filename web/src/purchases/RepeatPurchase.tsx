import { useEffect, useRef, useState } from 'react'
import { Repeat2 } from 'lucide-react'
import { clientUUID, errorText, PurchaseError, repeatPurchase } from './purchaseApi'

export function RepeatPurchase({ sourceId, onOpen }: { sourceId: string; onOpen: (id: string) => void }) {
  const storageKey = 'goulash.repeat.' + sourceId
  const draftId = useRef('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  async function repeat() {
    if (busy) return
    setBusy(true)
    setError('')
    if (!draftId.current) {
      try { draftId.current = sessionStorage.getItem(storageKey) || '' } catch { /* Storage is optional. */ }
      draftId.current ||= clientUUID()
      try { sessionStorage.setItem(storageKey, draftId.current) } catch { /* Keep it in memory. */ }
    }
    try {
      const draft = await repeatPurchase(sourceId, draftId.current)
      try { sessionStorage.removeItem(storageKey) } catch { /* Storage is optional. */ }
      if (mounted.current) onOpen(draft.id)
    } catch (cause) {
      // The server explicitly rejected this UUID. A lost response keeps the original UUID.
      if (cause instanceof PurchaseError && (cause.status === 400 || cause.status === 409)) {
        draftId.current = ''
        try { sessionStorage.removeItem(storageKey) } catch { /* Storage is optional. */ }
      }
      if (mounted.current) {
        setError(errorText(cause))
        setBusy(false)
      }
    }
  }

  return <>
    <button type="button" className="pu-btn" data-tour="repeat-purchase" disabled={busy} onClick={repeat}
      title="Создать новый черновик с тем же объёмом и поставщиками">
      <Repeat2 size={16} aria-hidden />{busy ? 'Создаём черновик…' : 'Повторить закупку'}
    </button>
    {error && <span className="pu-error" role="alert">{error}</span>}
  </>
}
