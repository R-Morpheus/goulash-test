import { expect, test } from '@playwright/test';

const water = '/?q=вода&destination=kazan&unit=l&quantity=20#catalog';

for (const theme of ['light', 'dark'] as const) {
  test('панель выдачи выравнивает счётчик, вид и сравнение до и после прокрутки, тема ' + theme, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.goto(water);
    const header = page.getByRole('banner');
    const toolbar = page.locator('.results-toolbar');
    const quick = toolbar.getByRole('button', { name: 'Сравнить 10 поставщиков' });
    await expect(quick).toBeVisible();

    for (const width of [320, 360, 390, 540, 620, 740, 768, 1280]) {
      await page.setViewportSize({ width, height: 812 });
      for (const docked of [false, true]) {
        await page.evaluate(y => window.scrollTo(0, y), docked ? 1000 : 0);
        if (docked) await expect(header).toHaveAttribute('data-docked');
        else await expect(header).not.toHaveAttribute('data-docked');
        const boxes = await toolbar.evaluate(node => {
          const box = (selector: string) => {
            const rect = node.querySelector(selector)!.getBoundingClientRect();
            return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, centerY: Math.round(rect.top + rect.height / 2) };
          };
          return {
            heading: box('h2'), count: box('.result-count'), view: box('[role=group]'), action: box('.quick-compare'),
            pageWidth: document.documentElement.scrollWidth,
          };
        });
        expect(boxes.count.centerY).toBeCloseTo(boxes.heading.centerY, -1);
        expect(boxes.view.centerY).toBeCloseTo(boxes.heading.centerY, -1);
        expect(boxes.count.left).toBeGreaterThan(boxes.heading.right);
        expect(boxes.count.right).toBeLessThan(boxes.view.left);
        expect(boxes.view.right).toBeLessThanOrEqual(width);
        expect(boxes.pageWidth).toBeLessThanOrEqual(width);
        if (width <= 800) {
          expect(boxes.action.top).toBeGreaterThan(boxes.view.bottom);
          expect(boxes.action.left).toBeCloseTo(boxes.heading.left, 0);
          expect(boxes.action.right).toBeLessThanOrEqual(width);
          if (width <= 620) expect(boxes.action.right).toBeCloseTo(boxes.view.right, 0);
          await expect(toolbar.locator('.results-actions').getByRole('button')).toHaveCount(1);
        } else {
          expect(boxes.action.centerY).toBeCloseTo(boxes.view.centerY, -1);
          await expect(toolbar.getByRole('button', { name: 'Сравнить', exact: true })).toBeDisabled();
        }
      }
    }
  });
}

test('на телефоне кнопка сравнения меняется вместе с выбором поставщиков', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(water);
  const buttons = page.locator('.results-actions').getByRole('button');
  const checks = page.getByRole('checkbox', { name: /В сравнение/ });
  await expect(buttons).toHaveCount(1);
  await expect(buttons).toHaveText('Сравнить 10 поставщиков');
  await checks.nth(0).check();
  await expect(buttons).toHaveText('Сравнить (1)');
  await expect(buttons).toBeDisabled();
  await checks.nth(1).check();
  await expect(buttons).toHaveText('Сравнить (2)');
  await buttons.click();
  await expect(page.getByRole('dialog', { name: 'Сравнение предложений' })).toBeVisible();
});
