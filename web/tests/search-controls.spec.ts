import { expect, test } from '@playwright/test';

test('сброс очищает поиск, черновик и сравнение, история восстанавливает применённые фильтры', async ({ page }) => {
  const prior = '/?q=какао&destination=kazan&category=bakery-ingredients&offerUnit=kg&quantity=5&unit=kg#catalog';
  await page.goto(prior);
  const search = page.getByRole('search');
  const text = search.getByRole('searchbox');
  const reset = search.getByRole('button', { name: 'Сбросить', exact: true });
  const result = page.getByRole('region', { name: 'Предложения', exact: true });
  await result.getByRole('checkbox').first().check();
  await text.fill('несохранённый запрос');
  await reset.click();
  await expect(page).toHaveURL(url => url.search === '?q=' && url.hash === '#catalog');
  await expect(text).toHaveValue('');
  await expect(search.getByRole('spinbutton')).toHaveValue('');
  await expect(search.getByRole('combobox', { name: 'Куда доставить' })).toHaveText('Все направления');
  await expect(search.getByRole('combobox', { name: 'Единица' })).toHaveText('Все единицы');
  await expect(result.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await expect(result.getByRole('heading', { name: 'Вода питьевая негазированная' }).first()).toBeVisible();

  // An unsubmitted draft can exist while the applied search is already empty.
  await result.getByRole('checkbox').first().check();
  await text.fill('другой черновик');
  await reset.click();
  await expect(text).toHaveValue('');
  await expect(result.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await page.reload();
  await expect(text).toHaveValue('');
  await page.goBack();
  await expect(text).toHaveValue('какао');
  await expect(search.getByRole('spinbutton')).toHaveValue('5');
  await expect(search.getByRole('combobox', { name: 'Куда доставить' })).toHaveText('Казань');
  await expect(page).toHaveURL(url => url.searchParams.get('category') === 'bakery-ingredients');
});

for (const width of [1280, 360]) {
  test('окно предложения сохраняет интервалы и открывает профиль при ширине ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/?q=агар&destination=kazan&quantity=5&unit=kg#catalog');
    const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Агар-агар 900', exact: true }) });
    await card.getByRole('button', { name: 'Подробнее' }).click();
    const dialog = page.getByRole('dialog');
    const save = dialog.getByRole('button', { name: 'Добавить в закупку' });
    const section = dialog.getByRole('heading', { name: 'Поставщик', exact: true });
    const profile = dialog.getByRole('link', { name: 'Профиль и ассортимент' });
    const boxes = await Promise.all([dialog.locator('.om-quote'), save, section, profile].map(el => el.boundingBox()));
    if (boxes.some(box => !box)) throw new Error('В окне должны быть видны цена, действие, заголовок и профиль.');
    const [priceBox, saveBox, headingBox, profileBox] = boxes.map(box => box!);
    expect(saveBox.y - priceBox.y - priceBox.height).toBeCloseTo(16, 0);
    expect(headingBox.y - saveBox.y - saveBox.height).toBeCloseTo(24, 0);
    expect(profileBox.y - headingBox.y - headingBox.height).toBeCloseTo(12, 0);
    expect(profileBox.height).toBeGreaterThanOrEqual(44);
    await expect(profile).toHaveAttribute('href', '#supplier/pripravy-optom');
    await profile.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#supplier\/pripravy-optom$/);
    await expect(page.getByRole('heading', { name: 'Приправы-Оптом.ру' })).toBeVisible();
    await page.goBack();
    await expect(card).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const search = page.getByRole('search');
    await search.getByRole('button', { name: 'Сбросить' }).click();
    await expect(search.getByRole('searchbox')).toHaveValue('');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
