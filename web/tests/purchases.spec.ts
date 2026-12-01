import { expect, test, type Page } from '@playwright/test';

function offerCard(page: Page, supplier: RegExp) {
  return page.getByRole('article').filter({ has: page.getByRole('checkbox', { name: supplier }) });
}

async function saveOffer(page: Page, supplier: RegExp, name: string, existing = false) {
  await offerCard(page, supplier).getByRole('button', { name: 'Добавить в закупку' }).click();
  const dialog = page.getByRole('dialog', { name: 'Сохранить в закупку' });
  if (existing) {
    await dialog.getByRole('combobox', { name: 'Куда сохранить' }).click();
    await dialog.getByRole('option', { name, exact: true }).click();
  }
  else await dialog.getByLabel('Название закупки').fill(name);
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await dialog.getByRole('button', { name: 'Открыть закупку' }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

test('закупщик сохраняет двух поставщиков, возвращается к заметке и копирует запрос', async ({ page, context, baseURL }) => {
  const name = 'Какао для декабрьской выпечки';
  const note = 'Уточнить доставку до склада к пятнице.';
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL!).origin });
  await page.goto('/?q=какао&destination=kazan&unit=kg&quantity=10#catalog');
  // Saving an offer uses the search that produced it, even if a new search is still being typed.
  await page.getByRole('spinbutton', { name: 'Объём' }).fill('90');
  await saveOffer(page, /Ингерман/i, name);
  const id = new URL(page.url()).hash.split('/')[1];
  try {
    const candidate = page.getByRole('article', { name: /Ингерман/i });
    await candidate.getByRole('combobox', { name: 'Статус контакта' }).click();
    await page.getByRole('option', { name: 'Ждём КП' }).click();
    await candidate.getByLabel('Заметка').fill(note);
    await candidate.getByRole('button', { name: 'Сохранить изменения' }).click();
    await expect(candidate).toContainText('Изменения сохранены');
    await page.reload();
    await expect(candidate.getByLabel('Статус контакта')).toHaveText('Ждём КП');
    await expect(candidate.getByLabel('Заметка')).toHaveValue(note);

    await candidate.getByRole('button', { name: 'Сохранённые условия' }).click();
    await expect(page.getByRole('dialog')).toContainText('Дата прайса');
    await page.keyboard.press('Escape');
    await candidate.getByRole('button', { name: 'Подготовить запрос' }).click();
    const draft = page.getByLabel('Текст запроса');
    await expect(draft).toHaveValue(/10\s*кг/i);
    await expect(draft).toHaveValue(/Казан/i);
    await expect(draft).toHaveValue(/доставк/i);
    const message = await draft.inputValue();
    await page.getByRole('button', { name: 'Скопировать запрос' }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(message);

    await page.getByRole('link', { name: 'Каталог', exact: true }).click();
    await saveOffer(page, /Ингерман/i, name, true);
    await expect(candidate.getByLabel('Заметка')).toHaveValue(note);
    await page.getByRole('link', { name: 'Каталог', exact: true }).click();
    await saveOffer(page, /Приправы/i, name, true);
    await expect(page.getByRole('article')).toHaveCount(2);
    await expect(candidate.getByLabel('Статус контакта')).toHaveText('Ждём КП');
  } finally {
    await page.request.delete('/api/v1/purchases/' + id);
  }
});

test('закупка открывается с телефона и доступна только в браузере владельца', async ({ page, browser, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await saveOffer(page, /Ингерман/i, 'Мобильная закупка');
  const url = page.url();
  const id = new URL(url).hash.split('/')[1];
  const api = '/api/v1/purchases/' + id;
  const visitor = await browser.newContext({ baseURL });
  try {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const second = await visitor.newPage();
    await second.goto(url);
    await expect(second.getByRole('alert')).toContainText('недоступн');
    await expect(second.getByRole('heading', { name: 'Мобильная закупка' })).toHaveCount(0);
    const list = await visitor.request.get('/api/v1/purchases');
    expect(list.status()).toBe(200);
    expect((await list.json()).items).toEqual([]);
    expect((await visitor.request.get(api)).status()).toBe(404);
    expect((await visitor.request.patch(api + '/candidates/ingerman', { data: { version: 1, note: 'Другая запись' } })).status()).toBe(404);
    expect((await visitor.request.delete(api)).status()).toBe(404);
    expect((await page.request.get(api)).status()).toBe(200);
    await page.getByRole('button', { name: 'Удалить закупку', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Удалить закупку', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Мои закупки', exact: true })).toBeVisible();
    expect((await page.request.get(api)).status()).toBe(404);
  } finally {
    await visitor.close();
    await page.request.delete(api);
  }
});

test('две вкладки показывают конфликт и позволяют сохранить только выбранные правки', async ({ page, context }) => {
  await page.goto('/');
  const card = offerCard(page, /Ингерман/i);
  await card.getByRole('button', { name: 'Подробнее' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Добавить в закупку' }).click();
  const dialog = page.getByRole('dialog', { name: 'Сохранить в закупку' });
  await dialog.getByLabel('Название закупки').fill('Переговоры в двух вкладках');
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await dialog.getByRole('button', { name: 'Открыть закупку' }).click();
  const editor = page.getByRole('article', { name: /Ингерман/i });
  await expect(editor).toBeVisible();
  const url = page.url();
  const id = new URL(url).hash.split('/')[1];
  const other = await context.newPage();
  try {
    await other.goto(url);
    const stale = other.getByRole('article', { name: /Ингерман/i });
    await stale.getByLabel('Заметка').fill('Отправить спецификацию.');
    await editor.getByRole('combobox', { name: 'Статус контакта' }).click();
    await page.getByRole('option', { name: 'Ждём КП' }).click();
    await editor.getByRole('button', { name: 'Сохранить изменения' }).click();
    await expect(editor).toContainText('Изменения сохранены');
    await stale.getByRole('button', { name: 'Сохранить изменения' }).click();
    await expect(stale.getByRole('alert')).toContainText('Ждём КП');
    await expect(stale.getByLabel('Заметка')).toHaveValue('Отправить спецификацию.');
    await stale.getByRole('button', { name: 'Сохранить мою версию' }).click();
    await expect(stale).toContainText('Изменения сохранены');
    await page.reload();
    await expect(editor.getByLabel('Статус контакта')).toHaveText('Ждём КП');
    await expect(editor.getByLabel('Заметка')).toHaveValue('Отправить спецификацию.');
    await editor.getByRole('button', { name: 'Убрать поставщика' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Убрать поставщика' }).click();
    await expect(page.getByRole('heading', { name: 'В закупке пока нет поставщиков' })).toBeVisible();
  } finally {
    await other.close();
    await page.request.delete('/api/v1/purchases/' + id);
  }
});
