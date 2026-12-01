import type { Candidate } from '../src/purchases/purchaseApi'
import type { Offer, Supplier } from '../src/offers/model'

export const offer: Offer = {
  id: 'water', supplierId: 'spring', name: 'Питьевая вода', category: 'drinks', unit: 'l',
  sourceUrl: 'https://catalog.example/water', checkedAt: '2026-01-02T00:00:00Z', priceListDate: '2026-01-01',
  prices: [{ minQuantity: 1, unitPriceKopecks: 3128 }], quote: null,
}

export const supplier: Supplier = {
  id: 'spring', name: 'Родник', website: 'https://catalog.example', contactEmail: 'sales@example.com',
  deliveryScope: 'RU', sourceUrl: 'https://catalog.example', checkedAt: '2026-01-02T00:00:00Z',
}

export const candidate: Candidate = { offer, supplier, status: 'new', note: '', version: 1 }
