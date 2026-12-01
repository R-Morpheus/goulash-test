import { expect, test, type Locator } from '@playwright/test';

async function expectStackedFields(form: Locator, fieldSelector: string, count: number) {
  const fields = form.locator(fieldSelector);
  await expect(fields).toHaveCount(count);
  const bounds = await form.boundingBox();
  if (!bounds) throw new Error('Форма должна быть видна.');
  let bottom = bounds.y;
  for (const field of await fields.all()) {
    const box = await field.boundingBox();
    if (!box) throw new Error('Каждое поле должно быть видно.');
    expect(box.x).toBeCloseTo(bounds.x, 0);
    expect(box.width).toBeCloseTo(bounds.width, 0);
    expect(box.y + .5).toBeGreaterThanOrEqual(bottom);
    bottom = box.y + box.height;
  }
}

test('поиск и расчёт доставки дают каждому полю полную строку на телефоне', async ({ page }) => {
  await page.goto('/?q=#catalog');
  const form = page.getByRole('search');
  for (const width of [320, 390, 740]) {
    await page.setViewportSize({ width, height: 812 });
    await expectStackedFields(form, '.search-field', 4);
    const spareWidth = await form.getByRole('searchbox').evaluate((input: HTMLInputElement) => {
      const style = getComputedStyle(input);
      const canvas = document.createElement('canvas').getContext('2d')!;
      canvas.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
      return input.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - canvas.measureText(input.placeholder).width;
    });
    expect(spareWidth).toBeGreaterThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize({ width: 1280, height: 812 });
  const labels = await form.locator('.search-field').evaluateAll(fields => fields.map(el => el.getBoundingClientRect().top));
  expect(Math.max(...labels) - Math.min(...labels)).toBeLessThanOrEqual(2);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#supplier/demo-volna');
  await expectStackedFields(page.locator('.seller-estimate form'), '.search-field', 3);
});

test('на страницах есть подпись автора, а системный режим отключает анимацию', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/?q=вода#catalog');
  const footer = page.getByRole('contentinfo');
  await expect(footer).toContainText('Выполнено Рашидом Серазетдиновым');
  await expect(footer).toContainText('AI Engineer');
  const card = page.getByRole('article').first();
  await expect(card).toBeVisible();
  await expect.poll(() => card.evaluate(el => getComputedStyle(el).animationName)).not.toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => card.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  await card.getByRole('button', { name: 'Подробнее' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Мои закупки', exact: true }).click();
  await expect(footer).toBeVisible();
  const box = await footer.boundingBox();
  expect(box!.y + box!.height).toBeGreaterThanOrEqual(843);
});
