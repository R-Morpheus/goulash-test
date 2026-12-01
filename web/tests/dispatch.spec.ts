import { expect, test } from '@playwright/test';

test('демообработка закупки завершается в очереди и сохраняет отправленный текст после перезагрузки', async ({ page }) => {
  test.setTimeout(60_000);
  const offers = await page.request.get('/api/v1/offers', { params: { q: 'вода', supplierId: 'demo-volna', destination: 'kazan', quantity: 20, unit: 'l' } });
  expect(offers.ok()).toBe(true);
  const offer = (await offers.json()).items[0];
  const created = await page.request.post('/api/v1/purchases', { data: {
    name: 'Отправка запроса на воду', query: 'вода', destination: 'kazan', quantity: 20, unit: 'l', offerId: offer.id,
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  try {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/#purchases/' + id);
    const card = page.getByRole('article', { name: 'Волна и зерно' });
    await card.getByRole('button', { name: 'Подготовить запрос' }).click();
    const text = 'Подтвердите возможность отгрузить 20 л воды в пятницу.';
    await card.getByLabel('Текст запроса').fill(text);
    await expect(card).toContainText('без письма поставщику');
    await card.getByRole('button', { name: 'Отправить', exact: true }).click();
    const dispatch = page.getByRole('region', { name: 'Демоотправка закупки' });
    await expect(dispatch).toContainText('Поставщик · Волна и зерно');
    await expect(dispatch).toContainText('Обработка завершена', { timeout: 40_000 });
    await page.reload();
    await expect(dispatch).toContainText('Поставщик · Волна и зерно');
    await card.getByRole('button', { name: 'Подготовить запрос' }).click();
    await expect(card.getByLabel('Текст запроса')).toHaveValue(text);
    await expect(card.getByRole('button', { name: 'Обработка завершена' })).toBeDisabled();
    await expect(card.getByRole('combobox', { name: 'Статус контакта' })).toHaveText('Новый');
    await page.getByRole('button', { name: 'Все закупки' }).click();
    await expect(page.getByRole('button', { name: 'Отправка запроса на воду' })).toContainText('Обработка завершена');
  } finally { expect((await page.request.delete('/api/v1/purchases/' + id)).status()).toBe(204); }
});
