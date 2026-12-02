import { expect, test, type Page } from '@playwright/test';
import type { Offer, Supplier } from '../src/offers/model';

const water = '/?q=вода&destination=kazan&unit=l&quantity=20#catalog';

async function choose(page: Page, label: string, value: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: value, exact: true }).click();
}

test('серверная сортировка применяется ко всему поиску, количество и порядок запоминаются', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto(water);
  const cards = page.getByRole('region', { name: 'Предложения', exact: true }).getByRole('article');
  await choose(page, 'Показывать по', '10');
  await expect(cards).toHaveCount(10);
  for (const [sort, title] of [['rating', 'Выше рейтинг'], ['reviews', 'Больше отзывов'], ['recent', 'Сначала свежие прайсы'], ['orders', 'Больше заказов']]) {
    const changed = page.waitForResponse(r => {
      const url = new URL(r.url());
      return url.pathname === '/api/v1/offers' && url.searchParams.get('sort') === sort && url.searchParams.get('limit') === '10';
    });
    await choose(page, 'Сортировка', title);
    const response = await changed;
    expect(response.ok()).toBe(true);
    const result: { items: Offer[]; suppliers: Record<string, Supplier> } = await response.json();
    await expect(cards.locator('.supplier-name')).toHaveText(result.items.map(offer => result.suppliers[offer.supplierId].name));
  }
  await page.getByRole('button', { name: 'Показать ещё' }).click();
  await expect(cards).toHaveCount(20);
  const counts = (await cards.locator('.card-orders').allTextContents()).map(text => Number(text.replace(/[^\d]/g, '')));
  expect(counts[0]).toBeGreaterThan(0);
  expect(counts).toEqual([...counts].sort((a, b) => b - a));
  await page.reload();
  await expect(cards).toHaveCount(10);
  await expect(page.getByRole('combobox', { name: 'Сортировка' })).toHaveText('Больше заказов');
  await expect(page.getByRole('combobox', { name: 'Показывать по' })).toHaveText('10');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('уменьшение размера выдачи сохраняет выбранную дальнюю колонку, не раскрывая скрытые карточки', async ({ page }) => {
  await page.goto(water);
  const cards = page.getByRole('article');
  const chosen = cards.nth(25);
  const name = await chosen.locator('.supplier-name').innerText();
  await chosen.getByRole('checkbox').check();
  await choose(page, 'Показывать по', '10');
  await expect(cards).toHaveCount(10);
  await page.getByRole('navigation').getByRole('link', { name: /^Сравнение/ }).click();
  await expect(page.getByRole('columnheader').getByRole('link')).toHaveText([name]);
  await page.getByRole('navigation').getByRole('link', { name: 'Каталог', exact: true }).click();
  await expect(cards).toHaveCount(10);
  const more = page.getByRole('button', { name: 'Показать ещё' });
  await more.click();
  await expect(cards).toHaveCount(20);
  await more.click();
  await expect(cards).toHaveCount(30);
  await expect(cards.nth(25).getByRole('checkbox')).toBeChecked();
});
