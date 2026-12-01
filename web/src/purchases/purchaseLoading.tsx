import { useEffect, useState } from 'react'
import { errorText } from './purchaseApi'

export function useLoad<T>(loader: () => Promise<T>) {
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

export function Loading({ error, retry }: { error: string; retry: () => void }) {
  if (error) return <div className="pu-load"><p role="alert">{error}</p><button className="pu-btn" onClick={retry}>Повторить загрузку</button></div>
  return <p className="pu-muted" role="status">Загружаем закупки…</p>
}
