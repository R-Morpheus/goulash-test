import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 375, height: 650 } });

for (const hash of ['', '#catalog']) {
  test('обновление сохраняет форму поиска у верхнего края до и после загрузки ' + (hash || '/'), async ({ page }) => {
    await page.addInitScript(() => {
      window.addEventListener('scroll', () => {
        if (window.scrollY > 0) document.documentElement.dataset.scrolled = 'true';
      }, { passive: true });
    });
    await page.goto('/?q=какао&quantity=10&unit=kg' + hash);
    const card = page.getByRole('article').first();
    await expect(card).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 760));
    const root = page.locator('html');
    await expect(root).toHaveAttribute('data-scrolled', 'true');

    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/v1/offers?*', async route => {
      await pending;
      await route.continue();
    });
    try {
      await Promise.all([page.waitForRequest('**/api/v1/offers?*'), page.reload()]);
      await expect(page.getByRole('searchbox', { name: 'Что закупаем' })).toHaveValue('какао');
      await expect(page.getByRole('heading', { name: 'Поиск поставщиков' })).toBeInViewport();
      await expect(root).not.toHaveAttribute('data-scrolled', 'true');
    } finally {
      release();
    }

    await expect(card).toBeVisible();
    await expect(root).not.toHaveAttribute('data-scrolled', 'true');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect.poll(() => page.evaluate(() => history.scrollRestoration)).toBe('auto');
  });
}
