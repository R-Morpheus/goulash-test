import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { SupplierDocuments, documentSummary } from '../src/suppliers/SupplierDocuments';
import type { Supplier } from '../src/offers/model';
import { offer, supplier } from './fixtures';

const demo: Supplier = { ...supplier, profile: {
  demo: true, warehouseCity: 'kazan', warehouseAddress: 'Склад 1', dispatchDays: 1, reviews: [],
  documents: [
    { id: 'quality', kind: 'certificate', title: 'Сертификат качества', description: 'Проверка', product: offer.name, offerId: offer.id },
    { id: 'acceptance', kind: 'terms', title: 'Условия приёмки', description: 'Условия' },
  ],
} };

it('shows only documents that apply to the selected product and explains missing certificates', () => {
  const view = render(<SupplierDocuments supplier={demo} offerId={offer.id} />);
  expect(screen.getAllByRole('link')).toHaveLength(2);
  expect(screen.getByRole('link', { name: /Сертификат качества/ }).getAttribute('href')).toBe('/api/v1/suppliers/spring/documents/quality');
  expect(documentSummary({ supplier: demo, offer })).toContain('Сертификат качества · образец');
  view.rerender(<SupplierDocuments supplier={demo} offerId="rice" />);
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.getByText('Сертификаты на этот товар пока не опубликованы.')).toBeTruthy();
  expect(documentSummary({ supplier: demo, offer: { ...offer, id: 'rice' } })).not.toContain('Сертификат качества');
});

it('supports sellers without profiles and old snapshots without documents', () => {
  const view = render(<SupplierDocuments supplier={supplier} />);
  expect(screen.getByText(/В каталоге пока нет документов и сертификатов/)).toBeTruthy();
  view.rerender(<SupplierDocuments supplier={{ ...demo, profile: { ...demo.profile!, documents: undefined } }} offerId={offer.id} />);
  expect(screen.getByText(/Документы и сертификаты на этот товар пока не опубликованы/)).toBeTruthy();
  expect(screen.queryAllByRole('link')).toEqual([]);
});
