import { useEffect, useRef, useState } from 'react'
import { errorText, getDispatch, submitDispatch, type DispatchJob, type DispatchStatus } from './purchaseApi'

export const dispatchLabel: Record<DispatchStatus, string> = {
  queued: 'В очереди', processing: 'В обработке', completed: 'Обработка завершена',
}

export function usePurchaseDispatch(purchaseId?: string, initialStatus?: DispatchStatus) {
  const [job, setJob] = useState<DispatchJob | null>(null)
  const [sending, setSending] = useState('')
  const [sendError, setSendError] = useState<{ supplierId: string; message: string } | null>(null)
  const [syncError, setSyncError] = useState(false)
  const [revision, setRevision] = useState(0)
  const posting = useRef(false)
  const status = job?.status ?? initialStatus

  useEffect(() => {
    if (!purchaseId || sending) return
    const id = purchaseId
    const controller = new AbortController()
    let timer: number | undefined
    let reading = false
    async function read() {
      if (reading || posting.current || controller.signal.aborted) return
      window.clearTimeout(timer)
      reading = true
      try {
        const result = await getDispatch(id, controller.signal)
        if (controller.signal.aborted || posting.current) return
        setJob(result.job)
        setSyncError(false)
        if (result.job) setSendError(null)
        if (result.job && result.job.status !== 'completed') timer = window.setTimeout(read, 1000)
      } catch {
        if (controller.signal.aborted) return
        setSyncError(true)
        timer = window.setTimeout(read, 5000)
      } finally { reading = false }
    }
    // The detail includes dispatchStatus for jobs already submitted. Refresh on tab return as another tab can submit a draft.
    if (initialStatus || revision) void read()
    window.addEventListener('focus', read)
    return () => { controller.abort(); window.clearTimeout(timer); window.removeEventListener('focus', read) }
  }, [purchaseId, initialStatus, revision, sending])

  async function send(supplierId: string, text: string) {
    if (!purchaseId || posting.current || status || !text.trim()) return
    posting.current = true
    setSending(supplierId)
    setSendError(null)
    try {
      const result = await submitDispatch(purchaseId, supplierId, text)
      setJob(result.job)
      setSyncError(false)
    } catch (cause) {
      setSendError({ supplierId, message: errorText(cause) })
    } finally {
      posting.current = false
      setSending('')
      // A lost response can still mean the job is in the queue. Read the persisted snapshot in either case.
      setRevision(n => n + 1)
    }
  }
  return { job, status, sending, sendError, syncError, send, refresh: () => setRevision(n => n + 1) }
}

export type PurchaseDispatch = ReturnType<typeof usePurchaseDispatch>
