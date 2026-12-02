import { expect, test } from '@playwright/test';

const waterSearch = '/?q=вода&destination=kazan&unit=l&quantity=20#catalog';

test('товар и поставщик сохраняются независимо и остаются доступны из избранного', async ({ page, context }) => {
  await page.goto(waterSearch);
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: 'Волна и зерно', exact: true }) });
  await card.getByRole('button', { name: /Добавить товар в избранное/ }).click();
  await card.getByRole('link', { name: 'Волна и зерно', exact: true }).click();
  await page.getByRole('button', { name: /Добавить поставщика в избранное/ }).click();
  await page.getByRole('link', { name: 'Избранное', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Избранное', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Поставщики\s*1/ }).click();
  const supplier = page.getByRole('article', { name: 'Волна и зерно' });
  await expect(supplier.getByRole('link', { name: 'Профиль и ассортимент' })).toHaveAttribute('href', '#supplier/demo-volna');
  await supplier.getByRole('button', { name: /Убрать поставщика из избранного/ }).click();
  await expect(page.getByRole('heading', { name: 'Пока нет избранных поставщиков' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /Товары\s*1/ }).click();
  const product = page.getByRole('article', { name: /Вода питьевая/ });
  await product.getByRole('button', { name: 'Подробнее' }).click();
  await expect(page.getByRole('dialog')).toContainText('Цены по объёму');
  await page.getByRole('dialog').getByRole('button', { name: 'Добавить в закупку' }).click();
  await expect(page.getByRole('dialog', { name: 'Сохранить в закупку' })).toBeVisible();
  await page.keyboard.press('Escape');
  const other = await context.newPage();
  await other.goto('/#favorites');
  await other.getByRole('button', { name: /Убрать товар из избранного/ }).click();
  await expect(page.getByRole('heading', { name: 'Пока нет избранных товаров' })).toBeVisible();
});

test('недоступный товар сохраняет название и допускает удаление, сбой запроса можно повторить', async ({ page }) => {
  await page.goto(waterSearch);
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: 'Волна и зерно', exact: true }) });
  await card.getByRole('button', { name: 'Подробнее' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Добавить товар в избранное/ }).click();
  await page.keyboard.press('Escape');
  let status = 503;
  await page.route('**/api/v1/offers/demo-volna-water', route => route.fulfill({ status, body: '{}' }));
  await page.getByRole('link', { name: 'Избранное', exact: true }).click();
  const saved = page.getByRole('article', { name: /Вода питьевая/ });
  await expect(saved).toContainText('Не удалось обновить данные');
  status = 404;
  await saved.getByRole('button', { name: 'Повторить загрузку' }).click();
  await expect(saved).toContainText('Товар больше недоступен');
  await expect(saved.getByRole('button', { name: 'В закупку' })).toHaveCount(0);
  await saved.getByRole('button', { name: /Убрать товар из избранного/ }).click();
  await expect(page.getByRole('heading', { name: 'Пока нет избранных товаров' })).toBeVisible();
});
