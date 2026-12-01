import { test, expect } from '@playwright/test';

for (const width of [320, 1280]) {
  test('навигация остаётся рядом с выдачей и возвращается наверх, ширина ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 });
    await page.emulateMedia({ reducedMotion: width === 320 ? 'reduce' : 'no-preference' });
    await page.goto('/?q=#catalog');
    const header = page.getByRole('banner');
    const catalog = header.getByRole('link', { name: 'Каталог', exact: true });
    const lastLink = header.getByRole('link', { name: 'Goulash, главная' });
    const favorites = header.getByRole('link', { name: 'Избранное' });
    await expect(page.getByRole('article').first()).toBeVisible();
    await expect(catalog).toBeInViewport();
    await expect(header).not.toHaveAttribute('data-docked');
    await page.evaluate(() => window.scrollTo(0, 900));
    await expect(header).toHaveAttribute('data-docked');
    await expect(favorites).toBeInViewport();
    await expect.poll(async () => {
      const logo = await lastLink.boundingBox();
      const nav = await catalog.boundingBox();
      const card = await page.getByRole('article').first().boundingBox();
      return !!logo && !!nav && !!card && logo.x < 32 && logo.y > nav.y &&
        logo.x + logo.width <= card.x && logo.y + logo.height <= 760;
    }).toBe(true);
    const city = header.getByRole('button', { name: /^Место доставки/ });
    await city.click();
    await expect(header.getByRole('searchbox', { name: 'Поиск города' })).toBeInViewport();
    await page.keyboard.press('Escape');
    await catalog.click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(header).not.toHaveAttribute('data-docked');
    await expect(page.getByRole('heading', { name: 'Поиск поставщиков' })).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, 1000));
    await favorites.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Избранное', exact: true })).toBeVisible();
    await expect(favorites).toHaveAttribute('aria-current', 'page');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
