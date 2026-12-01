import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const password = 'Пример пароля 49!';

async function registerAccount(page: Page, email: string, city?: string) {
  await page.goto('/#account');
  await page.getByRole('button', { name: 'Зарегистрироваться' }).click();
  await page.getByRole('textbox', { name: 'Электронная почта' }).fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  if (city) {
    await page.getByRole('combobox', { name: 'Город доставки' }).click();
    await page.getByRole('option', { name: city, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await expect(page.getByRole('heading', { name: 'Профиль закупщика' })).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
}

test('город и история профиля восстанавливают доставку, а сохранённая закупка доступна только владельцу', async ({ page, browser, baseURL }) => {
  const email = `buyer-${randomUUID()}@example.test`;
  const name = 'Вода в офис';
  const guest = await page.request.post('/api/v1/purchases', { data: {
    name, query: 'вода', destination: 'kazan', quantity: 20, unit: 'l', offerId: 'demo-volna-water',
  } });
  expect(guest.status()).toBe(201);
  const { id } = await guest.json();
  const other = await browser.newContext({ baseURL, viewport: { width: 360, height: 780 } });
  const purchasePath = '/api/v1/purchases/' + id;
  try {
    await registerAccount(page, email, 'Казань');
    await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible();
    await page.getByRole('combobox', { name: 'Город доставки' }).click();
    await page.getByRole('option', { name: 'Москва', exact: true }).click();
    await page.getByRole('button', { name: 'Сохранить город' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Настройки доставки сохранены' })).toBeVisible();

    await page.getByRole('link', { name: 'Каталог', exact: true }).click();
    await page.getByRole('button', { name: 'Питьевая вода', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Куда доставить' })).toHaveText('Москва');
    await page.getByRole('link', { name: 'Волна и зерно', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Товар с доставкой' })).toContainText('Доставка до города · Москва');
    await page.getByRole('link', { name: 'Профиль', exact: true }).click();
    const history = page.getByRole('region', { name: 'История поиска', exact: true });
    await history.getByRole('button', { name: /вода.*Москва.*20 л/i }).click();
    await expect(page).toHaveURL(url => url.hash === '#catalog' && url.searchParams.get('q') === 'вода' && url.searchParams.get('destination') === 'moscow' && url.searchParams.get('quantity') === '20' && url.searchParams.get('unit') === 'l');

    // A second browser starts as a different account and then signs in as the owner.
    const second = await other.newPage();
    await registerAccount(second, `other-${randomUUID()}@example.test`);
    expect(await second.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await expect(second.getByRole('region', { name: 'История поиска' })).toContainText('Здесь появятся ваши запросы');
    await expect(second.getByRole('region', { name: /Сохранённые закупки/ })).toContainText('Здесь появятся закупки');
    expect((await other.request.get(purchasePath)).status()).toBe(404);
    await second.getByRole('button', { name: 'Выйти' }).click();
    await second.getByLabel('Электронная почта').fill(email);
    await second.getByLabel('Пароль', { exact: true }).fill(password);
    await second.getByRole('button', { name: 'Войти', exact: true }).click();
    await expect(second.getByRole('combobox', { name: 'Город доставки' })).toHaveText('Москва');
    await expect(second.getByRole('region', { name: 'История поиска' }).getByRole('button')).toContainText('вода');
    await second.getByRole('link', { name: new RegExp(name) }).click();
    await expect(second.getByRole('heading', { name, exact: true })).toBeVisible();
    await second.getByRole('link', { name: 'Профиль', exact: true }).click();
    await second.getByRole('button', { name: 'Выйти' }).click();
    await expect(second.getByRole('heading', { name: 'Вход в профиль' })).toBeVisible();
    expect((await other.request.get('/api/v1/me/history')).status()).toBe(401);
    expect((await other.request.get(purchasePath)).status()).toBe(404);
  } finally {
    await page.request.delete(purchasePath);
    await other.close();
  }
});
