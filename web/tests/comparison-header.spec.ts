import { expect, test } from '@playwright/test';

for (const { width, colorScheme, modal } of [
  { width: 1440, colorScheme: 'dark', modal: false },
  { width: 375, colorScheme: 'light', modal: true },
] as const) {
  test(`крестик остаётся в правом верхнем углу колонки при ширине ${width}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 812 });
    await page.goto('/?q=йогурт#catalog');
    const checks = page.getByRole('article').getByRole('checkbox');
    for (let i = 0; i < 3; i++) await checks.nth(i).check();
    if (modal) await page.getByRole('button', { name: 'Сравнить (3)', exact: true }).click();
    else await page.getByRole('navigation').getByRole('link', { name: /^Сравнение/ }).click();

    const table = page.getByRole('region', { name: 'Таблица сравнения' });
    const columns = table.getByRole('columnheader');
    await expect(columns).toHaveCount(4);
    for (let i = 1; i < 4; i++) {
      const header = columns.nth(i);
      const button = header.getByRole('button', { name: /^Убрать из сравнения:/ });
      await expect(header.getByText('Демо', { exact: true })).toBeVisible();
      const cell = (await header.boundingBox())!;
      const close = (await button.boundingBox())!;
      const name = (await header.getByRole('link').boundingBox())!;
      expect(close.y - cell.y).toBeLessThanOrEqual(16);
      expect(cell.x + cell.width - close.x - close.width).toBeLessThanOrEqual(18);
      expect(name.y).toBeGreaterThanOrEqual(close.y + close.height);
    }

    const first = columns.nth(1);
    const removedName = await first.getByRole('link').innerText();
    await first.getByRole('button', { name: /^Убрать из сравнения:/ }).press('Enter');
    await expect(columns).toHaveCount(3);
    await expect(table.getByRole('link', { name: removedName, exact: true })).toHaveCount(0);
    await expect(columns.nth(1).getByRole('button', { name: /^Убрать из сравнения:/ })).toBeFocused();
  });
}
