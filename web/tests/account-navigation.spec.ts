import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('город профиля дополняет ссылку, явный выбор сохраняется и выход виден в соседней вкладке', async ({ page, context }) => {
  const signup = await page.request.post('/api/v1/auth/register', {
    data: { email: 'navigation-' + randomUUID() + '@example.test', password: 'Пробный пароль 42', city: 'moscow' },
  });
  expect(signup.status()).toBe(201);
  const city = page.getByRole('combobox', { name: 'Куда доставить' });
  await page.goto('/?q=вода&quantity=20&unit=l#catalog');
  await expect(city).toHaveText('Москва');
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: 'Волна и зерно' }) });
  await expect(card).toContainText('Доставка · Москва');
  await page.goto('/?q=вода&quantity=20&unit=l&destination=kazan#catalog');
  await expect(city).toHaveText('Казань');
  await city.click();
  await page.getByRole('option', { name: 'Все направления' }).click();
  await page.getByRole('button', { name: 'Найти', exact: true }).click();
  await page.reload();
  await expect(city).toHaveText('Все направления');

  await page.getByRole('link', { name: 'Профиль', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Профиль закупщика' })).toBeVisible();
  const second = await context.newPage();
  await second.goto('/#account');
  await second.getByRole('button', { name: 'Выйти' }).click();
  await expect(page.getByRole('heading', { name: 'Вход в профиль' })).toBeVisible();
  await expect(page.getByText('История поиска', { exact: true })).toHaveCount(0);
});
