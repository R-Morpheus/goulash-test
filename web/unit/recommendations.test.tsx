import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import Catalog from '../src/catalog/Catalog';
import { useRecommendations } from '../src/catalog/useRecommendations';
import { offer, supplier } from './fixtures';

it('discards a late response and clears recommendations when the product query is removed', async () => {
  let finishPrevious!: (response: Response) => void;
  const previous = new Promise<Response>(resolve => { finishPrevious = resolve; });
  const fetcher = vi.fn<typeof fetch>().mockReturnValueOnce(previous).mockResolvedValueOnce(Response.json({
    items: [{ offer, supplier, reasons: ['Есть подходящая позиция.'], caveats: [] }],
  }));
  vi.stubGlobal('fetch', fetcher);
  const { result, rerender } = renderHook(({ query }: { query: string | null }) => useRecommendations(query),
    { initialProps: { query: 'q=milk' } as { query: string | null } });
  await act(() => rerender({ query: 'q=water' }));
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  await act(async () => finishPrevious(Response.json({ items: [] })));
  expect(result.current.items[0].offer.id).toBe(offer.id);
  rerender({ query: null });
  expect(result.current.items).toHaveLength(0);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('keeps catalog results when the shortlist fails, retries and opens a recommended offer outside the loaded page', async () => {
  let attempts = 0;
  const otherSupplier = { ...supplier, name: 'Другой поставщик', id: 'outside' };
  const outsideOffer = { ...offer, id: 'outside-cocoa', supplierId: otherSupplier.id, name: 'Какао по заказу',
    quote: { quantity: 10, unit: 'kg', unitPriceKopecks: 10000, totalKopecks: 100000, currency: 'RUB' } };
  const items = [{ supplier: otherSupplier, offer: outsideOffer, reasons: ['Рассчитана партия.'], caveats: ['Уточните перевозку.'] },
    { supplier, offer, reasons: ['Подходит по запросу.'] }];
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async url => {
    if (String(url).startsWith('/api/v1/recommendations?')) {
      attempts++;
      return attempts === 1 ? new Response(null, { status: 503 }) : Response.json({ items });
    }
    return Response.json({ items: [offer], suppliers: { [supplier.id]: supplier } });
  }));
  const save = vi.fn();
  render(<Catalog preferredCity="kazan" cityChange={0} comparisonPage={false} selection={{ query: '', ids: [] }}
    onSelectionChange={vi.fn()} onSave={save} />);
  const region = await screen.findByRole('region', { name: 'С кем связаться' });
  expect(screen.getAllByRole('article')).toHaveLength(1);
  fireEvent.click(await within(region).findByRole('button', { name: 'Повторить подбор' }));
  const button = await within(region).findByRole('button', { name: 'Условия и контакты: Другой поставщик' });
  expect(within(region).getByText('Уточните перевозку.')).toBeTruthy();
  expect(within(region).getByText(/за 10 кг · без доставки/)).toBeTruthy();
  expect(within(screen.getByRole('article')).getByText('В подборке')).toBeTruthy();
  fireEvent.click(button);
  const detail = await screen.findByRole('dialog', { name: otherSupplier.name });
  expect(within(detail).getByRole('link', { name: otherSupplier.contactEmail })).toBeTruthy();
  fireEvent.click(within(detail).getByRole('button', { name: 'Добавить в закупку' }));
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ offer: outsideOffer }), expect.objectContaining({ destination: 'kazan' }));
});
