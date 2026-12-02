import { expect, test, type APIRequestContext, type Locator } from '@playwright/test';
import { rub, type Offer } from '../src/offers/model';

async function waterQuote(api: APIRequestContext, city: string) {
  const response = await api.get('/api/v1/offers', {
    params: { supplierId: 'demo-volna', q: 'вода', quantity: 10, unit: 'l', destination: city },
  });
  expect(response.ok()).toBe(true);
  const { items }: { items: Offer[] } = await response.json();
  expect(items).toHaveLength(1);
  const { quote, delivery } = items[0];
  if (!quote || !delivery) throw new Error('В демокаталоге ожидаются цена воды и оценка доставки.');
  expect(delivery.estimated).toBe(true);
  expect(delivery.toCity).toBe(city);
  expect(delivery.costKopecks).toBeGreaterThan(0);
  expect(delivery.totalWithDeliveryKopecks).toBe(quote.totalKopecks + delivery.costKopecks);
  return { shipping: rub(delivery.costKopecks), total: rub(quote.totalKopecks + delivery.costKopecks) };
}

function comparisonRow(dialog: Locator, name: string) {
  return dialog.getByRole('row').filter({ has: dialog.page().getByRole('rowheader', { name, exact: true }) });
}

test('тридцать два поставщика воды, десять колонок сравнения и замена в каталоге', async ({ page, context }) => {
  await context.setGeolocation({ latitude: 55.79, longitude: 49.12, accuracy: 80 });
  await context.grantPermissions(['geolocation']);
  await page.goto('/');
  await expect(page.getByRole('button', { name: /^Место доставки:/ })).toHaveText('Казань');
  await page.getByRole('button', { name: 'Питьевая вода', exact: true }).click();
  await expect(page.getByRole('article')).toHaveCount(32);
  await page.getByRole('button', { name: 'Сравнить 10 поставщиков' }).click();
  const dialog = page.getByRole('dialog', { name: 'Сравнение предложений' });
  const supplierLinks = dialog.getByRole('columnheader').getByRole('link');
  await expect(supplierLinks).toHaveCount(10);
  const firstName = (await supplierLinks.first().innerText()).trim();
  const before = await supplierLinks.allTextContents();
  for (const [label, expected] of [
    ['Склад', /Казань|Москва|Санкт-Петербург/],
    ['Доставка до города', /₽.*Казань/],
    ['Срок доставки', /дн\./],
    ['Сумма с доставкой', /₽/],
    ['Рейтинг', /\/ 5/],
    ['Надёжность', /Надёжный|Мало отзывов|Есть замечания|Повышенный риск/],
  ] as const) {
    await expect(comparisonRow(dialog, label)).toContainText(expected);
  }
  await dialog.getByRole('button', { name: 'Заменить ' + firstName, exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Новый поставщик' }).click();
  const option = dialog.getByRole('option').filter({ hasText: 'Вода питьевая' }).first();
  const nextName = (await option.innerText()).split(' · ')[0];
  expect(before).not.toContain(nextName);
  await option.click();
  await expect(supplierLinks.first()).toHaveText(nextName);
  expect(new Set(await supplierLinks.allTextContents()).size).toBe(10);
  await page.keyboard.press('Escape');
  const card = (name: string) => page.getByRole('article').filter({ has: page.getByRole('link', { name, exact: true }) });
  await expect(card(nextName).getByRole('checkbox')).toBeChecked();
  await expect(card(firstName).getByRole('checkbox')).not.toBeChecked();
});

test('профиль на телефоне показывает ассортимент, отзывы и доставку 10 литров в выбранный город', async ({ page }) => {
  const expected = await waterQuote(page.request, 'moscow');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/?q=вода&destination=kazan&unit=l&quantity=10#catalog');
  await page.getByRole('link', { name: 'Волна и зерно', exact: true }).click();
  await expect(page).toHaveURL(/#supplier\/demo-volna$/);
  await expect(page.getByRole('heading', { name: 'Волна и зерно', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Ассортимент.*6/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Отзывы.*4,7/ })).toBeVisible();
  await expect(page.getByText('Столовая на холме', { exact: true })).toBeVisible();
  await expect(page.getByText(/Склад «Речной ряд»/)).toBeVisible();
  await page.getByRole('button', { name: /Надёжный/ }).click();
  await expect(page.getByRole('tooltip')).toContainText(/Средняя оценка/);
  const product = page.getByRole('combobox', { name: 'Товар для расчёта' });
  await product.click();
  await page.getByRole('option', { name: 'Вода питьевая негазированная' }).click();
  await page.getByRole('combobox', { name: 'Город получателя' }).click();
  await page.getByRole('option', { name: 'Москва', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Объём, л' }).fill('10');
  await page.getByRole('button', { name: 'Рассчитать', exact: true }).click();
  const estimate = page.getByRole('status').filter({ hasText: 'Товар с доставкой' });
  await expect(estimate).toContainText('Доставка до города · Москва');
  await expect(estimate).toContainText(expected.shipping);
  await expect(estimate).toContainText(expected.total);
  await expect(estimate).toContainText('Срок с учётом отгрузки');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('единицы измерения выбираются клавиатурой и фильтруют продукты без заданного объёма', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Все продукты', exact: true }).click();
  const unit = page.getByRole('combobox', { name: 'Единица', exact: true });
  await unit.focus();
  await unit.press('Enter');
  const options = page.getByRole('listbox', { name: 'Единица' });
  await expect(options.getByRole('option', { name: 'Литры' })).toBeVisible();
  await expect(options.getByRole('option', { name: 'Штуки' })).toBeVisible();
  await unit.press('End');
  await unit.press('ArrowUp');
  await unit.press('Enter');
  await expect(unit).toHaveText('Штуки');
  await expect(options).toBeHidden();
  await page.getByRole('button', { name: 'Найти', exact: true }).click();
  await expect(page).toHaveURL(/offerUnit=pcs/);
  const cards = page.getByRole('article');
  await expect(cards.first().getByRole('heading')).toHaveText('Багет пшеничный 300 г');
  await expect(cards.filter({ hasText: 'Цена за шт.' })).toHaveCount(await cards.count());
  await unit.press('ArrowUp');
  await unit.press('Escape');
  await expect(unit).toHaveText('Штуки');
});

test('замена в сохранённом сравнении пересчитывает таблицу и оставляет состав закупки и заметку', async ({ page }) => {
  const api = page.request;
  const created = await api.post('/api/v1/purchases', {
    data: { name: 'Демо · вода', query: 'вода', destination: 'moscow', quantity: 10, unit: 'l', offerId: 'demo-volna-water' },
  });
  expect(created.status()).toBe(201);
  const id: string = (await created.json()).id;
  const path = '/api/v1/purchases/' + id;
  try {
    expect((await api.put(path + '/candidates/demo-belyi-ambar', { data: { offerId: 'demo-belyi-ambar-water' } })).ok()).toBe(true);
    const before = await (await api.get(path)).json();
    await page.goto('/#purchases/' + id);
    const note = page.getByRole('article', { name: 'Волна и зерно' }).getByLabel('Заметка');
    await note.fill('Ждём ответ по доставке');
    await page.getByRole('button', { name: 'Сравнить поставщиков', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Сравнение предложений' });
    await dialog.getByRole('button', { name: 'Заменить Белый амбар', exact: true }).click();
    await dialog.getByRole('combobox', { name: 'Новый поставщик' }).click();
    await dialog.getByRole('option', { name: /Невский припас.*Вода/ }).click();
    await expect(dialog.getByRole('columnheader', { name: /Невский припас/ })).toContainText('Текущий каталог');
    await expect(dialog.getByRole('columnheader', { name: /Белый амбар/ })).toHaveCount(0);
    const risk = comparisonRow(dialog, 'Надёжность').locator('details').filter({ hasText: 'Повышенный риск' });
    await expect(risk.locator('.reputation-badge')).toHaveAttribute('data-level', 'risk');
    await risk.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(risk.locator('p')).toBeVisible();
    await expect(risk.locator('p')).toContainText('Средняя оценка ниже 3,5');
    const costs = await waterQuote(api, 'moscow');
    await expect(comparisonRow(dialog, 'Сумма с доставкой')).toContainText(costs.total);
    await page.keyboard.press('Escape');
    await expect(note).toHaveValue('Ждём ответ по доставке');
    expect(await (await api.get(path)).json()).toEqual(before);
  } finally { await api.delete(path); }
});
