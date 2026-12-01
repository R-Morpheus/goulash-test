import { expect, test, type Page } from '@playwright/test';

async function expectCatalogTop(page: Page) {
  await expect(page.getByRole('heading', { name: 'Поиск поставщиков' })).toBeInViewport();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
}

test('прямая ссылка, навигация и повторный переход из футера ведут к началу каталога', async ({ page }) => {
  await page.goto('/?q=вода&quantity=20&unit=l#catalog');
  await expect(page.getByRole('article').first()).toBeVisible();
  await expectCatalogTop(page);
  const query = page.getByRole('searchbox', { name: 'Что закупаем' });
  await query.fill('Молоко');
  await page.getByRole('link', { name: 'Мои закупки', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Мои закупки' })).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Каталог', exact: true }).click();
  await expectCatalogTop(page);
  await expect(query).toHaveValue('Молоко');
  await expect(page).toHaveURL(url => url.searchParams.get('q') === 'вода' && url.hash === '#catalog');

  const footerBrand = page.getByRole('contentinfo').getByRole('link', { name: 'Goulash, перейти к каталогу' });
  await footerBrand.scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await footerBrand.click();
  await expectCatalogTop(page);
  await expect(query).toHaveValue('Молоко');
});

test('на телефоне документация доступна в футере и ведёт в Swagger', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/#purchases');
  await expect(page.getByRole('banner').getByRole('link', { name: 'Документация API' })).toHaveCount(0);
  const docs = page.getByRole('contentinfo').getByRole('link', { name: 'Документация API' });
  await expect(docs).toHaveAttribute('href', '/docs/');
  await docs.scrollIntoViewIfNeeded();
  await expect(docs).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await docs.click();
  await expect(page).toHaveURL(/\/docs\/$/);
  await expect(page.getByRole('heading', { name: /Goulash · API каталога поставщиков/ })).toBeVisible();
});
