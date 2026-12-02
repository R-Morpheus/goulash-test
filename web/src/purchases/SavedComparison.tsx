import { useCallback, useEffect, useState } from 'react'
import { CompareDialog } from '../offers/CompareDialog'
import { searchCatalog } from '../offers/api'
import type { Entry } from '../offers/model'
import { getPurchaseComparison, type PurchaseDetail } from './purchaseApi'
import { candidateCount, contextSummary } from './purchaseText'
import { useLoad } from './purchaseLoading'

export function SavedComparison({ purchase, onClose, onPurchaseSaved }: { purchase: PurchaseDetail; onClose: () => void; onPurchaseSaved: () => void }) {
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
    purchaseContext={{ query: purchase.query, destination: purchase.destination, quantity: purchase.quantity, unit: purchase.unit }}
    currentPurchaseId={purchase.id} onCurrentPurchaseSaved={() => { retry(); onPurchaseSaved() }}
    savedOfferIds={new Set(saved.map(entry => entry.offer.id))}
    onReplace={(oldId, next) => setPicked(ids.map(id => id === oldId ? next.offer.id : id))}
    onAdd={next => setPicked([...ids, next.offer.id])}
    onRemove={offerId => setPicked(ids.filter(id => id !== offerId))}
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
