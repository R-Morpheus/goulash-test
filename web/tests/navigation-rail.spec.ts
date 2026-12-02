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

test('панель скользит вдоль левого края, карточки меняют ширину вместе с ней', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/?q=#catalog');
  const firstCard = page.getByRole('article').first();
  await expect(firstCard).toBeVisible();

  for (const [direction, offset] of [['down', 1650], ['up', 1380]] as const) {
    const frames = await page.evaluate((offset) => {
      const header = document.querySelector<HTMLElement>('.workspace-header')!;
      const menu = header.querySelector<HTMLElement>('.header-inner')!;
      const workspace = document.querySelector<HTMLElement>('.workspace')!;
      const card = workspace.querySelector('article')!;
      return new Promise<{ left: number; top: number; width: number }[]>((resolve, reject) => {
        const observer = new MutationObserver(() => {
          if (!header.hasAttribute('data-moving')) return;
          observer.disconnect();
          // Sample the browser's real layout at known points on both timelines.
          const slide = menu.getAnimations()[0];
          const gutter = workspace.getAnimations().find(a => a instanceof CSSTransition);
          if (!slide || !gutter) return reject(new Error('Missing rail or content transition'));
          const animations = [slide, gutter];
          animations.forEach(animation => animation.pause());
          const frames = [0, .45, .95].map(fraction => {
            for (const animation of animations) {
              animation.currentTime = Number(animation.effect!.getTiming().duration) * fraction;
            }
            const { x: left, y: top } = menu.getBoundingClientRect();
            return { left, top, width: card.getBoundingClientRect().width };
          });
          animations.forEach(animation => animation.finish());
          resolve(frames);
        });
        observer.observe(header, { attributes: true });
        window.scrollTo(0, offset);
      });
    }, offset);
    const [start, middle, end] = frames;
    expect(Math.abs(start.top - end.top)).toBeLessThan(1);
    if (direction === 'down') {
      expect(start.left).toBeLessThan(0);
      expect(start.left).toBeLessThan(middle.left);
      expect(middle.left).toBeLessThan(end.left);
      expect(start.width).toBeGreaterThan(middle.width);
      expect(middle.width).toBeGreaterThan(end.width);
    } else {
      expect(start.left).toBeGreaterThan(middle.left);
      expect(middle.left).toBeGreaterThan(end.left);
      expect(end.left).toBeLessThan(0);
      expect(start.width).toBeLessThan(middle.width);
      expect(middle.width).toBeLessThan(end.width);
    }
  }

  const header = page.getByRole('banner');
  await expect(header).not.toHaveAttribute('data-docked');
  await expect(header.getByRole('link', { name: 'Каталог', exact: true })).toBeInViewport();
  const toolbar = await page.locator('.results-toolbar').boundingBox();
  const top = await header.boundingBox();
  expect(toolbar!.y).toBeGreaterThanOrEqual(top!.y + top!.height - 1);
});

test('малые колебания прокрутки сохраняют режим, сокращённое движение работает без анимации', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?q=#catalog');
  await expect(page.getByRole('article').first()).toBeVisible();
  const header = page.getByRole('banner');
  await page.evaluate(() => window.scrollTo(0, 900));
  await expect(header).toHaveAttribute('data-rail-open');
  await page.evaluate(() => window.scrollTo(0, 890));
  await expect(header).toHaveAttribute('data-rail-open');
  await page.evaluate(() => window.scrollTo(0, 820));
  await expect(header).not.toHaveAttribute('data-docked');
  await page.evaluate(() => window.scrollTo(0, 950));
  await expect(header).toHaveAttribute('data-docked');
  expect(await header.locator('.header-inner').evaluate(el => el.getAnimations().length)).toBe(0);
  await expect(header).not.toHaveAttribute('data-moving');
});
