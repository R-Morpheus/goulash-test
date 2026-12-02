import { expect, test, type Locator, type Page } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

async function selectWaterSuppliers(page: Page) {
  await page.goto('/?q=вода&destination=kazan&unit=l&quantity=20#catalog');
  for (const name of ['Волна и зерно', 'Белый амбар']) {
    const card = page.getByRole('article').filter({ has: page.getByRole('link', { name, exact: true }) });
    await card.getByRole('checkbox').check();
  }
}

async function createFromDialog(page: Page, form: Locator, name: string) {
  await form.getByLabel('Название новой закупки').fill(name);
  const pending = page.waitForResponse(r => r.url().endsWith('/api/v1/purchases') && r.request().method() === 'POST');
  await form.getByRole('button', { name: 'Создать и добавить' }).click();
  const response = await pending;
  expect(response.status()).toBe(201);
  return '/api/v1/purchases/' + (await response.json()).id;
}

test('из отдельной страницы сравнения сохраняется предложение выбранной колонки с параметрами партии', async ({ page }) => {
  await selectWaterSuppliers(page);
  await page.getByRole('navigation').getByRole('link', { name: /^Сравнение/ }).click();
  const column = page.getByRole('columnheader', { name: /Белый амбар/ });
  await column.getByRole('button', { name: /В закупку/ }).click();
  const form = page.getByRole('dialog', { name: 'Сохранить в закупку' });
  await expect(form).toContainText('Белый амбар · Вода питьевая негазированная');
  const path = await createFromDialog(page, form, 'Вода на мероприятие');
  try {
    await form.getByRole('button', { name: 'Открыть закупку' }).click();
    await expect(page.getByRole('heading', { name: 'Вода на мероприятие' })).toBeVisible();
    await expect(page.getByRole('article', { name: 'Белый амбар' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await (await page.request.get(path)).json()).toMatchObject({
      query: 'вода', destination: 'kazan', quantity: 20, unit: 'l', candidateCount: 1,
      candidates: [{ offer: { id: 'demo-belyi-ambar-water' }, supplier: { id: 'demo-belyi-ambar' } }],
    });
  } finally { await page.request.delete(path); }
});

test('из окна сравнения можно отменить сохранение или открыть закупку без оставшегося диалога', async ({ page }) => {
  await selectWaterSuppliers(page);
  const opener = page.getByRole('button', { name: 'Сравнить (2)', exact: true });
  await opener.click();
  const comparison = page.getByRole('dialog', { name: 'Сравнение предложений' });
  const action = comparison.getByRole('columnheader', { name: /Белый амбар/ }).getByRole('button', { name: /В закупку/ });
  await action.focus();
  await page.keyboard.press('Enter');
  const form = page.getByRole('dialog', { name: 'Сохранить в закупку' });
  await expect(form.getByLabel('Название новой закупки')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);
  await expect(action).toBeFocused();
  await expect(comparison.getByRole('columnheader').getByRole('link')).toHaveText(['Волна и зерно', 'Белый амбар']);
  await page.keyboard.press('Escape');
  await expect(comparison).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect((await (await page.request.get('/api/v1/purchases')).json()).items).toHaveLength(0);

  await opener.click();
  await action.click();
  const path = await createFromDialog(page, form, 'Из окна сравнения');
  try {
    await form.getByRole('button', { name: 'Открыть закупку' }).click();
    await expect(page.getByRole('heading', { name: 'Из окна сравнения' })).toBeVisible();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
  } finally { await page.request.delete(path); }
});

test('из сравнения закупки можно сохранить замену и увидеть нового поставщика в составе', async ({ page }) => {
  const api = page.request;
  const name = 'Вода для столовой';
  const created = await api.post('/api/v1/purchases', {
    data: { name, query: 'вода', destination: 'moscow', quantity: 10, unit: 'l', offerId: 'demo-volna-water' },
  });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const path = '/api/v1/purchases/' + id;
  try {
    expect((await api.put(path + '/candidates/demo-belyi-ambar', { data: { offerId: 'demo-belyi-ambar-water' } })).ok()).toBe(true);
    await page.goto('/#purchases/' + id);
    const note = page.getByRole('article', { name: 'Волна и зерно' }).getByLabel('Заметка');
    await note.fill('Перезвонить до обеда');
    await page.getByRole('button', { name: 'Сравнить поставщиков', exact: true }).click();
    const comparison = page.getByRole('dialog', { name: 'Сравнение предложений' });
    await comparison.getByRole('button', { name: 'Заменить Белый амбар', exact: true }).click();
    await comparison.getByRole('combobox', { name: 'Новый поставщик' }).click();
    await comparison.getByRole('option', { name: /Невский припас.*Вода/ }).click();
    const replacement = comparison.getByRole('columnheader', { name: /Невский припас/ });
    await replacement.getByRole('button', { name: /В закупку/ }).click();
    const form = page.getByRole('dialog', { name: 'Сохранить в закупку' });
    await expect(form.getByRole('radio', { name, exact: true })).toBeChecked();
    await form.getByRole('button', { name: 'Добавить в закупку', exact: true }).click();
    await form.getByRole('button', { name: 'Продолжить сравнение' }).click();
    await expect(replacement).toContainText('Сохранено в закупке');
    await replacement.getByRole('button', { name: /В закупку/ }).click();
    await expect(form.getByRole('radio', { name, exact: true })).toBeDisabled();
    await expect(form.getByRole('radio', { name: 'Создать новую закупку' })).toBeChecked();
    await form.getByRole('button', { name: 'Отмена' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('article', { name: 'Невский припас' })).toBeVisible();
    await expect(page.getByRole('article', { name: 'Белый амбар' })).toBeVisible();
    await expect(note).toHaveValue('Перезвонить до обеда');
    const detail = await (await api.get(path)).json();
    expect(detail.candidateCount).toBe(3);
    expect(detail.candidates).toContainEqual(expect.objectContaining({
      offer: expect.objectContaining({ id: 'demo-neva-baza-water' }),
    }));
  } finally { await api.delete(path); }
});
