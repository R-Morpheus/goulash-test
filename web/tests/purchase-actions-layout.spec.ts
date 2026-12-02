import { expect, test, type Locator } from '@playwright/test';

function bounds(locator: Locator) {
  return locator.evaluate(element => element.getBoundingClientRect().toJSON() as DOMRect);
}

test('действия закупки выровнены справа на компьютере и занимают полную строку на телефоне', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });

  const shortName = 'Агар-агар 900';
  const names = [shortName, 'Агар-агар 900 для кондитерского производства и кухни центрального склада'];
  for (const name of names) {
    const response = await page.request.post('/api/v1/purchases', {
      data: { name, query: 'вода', offerId: 'demo-volna-water' },
    });
    expect(response.status()).toBe(201);
    const { id } = await response.json();

    try {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto('/#purchases/' + id);
      const heading = page.getByRole('heading', { name, exact: true });
      const guide = page.getByRole('button', { name: 'Обучение', exact: true });
      const actions = ['Сравнить поставщиков', 'Повторить закупку', 'Удалить закупку']
        .map(label => page.getByRole('button', { name: label, exact: true }));
      await expect(heading).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const desktop = await Promise.all(actions.map(bounds));
      expect(desktop[2].right).toBeCloseTo((await bounds(guide)).right, 0);
      for (const button of desktop) expect(button.top).toBeCloseTo(desktop[0].top, 0);
      if (name === shortName) {
        const lineCount = await heading.evaluate(element => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return range.getClientRects().length;
        });
        expect(lineCount).toBe(1);
      }

      await page.setViewportSize({ width: 800, height: 900 });
      const tablet = await Promise.all(actions.map(bounds));
      expect(tablet[0].top).toBeGreaterThan((await bounds(heading)).bottom);
      for (const button of tablet) expect(button.top).toBeCloseTo(tablet[0].top, 0);
      expect(tablet[2].right).toBeCloseTo((await bounds(guide)).right, 0);

      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 812 });
        const content = await bounds(page.locator('.pu-workspace'));
        let bottom = (await bounds(heading)).bottom;
        for (const button of actions) {
          const rect = await bounds(button);
          expect(rect.left).toBeCloseTo(content.left, 0);
          expect(rect.right).toBeCloseTo(content.right, 0);
          expect(rect.top).toBeGreaterThan(bottom);
          bottom = rect.bottom;
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      }
    } finally {
      expect((await page.request.delete('/api/v1/purchases/' + id)).ok()).toBe(true);
    }
  }
});
