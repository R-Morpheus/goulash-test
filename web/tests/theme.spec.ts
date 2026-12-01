import { expect, test, type Locator, type Page } from '@playwright/test';

function themeButton(page: Page) {
  return page.getByRole('button', { name: 'Тёмная тема', exact: true });
}

async function expectTheme(page: Page, theme: 'light' | 'dark') {
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(themeButton(page)).toHaveAttribute('aria-pressed', String(theme === 'dark'));
}

test('тема первого визита следует настройке браузера и меняется вместе с ней', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expectTheme(page, 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expectTheme(page, 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectTheme(page, 'dark');
});

test('выбор темы доступен на телефоне, сохраняется после перезагрузки и обновляет другие вкладки', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expectTheme(page, 'light');
  await expect(themeButton(page)).toBeInViewport();

  const other = await context.newPage();
  await other.emulateMedia({ colorScheme: 'light' });
  await other.goto('/#purchases');
  await expectTheme(other, 'light');
  await themeButton(page).click();
  await expectTheme(other, 'dark');
  await page.reload();
  await expectTheme(page, 'dark');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await themeButton(other).press('Space');
  await expectTheme(other, 'light');
  await expectTheme(page, 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expectTheme(page, 'light');
});

// Measure displayed colours, including transparent inputs over the form and options in a portal.
async function contrastAgainstBackground(element: Locator, property: 'color' | 'borderTopColor' = 'color') {
  return element.evaluate((node, property) => {
    const canvas = document.createElement('canvas').getContext('2d')!;
    const backgrounds = [];
    for (let ancestor: Element | null = node; ancestor; ancestor = ancestor.parentElement) {
      backgrounds.push(getComputedStyle(ancestor).backgroundColor);
    }
    function paint(color: string) {
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
    }
    function luminance() {
      const [r, g, b] = Array.from(canvas.getImageData(0, 0, 1, 1).data, value => {
        const channel = value / 255;
        return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
      });
      return .2126 * r + .7152 * g + .0722 * b;
    }
    backgrounds.reverse().forEach(paint);
    const background = luminance();
    paint(getComputedStyle(node)[property]);
    const foreground = luminance();
    return { lightText: foreground > background,
      ratio: (Math.max(foreground, background) + .05) / (Math.min(foreground, background) + .05) };
  }, property);
}

for (const theme of ['light', 'dark'] as const) {
  test('тонкий клавиатурный фокус и читаемые поля поиска при теме ' + theme, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.goto('/');
    await expectTheme(page, theme);
    const form = page.getByRole('search');
    const product = form.getByRole('searchbox');
    const city = form.getByRole('combobox', { name: 'Куда доставить' });
    const quantity = form.getByRole('spinbutton');
    const units = form.getByRole('combobox', { name: 'Единица' });

    const focusedBorders: string[] = [];
    for (const [field, next] of [[product, city], [quantity, units]]) {
      const frame = field.locator('..');
      const restingBorder = await frame.evaluate(node => getComputedStyle(node).borderTopColor);
      await next.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(field).toBeFocused();
      await expect(frame).not.toHaveCSS('border-top-color', restingBorder);
      const border = await contrastAgainstBackground(frame, 'borderTopColor');
      expect(border.ratio).toBeGreaterThanOrEqual(3);
      const stroke = await frame.evaluate(node => {
        const style = getComputedStyle(node);
        return { width: Math.max(parseFloat(style.borderTopWidth), parseFloat(style.outlineWidth)), color: style.borderTopColor };
      });
      expect(stroke.width).toBeLessThanOrEqual(2);
      focusedBorders.push(stroke.color);
    }

    await units.press('Enter');
    for (const border of focusedBorders) await expect(units).toHaveCSS('border-top-color', border);
    const option = page.getByRole('option', { selected: true });
    await expect(option).toBeVisible();
    for (const element of [product, quantity, units, option]) {
      const contrast = await contrastAgainstBackground(element);
      expect(contrast.ratio).toBeGreaterThanOrEqual(4.5);
      expect(contrast.lightText).toBe(theme === 'dark');
    }
  });
}
