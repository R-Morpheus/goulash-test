import { expect, test } from '@playwright/test';

test('повтор отправленной закупки открывает один независимый черновик даже при потере ответа', async ({ page }) => {
  const root = '/api/v1/purchases';
  const name = 'Вода в офис';
  const created = await page.request.post(root, { data: {
    name, query: 'вода', destination: 'kazan', quantity: 20, unit: 'l', offerId: 'demo-volna-water',
  } });
  expect(created.status()).toBe(201);
  const original = await created.json();
  const source = root + '/' + original.id;
  const draftIds = new Set<string>();
  try {
    expect((await page.request.patch(source + '/candidates/demo-volna', { data: {
      note: 'Договорились на четверг', status: 'awaiting_quote', version: original.candidates[0].version,
    } })).ok()).toBe(true);
    const sent = await page.request.post(source + '/dispatch', { data: { supplierId: 'demo-volna', text: 'Первый запрос' } });
    expect(sent.status()).toBe(202);
    await page.goto('/#purchases/' + original.id);
    // Simulate a committed POST whose response never reached the browser.
    await page.route('**' + source + '/repeat', async route => {
      const committed = await page.request.post(source + '/repeat', { data: route.request().postDataJSON() });
      expect(committed.status()).toBe(201);
      draftIds.add((await committed.json()).id);
      await route.abort('failed');
    }, { times: 1 });
    const repeat = page.getByRole('button', { name: 'Повторить закупку', exact: true });
    await repeat.click();
    await expect(page.getByRole('alert')).toContainText('Не удалось связаться с сервисом');
    await page.reload();
    const response = page.waitForResponse(resp => new URL(resp.url()).pathname === source + '/repeat');
    await repeat.click();
    const reopened = await response;
    const draftId = (await reopened.json()).id;
    draftIds.add(draftId);
    expect(reopened.status()).toBe(200);
    expect(draftIds.size).toBe(1);
    expect(draftId).not.toBe(original.id);
    await expect(page).toHaveURL(url => url.hash === '#purchases/' + draftId);
    await expect(page.getByRole('heading', { name: name + ' · повтор' })).toBeVisible();
    const card = page.getByRole('article', { name: 'Волна и зерно' });
    await expect(card.getByLabel('Статус контакта')).toHaveText('Новый');
    await expect(card.getByLabel('Заметка')).toHaveValue('');
    await expect(page.getByRole('region', { name: 'Демоотправка закупки' })).toHaveCount(0);
    const draftPath = root + '/' + draftId;
    expect((await (await page.request.get(draftPath + '/dispatch')).json()).job).toBeNull();

    await card.getByRole('button', { name: 'Подготовить запрос' }).click();
    await card.getByLabel('Текст запроса').fill('Новая заявка на 20 л');
    await card.getByRole('button', { name: 'Отправить', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Демоотправка закупки' })).toContainText('Волна и зерно');
    const originalJob = (await (await page.request.get(source + '/dispatch')).json()).job;
    const nextJob = (await (await page.request.get(draftPath + '/dispatch')).json()).job;
    expect(originalJob.text).toBe('Первый запрос');
    expect(nextJob.id).not.toBe(originalJob.id);
    expect(nextJob.text).toBe('Новая заявка на 20 л');
    await page.getByRole('button', { name: 'Все закупки' }).click();
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: name + ' · повтор', exact: true })).toHaveCount(1);
  } finally {
    for (const draftId of draftIds) await page.request.delete(root + '/' + draftId);
    await page.request.delete(source);
  }
});
