import { expect, test, type Locator } from '@playwright/test';

test.use({ viewport: { width: 1100, height: 780 }, reducedMotion: 'reduce' });

async function center(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Ячейка сравнения не видна');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

for (const modal of [false, true]) {
  test('перетаскивание в обе стороны и клики по кнопкам ' + (modal ? 'в окне сравнения' : 'на странице сравнения'), async ({ page }) => {
    await page.goto('/?q=вода&destination=kazan&unit=l&quantity=20#catalog');
    await page.getByRole('button', { name: 'Сравнить 10 поставщиков' }).click();
    const dialog = page.getByRole('dialog', { name: 'Сравнение предложений' });
    if (!modal) {
      await dialog.getByRole('button', { name: 'Закрыть окно' }).click();
      await page.getByRole('navigation').getByRole('link', { name: /^Сравнение/ }).click();
    }
    const region = page.getByRole('region', { name: 'Таблица сравнения' });
    const headers = region.getByRole('columnheader');
    await expect(headers).toHaveCount(11);
    const cell = region.getByRole('cell').nth(1);
    await cell.hover();
    await expect(cell).toHaveCSS('cursor', 'grab');
    const remove = headers.nth(2).getByRole('button', { name: /^Убрать из сравнения:/ });
    const origin = { x: (await center(remove)).x, y: (await center(cell)).y };
    const offset = () => region.evaluate(el => el.scrollLeft);
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await page.mouse.move(origin.x - 3, origin.y);
    expect(await offset()).toBe(0);
    await page.mouse.move(origin.x - 215, origin.y, { steps: 5 });
    await expect.poll(offset).toBeGreaterThan(205);
    await expect(region).toHaveCSS('cursor', 'grabbing');
    // Release on a column control: only an actual click may remove that supplier.
    const control = await center(remove);
    await page.mouse.move(control.x, control.y);
    await page.mouse.up();
    await expect(headers).toHaveCount(11);
    expect(await region.evaluate(el => el.hasAttribute('data-dragging'))).toBe(false);

    await page.mouse.move(origin.x - 215, origin.y);
    await page.mouse.down();
    await page.mouse.move(origin.x, origin.y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(offset).toBe(0);
    await remove.click();
    await expect(headers).toHaveCount(10);
  });
}

test('курсор меняется при появлении и исчезновении горизонтальной прокрутки', async ({ page }) => {
  await page.goto('/?q=вода#catalog');
  const checkboxes = page.getByRole('article').getByRole('checkbox');
  await checkboxes.nth(0).check();
  await checkboxes.nth(1).check();
  await page.getByRole('navigation').getByRole('link', { name: /^Сравнение/ }).click();
  const region = page.getByRole('region', { name: 'Таблица сравнения' });
  const price = region.getByRole('cell').first();
  await expect(price).not.toHaveCSS('cursor', 'grab');
  await page.setViewportSize({ width: 390, height: 780 });
  await expect(price).toHaveCSS('cursor', 'grab');
  await page.setViewportSize({ width: 1100, height: 780 });
  await expect(price).not.toHaveCSS('cursor', 'grab');
});
