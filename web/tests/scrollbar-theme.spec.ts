import { expect, test, type Locator } from '@playwright/test';

function scrollbar(element: Locator) {
  return element.evaluate(node => ({
    width: getComputedStyle(node, '::-webkit-scrollbar').width,
    height: getComputedStyle(node, '::-webkit-scrollbar').height,
    thumb: getComputedStyle(node, '::-webkit-scrollbar-thumb').backgroundColor,
    track: getComputedStyle(node, '::-webkit-scrollbar-track').backgroundColor,
  }));
}

test('полосы прокрутки страницы и таблицы следуют теме и системной контрастности', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto('/?q=вода&destination=kazan&unit=l&quantity=20#catalog');
  const root = page.locator('html');
  const light = await scrollbar(root);
  expect(light.width).toBe('12px');
  expect(light.height).toBe('12px');
  expect(light.thumb).not.toBe(light.track);

  await page.getByRole('button', { name: 'Тёмная тема', exact: true }).click();
  const dark = await scrollbar(root);
  expect(dark.thumb).not.toBe(light.thumb);
  expect(dark.track).not.toBe(light.track);
  expect(dark.thumb).not.toBe(dark.track);

  await page.getByRole('button', { name: 'Сравнить 10 поставщиков' }).click();
  const table = page.getByRole('dialog').getByRole('region', { name: 'Таблица сравнения' });
  await expect(table.getByRole('columnheader')).toHaveCount(11);
  const nested = await scrollbar(table);
  expect(nested.width).toBe(dark.width);
  expect(nested.height).toBe(dark.height);
  expect(nested.track).toBe(dark.track);
  expect(nested.thumb).not.toBe(dark.track);
  expect(nested.thumb).not.toBe('rgba(0, 0, 0, 0)');

  await page.emulateMedia({ forcedColors: 'active' });
  await expect(root).toHaveCSS('scrollbar-color', 'auto');
  expect((await scrollbar(table)).width).not.toBe(dark.width);
});
