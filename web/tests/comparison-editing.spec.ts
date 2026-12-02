import { expect, test } from '@playwright/test';
import type { Offer } from '../src/offers/model';

test.use({ reducedMotion: 'reduce' });

const water = '/?q=вода&destination=kazan&unit=l&quantity=20#catalog';

test('удаление колонок пересчитывает сравнение и позволяет вернуть поставщика из пустого окна', async ({ page }) => {
  await page.goto(water);
  const names = ['Волна и зерно', 'Белый амбар', 'Невский припас'];
  const card = (name: string) => page.getByRole('article').filter({ has: page.getByRole('link', { name, exact: true }) });
  for (const name of names) await card(name).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Сравнить (3)', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Сравнение предложений' });
  const columns = dialog.getByRole('columnheader').getByRole('link');
  const remove = (name: string) => dialog.getByRole('button', { name: 'Убрать из сравнения: ' + name, exact: true });
  const diffs = dialog.getByRole('checkbox', { name: 'Только различия' });
  await diffs.check();
  await remove(names[0]).click();
  await expect(columns).toHaveText(names.slice(1));
  await expect(remove(names[1])).toBeFocused();
  // «Волна и зерно» had the lowest quote. The new first column now sets the baseline.
  await expect(dialog.getByRole('row', { name: /Разница с минимальной суммой/ }).getByRole('cell').first()).toHaveText('0 ₽');

  await remove(names[1]).press('Enter');
  await expect(columns).toHaveText([names[2]]);
  await expect(diffs).toBeDisabled();
  await expect(dialog.getByRole('rowheader', { name: 'Склад', exact: true })).toBeVisible();
  await remove(names[2]).press('Enter');
  await expect(dialog.getByRole('heading', { name: 'Сравнение пусто' })).toBeVisible();
  await expect(dialog.getByRole('table')).toHaveCount(0);
  await expect(dialog.getByRole('link', { name: 'Перейти в каталог' })).toHaveAttribute('href', '#catalog');
  const add = dialog.getByRole('button', { name: 'Добавить поставщика', exact: true });
  await expect(add).toBeFocused();
  await add.press('Enter');
  await dialog.getByRole('combobox', { name: 'Новый поставщик' }).click();
  await dialog.getByRole('option', { name: /Волна и зерно/ }).click();
  await expect(columns).toHaveText([names[0]]);
  await dialog.getByRole('button', { name: 'Закрыть окно' }).click();
  await expect(card(names[0]).getByRole('checkbox')).toBeChecked();
  for (const name of names.slice(1)) await expect(card(name).getByRole('checkbox')).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Сравнить (1)', exact: true })).toBeDisabled();
});

test('удаление из сохранённого сравнения оставляет поставщиков в закупке', async ({ page }) => {
  const request = page.request;
  const response = await request.get('/api/v1/offers', { params: { q: 'вода', destination: 'kazan', unit: 'l', quantity: 20 } });
  expect(response.ok()).toBe(true);
  const { items }: { items: Offer[] } = await response.json();
  const offers = [...new Map(items.map(item => [item.supplierId, item])).values()].slice(0, 3);
  expect(offers).toHaveLength(3);
  const created = await request.post('/api/v1/purchases', { data: {
    name: 'Сравнение поставщиков воды', query: 'вода', destination: 'kazan', unit: 'l', quantity: 20, offerId: offers[0].id,
  } });
  expect(created.status()).toBe(201);
  const path = '/api/v1/purchases/' + (await created.json()).id;
  try {
    for (const offer of offers.slice(1)) {
      expect((await request.put(path + '/candidates/' + offer.supplierId, { data: { offerId: offer.id } })).ok()).toBe(true);
    }
    await page.goto('/#' + path.slice('/api/v1/'.length));
    await page.getByRole('button', { name: 'Сравнить поставщиков' }).click();
    const dialog = page.getByRole('dialog');
    const remove = dialog.getByRole('button', { name: /^Убрать из сравнения:/ });
    await expect(remove).toHaveCount(3);
    await remove.nth(1).click();
    await expect(remove).toHaveCount(2);
    await dialog.getByRole('button', { name: 'Закрыть окно' }).click();
    await expect(page.getByRole('article')).toHaveCount(3);
    await page.getByRole('button', { name: 'Сравнить поставщиков' }).click();
    await expect(remove).toHaveCount(3);
  } finally { expect((await request.delete(path)).status()).toBe(204); }
});

test('компактный список сохраняет выбор поставщика, режим после перезагрузки и помещается на телефоне', async ({ page }) => {
  await page.setViewportSize({ width: 1120, height: 850 });
  await page.goto(water);
  const first = page.getByRole('article').first();
  const second = page.getByRole('article').nth(1);
  await first.getByRole('checkbox').check();
  const group = page.getByRole('group', { name: 'Вид предложений' });
  const grid = group.getByRole('button', { name: 'Карточки' });
  const list = group.getByRole('button', { name: 'Список' });
  await expect(grid).toHaveAttribute('aria-pressed', 'true');
  await list.focus();
  await list.press('Enter');
  await expect(list).toHaveAttribute('aria-pressed', 'true');
  await expect(first.getByRole('checkbox')).toBeChecked();
  const firstBox = await first.boundingBox();
  const secondBox = await second.boundingBox();
  expect(firstBox && secondBox && secondBox.y >= firstBox.y + firstBox.height - 2).toBe(true);
  await page.reload();
  await expect(list).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 320, height: 750 });
  await expect(first.getByRole('button', { name: 'Добавить в закупку' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await grid.click();
  await expect(grid).toHaveAttribute('aria-pressed', 'true');
  await expect(list).toHaveAttribute('aria-pressed', 'false');
});
