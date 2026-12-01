import { expect, test } from '@playwright/test';

test('повтор после потери подтверждения открывает ту же закупку', async ({ page }) => {
  const api = '/api/v1/purchases';
  const name = 'Вода для переговорной';
  await page.goto('/?q=вода&destination=kazan&unit=l&quantity=20#catalog');
  const supplier = page.getByRole('article').filter({ has: page.getByRole('link', { name: 'Волна и зерно' }) });
  await supplier.getByRole('button', { name: 'Добавить в закупку' }).click();
  const dialog = page.getByRole('dialog', { name: 'Сохранить в закупку' });
  await dialog.getByLabel('Название новой закупки').fill(name);
  const save = dialog.getByRole('button', { name: 'Создать и добавить' });
  let committedId = '';
  const createdIds = new Set<string>();
  try {
    await page.route('**' + api, async route => {
      const created = await route.fetch();
      expect(created.status()).toBe(201);
      committedId = (await created.json()).id;
      createdIds.add(committedId);
      await route.abort('failed'); // The database commit succeeded, but the browser never received the response.
    }, { times: 1 });
    await save.click();
    await expect(dialog.getByRole('alert')).toContainText('Не удалось связаться с сервисом');
    await expect(dialog.getByLabel('Название новой закупки')).toHaveValue(name);
    expect(committedId).toBeTruthy();

    const retryResponse = page.waitForResponse(response =>
      new URL(response.url()).pathname === api && response.request().method() === 'POST');
    await save.click();
    const retried = await retryResponse;
    expect(retried.status()).toBe(201);
    createdIds.add((await retried.json()).id);
    const openPurchase = dialog.getByRole('button', { name: 'Открыть закупку' });
    await expect(openPurchase).toBeFocused();
    await openPurchase.click();
    await expect(page).toHaveURL(url => url.hash === '#purchases/' + committedId);
    await expect(page.getByRole('article', { name: 'Волна и зерно' })).toBeVisible();
    await page.getByRole('link', { name: 'Мои закупки', exact: true }).click();
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(1);
  } finally {
    // Each ID comes from a successful POST made by this test, including a possible duplicate.
    for (const id of createdIds) {
      expect((await page.request.delete(api + '/' + id)).status()).toBe(204);
    }
  }
});
