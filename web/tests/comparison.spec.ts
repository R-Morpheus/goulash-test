import { expect, test, type APIRequestContext } from '@playwright/test';
import { rub, type Offer } from '../src/offers/model';

async function cocoaOffers(api: APIRequestContext, quantity: number) {
  const response = await api.get('/api/v1/offers', {
    params: { q: 'какао', destination: 'kazan', quantity, unit: 'kg' },
  });
  expect(response.ok()).toBe(true);
  const { items }: { items: Offer[] } = await response.json();
  const ingerman = items.find(offer => offer.supplierId === 'ingerman');
  const pripravy = items.find(offer => offer.supplierId === 'pripravy-optom');
  if (!ingerman || !pripravy) throw new Error('Для проверки нужны предложения какао от обоих поставщиков.');
  return { ingerman, pripravy };
}

async function newPurchase(api: APIRequestContext, quantity: number, offerId: string): Promise<string> {
  const response = await api.post('/api/v1/purchases', {
    data: { name: 'Проверка сравнения', query: 'какао', destination: 'kazan', quantity, unit: 'kg', offerId },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).id;
}

async function add(api: APIRequestContext, id: string, offer: Offer) {
  const response = await api.put('/api/v1/purchases/' + id + '/candidates/' + offer.supplierId, {
    data: { offerId: offer.id },
  });
  expect(response.ok()).toBe(true);
}

test('сравнение в закупке показывает разницу цен и сохраняет черновик заметки', async ({ page }) => {
  const { ingerman, pripravy } = await cocoaOffers(page.request, 10);
  if (!ingerman.quote || !pripravy.quote) throw new Error('Для 10 кг нужны две опубликованные цены.');
  const id = await newPurchase(page.request, 10, ingerman.id);
  try {
    await add(page.request, id, pripravy);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/#purchases/' + id);
    const note = page.getByRole('article', { name: /Ингерман/i }).getByLabel('Заметка');
    await note.fill('Жду ответ по доставке');
    await page.getByRole('button', { name: 'Сравнить поставщиков' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('columnheader', { name: /Ингерман/i })).toBeVisible();
    await expect(dialog.getByRole('columnheader', { name: /Приправы/i })).toBeVisible();
    const difference = dialog.getByRole('row', { name: /Разница с минимальной суммой/ });
    const delta = Math.abs(ingerman.quote.totalKopecks - pripravy.quote.totalKopecks);
    await expect(difference).toContainText(rub(delta));
    await expect(dialog.getByRole('row', { name: /Сумма без доставки/ })).toContainText(rub(ingerman.quote.totalKopecks));
    await dialog.getByLabel('Только различия').check();
    if (delta > 0) await expect(difference).toBeVisible();
    else await expect(difference).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.keyboard.press('Escape');
    await expect(note).toHaveValue('Жду ответ по доставке');
  } finally { await page.request.delete('/api/v1/purchases/' + id); }
});

test('индивидуальная цена исключена из расчёта разницы, а сравнение видно только владельцу', async ({ page, request }) => {
  const { ingerman, pripravy } = await cocoaOffers(page.request, 100);
  const id = await newPurchase(page.request, 100, ingerman.id);
  const path = '/api/v1/purchases/' + id + '/comparison';
  try {
    await add(page.request, id, pripravy);
    expect((await request.get('/api/v1/purchases')).ok()).toBe(true);
    expect((await request.get(path)).status()).toBe(404);
    const response = await page.request.get(path);
    expect(response.ok()).toBe(true);
    const { items }: { items: { offer: Offer; deltaKopecks: number | null }[] } = await response.json();
    expect(items).toHaveLength(2);
    expect(items.every(item => item.deltaKopecks === null)).toBe(true);
    await page.goto('/#purchases/' + id);
    await page.getByRole('button', { name: 'Сравнить поставщиков' }).click();
    await expect(page.getByRole('dialog').getByRole('row', { name: /Сумма без доставки/ })).toContainText(/индивидуальн/i);
  } finally { await page.request.delete('/api/v1/purchases/' + id); }
});

test('после ошибки загрузки сравнение учитывает удаление предложения в другой вкладке', async ({ page }) => {
  const { ingerman, pripravy } = await cocoaOffers(page.request, 10);
  const id = await newPurchase(page.request, 10, ingerman.id);
  const purchasePath = '/api/v1/purchases/' + id;
  try {
    await page.goto('/#purchases/' + id);
    const compare = page.getByRole('button', { name: 'Сравнить поставщиков' });
    await expect(compare).toBeDisabled();
    await add(page.request, id, pripravy);
    await page.reload();
    await expect(compare).toBeEnabled();
    await page.route('**' + purchasePath + '/comparison', route => route.fulfill({ status: 503 }), { times: 1 });
    await compare.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('alert')).toBeVisible();
    expect((await page.request.delete(purchasePath + '/candidates/' + pripravy.supplierId)).status()).toBe(204);
    await dialog.getByRole('button', { name: 'Повторить загрузку' }).click();
    await expect(dialog.getByRole('status')).toContainText('1 поставщик');
    await expect(dialog.getByRole('table')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Вернуться к закупке' }).click();
    await expect(dialog).toHaveCount(0);
  } finally { await page.request.delete(purchasePath); }
});
