import { expect, test, type Page } from '@playwright/test';
import type { Offer, Supplier } from '../src/offers/model';

function card(page: Page, supplier: RegExp) {
  return page.getByRole('article').filter({ has: page.getByRole('checkbox', { name: supplier }) });
}

function rub(kopecks: number) {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2,
  }).format(kopecks / 100);
}

async function submitQuantity(page: Page, quantity: string) {
  await page.getByRole('spinbutton', { name: 'Объём' }).fill(quantity);
  await page.getByRole('button', { name: 'Найти', exact: true }).click();
}

async function openComparison(page: Page) {
  await card(page, /Ингерман/i).getByRole('checkbox').check();
  await card(page, /Приправы/i).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Сравнить (2)', exact: true }).click();
  return page.getByRole('dialog', { name: 'Сравнение предложений' });
}

test('закупщик сравнивает две реальные цены на 10 кг и копирует контакт', async ({ page, context, baseURL }) => {
  const search = await page.request.get('/api/v1/offers', {
    params: { q: 'какао', destination: 'kazan', quantity: 10, unit: 'kg' },
  });
  expect(search.ok()).toBe(true);
  const { items }: { items: Offer[] } = await search.json();
  const ingredient = items.find(offer => offer.supplierId === 'pripravy-optom');
  const ingerman = items.find(offer => offer.supplierId === 'ingerman');
  if (!ingredient?.quote || !ingerman?.quote) throw new Error('Для проверки импортируйте оба каталога с ценой на 10 кг какао.');
  const supplierResponse = await page.request.get('/api/v1/suppliers/ingerman');
  expect(supplierResponse.ok()).toBe(true);
  const supplier: Supplier = await supplierResponse.json();
  expect(supplier.contactEmail).toContain('@');
  await context.setGeolocation({ latitude: 55.79, longitude: 49.12, accuracy: 80 });
  await context.grantPermissions(['geolocation', 'clipboard-read', 'clipboard-write'], { origin: new URL(baseURL!).origin });

  await page.goto('/');
  await expect(page.getByRole('searchbox', { name: 'Что закупаем' })).toHaveValue('какао');
  await expect(page.getByRole('combobox', { name: /Куда доставить/ })).toHaveText('Казань');
  await expect(card(page, /Приправы/i)).toContainText(rub(ingredient.quote.totalKopecks));
  const second = card(page, /Ингерман/i);
  await expect(second).toContainText(rub(ingerman.quote.totalKopecks));
  await expect(page.getByRole('button', { name: 'Сравнить', exact: true })).toBeDisabled();
  const comparison = await openComparison(page);
  await expect(comparison.getByRole('cell', { name: rub(ingerman.quote.totalKopecks), exact: true })).toBeVisible();
  const deliveryRow = comparison.getByRole('rowheader', { name: 'Доставка', exact: true });
  await expect(deliveryRow).toBeVisible();
  await comparison.getByLabel('Только различия').check();
  await expect(deliveryRow).toHaveCount(0);
  await expect(comparison.getByRole('rowheader', { name: 'Фасовка', exact: true })).toBeVisible();
  await comparison.getByRole('button', { name: 'Скопировать почту ' + supplier.contactEmail }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(supplier.contactEmail);
  await page.keyboard.press('Escape');
  await expect(comparison).toHaveCount(0);

  await second.getByRole('button', { name: 'Подробнее' }).click();
  const detail = page.getByRole('dialog');
  await expect(detail.getByRole('link', { name: supplier.contactEmail })).toHaveAttribute('href', 'mailto:' + supplier.contactEmail);
  const source = detail.getByRole('link', { name: 'Источник цены' });
  await expect(source).toHaveAttribute('href', ingerman.sourceUrl);
  // Verify the popup destination without depending on the external supplier's uptime.
  await context.route(ingerman.sourceUrl, route => route.fulfill({ contentType: 'text/html', body: '<title>Источник</title>' }));
  const opened = context.waitForEvent('page');
  await source.click();
  const popup = await opened;
  await expect(popup).toHaveURL(ingerman.sourceUrl);
  await popup.close();
  await detail.getByRole('button', { name: 'Закрыть окно' }).click();
  await expect(second.getByRole('checkbox')).toBeChecked();
});

test('показывает ограничения на 7 и 100 кг и цену за единицу без объёма', async ({ page }) => {
  await page.goto('/');
  const item = card(page, /Ингерман/i);
  await submitQuantity(page, '7');
  await expect(item).toContainText('Уточнить цену');
  await expect(item).toContainText(/кратность заказа.*5 кг/i);
  await submitQuantity(page, '100');
  await expect(item).toContainText(/индивидуальн/i);
  await expect(page).toHaveURL(/quantity=100/);
  await submitQuantity(page, '');
  await expect(item).toContainText('Цена за кг');
  await expect(item).not.toContainText('За 100 кг');
  await page.goBack();
  await expect(page.getByRole('spinbutton', { name: 'Объём' })).toHaveValue('100');
  await expect(item).toContainText(/индивидуальн/i);
});

test('восстанавливается из пустой выдачи и ограничивает сравнение десятью поставщиками', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('searchbox').fill('нет-такого-ингредиента-184');
  await page.getByRole('button', { name: 'Найти', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Предложений не найдено' })).toBeVisible();
  const results = page.getByRole('region', { name: 'Предложения', exact: true });
  await results.getByRole('button', { name: 'Все продукты' }).click();
  await page.getByRole('button', { name: 'Питьевая вода', exact: true }).click();
  const checks = results.getByRole('checkbox', { name: /В сравнение/ });
  await expect(checks).toHaveCount(32);
  for (let i = 0; i < 10; i++) await checks.nth(i).check();
  await expect(checks.nth(10)).toBeDisabled();
  await checks.first().uncheck();
  await expect(checks.nth(10)).toBeEnabled();
  await page.getByRole('button', { name: 'Какао-порошок', exact: true }).click();
  await expect(results.getByRole('button', { name: 'Сравнить', exact: true })).toBeDisabled();
  await expect(card(page, /Ингерман/i)).toBeVisible();
});

test('на телефоне сравнение прокручивается внутри окна и закрывается Escape', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await expect(card(page, /Ингерман/i)).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(1);
  const comparison = await openComparison(page);
  await expect(comparison).toBeVisible();
  const scroll = comparison.getByRole('region', { name: 'Таблица сравнения' });
  await expect(scroll).toBeVisible();
  expect(await scroll.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  expect(await overflow()).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await expect(comparison).toHaveCount(0);
});

test('подмена ответа поставщика: неизвестная доставка явно отмечена', async ({ page }) => {
  await page.route('**/api/v1/offers?**', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.suppliers.ingerman.deliveryScope = 'unknown';
    await route.fulfill({ response, json: data });
  });
  await page.goto('/?q=какао');
  const offer = card(page, /Ингерман/i);
  await expect(offer).toContainText('Доставку нужно уточнить');
  await offer.getByRole('button', { name: 'Подробнее' }).click();
  await expect(page.getByRole('dialog')).toContainText('Географию доставки нужно уточнить');
});

test('подмена ответа поиска: после ошибки менеджер повторяет запрос', async ({ page }) => {
  let unavailable = true;
  await page.route('**/api/v1/offers?**', route => unavailable
    ? route.fulfill({ status: 503, json: { error: 'temporary failure' } }) : route.continue());
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Не удалось загрузить каталог' })).toBeVisible();
  unavailable = false;
  await page.getByRole('button', { name: 'Повторить поиск' }).click();
  await expect(card(page, /Ингерман/i)).toBeVisible();
});
