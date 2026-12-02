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

test('меню меняет край за пределами экрана, карточки плавно уступают место', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/?q=#catalog');
  await expect(page.getByRole('article').first()).toBeVisible();

  for (const [direction, offset] of [['down', 1650], ['up', 1380]] as const) {
    const phases = await page.evaluate(({ direction, offset }) => {
      const header = document.querySelector<HTMLElement>('.workspace-header')!;
      const menu = header.querySelector<HTMLElement>('.header-inner')!;
      const workspace = document.querySelector<HTMLElement>('.workspace')!;
      const card = workspace.querySelector('article')!;
      type Sample = { x: number; y: number; right: number; bottom: number; width: number };
      const phases: { rail: boolean; frames: Sample[] }[] = [];
      return new Promise<typeof phases>((resolve, reject) => {
        const observer = new MutationObserver(() => {
          if (!header.hasAttribute('data-moving')) {
            if (phases.length === 2) { observer.disconnect(); resolve(phases); }
            return;
          }
          const rail = header.hasAttribute('data-docked');
          if (phases.at(-1)?.rail === rail) return;
          const surface = rail ? menu : header;
          const slide = surface.getAnimations().find(animation => !(animation instanceof CSSAnimation));
          const gutter = workspace.getAnimations().find(animation => animation instanceof CSSTransition
            && animation.transitionProperty.startsWith('margin'));
          if (!slide || (rail && !gutter)) {
            observer.disconnect();
            reject(new Error('Missing header, rail or content transition'));
            return;
          }

          // Step each phase explicitly so the assertions also hold on slower CI workers.
          const entering = (direction === 'down') === rail;
          slide.pause();
          gutter?.pause();
          const frames = [0, .5, 1].map(fraction => {
            slide.currentTime = Number(slide.effect!.getTiming().duration) * (entering ? fraction : 1 - fraction);
            if (gutter) gutter.currentTime = Number(gutter.effect!.getTiming().duration) * fraction;
            const { x, y, right, bottom } = surface.getBoundingClientRect();
            return { x, y, right, bottom, width: card.getBoundingClientRect().width };
          });
          phases.push({ rail, frames });
          gutter?.finish();
          slide.finish();
        });
        observer.observe(header, { attributes: true });
        window.scrollTo(0, offset);
      });
    }, { direction, offset });
    const down = direction === 'down';
    expect(phases.map(phase => phase.rail)).toEqual([!down, down]);
    const [bar, rail] = down ? phases : [...phases].reverse();
    const [barHidden, barMiddle, barShown] = down ? [...bar.frames].reverse() : bar.frames;
    expect(barHidden.bottom).toBeLessThanOrEqual(1);
    expect(barMiddle.y).toBeGreaterThan(barHidden.y);
    expect(barMiddle.y).toBeLessThan(barShown.y);
    expect(Math.abs(barShown.y)).toBeLessThan(1);
    const [railHidden, railMiddle, railShown] = down ? rail.frames : [...rail.frames].reverse();
    expect(railHidden.right).toBeLessThanOrEqual(1);
    expect(railMiddle.x).toBeGreaterThan(railHidden.x);
    expect(railMiddle.x).toBeLessThan(railShown.x);
    expect(Math.abs(railShown.y - railHidden.y)).toBeLessThan(1);
    expect(railMiddle.width).toBeGreaterThan(railShown.width);
    expect(railMiddle.width).toBeLessThan(railHidden.width);
    expect(Math.abs(bar.frames[1].width - railHidden.width)).toBeLessThan(1);
  }

  const header = page.getByRole('banner');
  await expect(header.getByRole('link', { name: 'Каталог', exact: true })).toBeInViewport();
  await expect.poll(async () => {
    const toolbar = await page.locator('.results-toolbar').boundingBox();
    const top = await header.boundingBox();
    return toolbar!.y - (top!.y + top!.height);
  }).toBeGreaterThanOrEqual(-1);
});

test('смена направления в середине перехода разворачивает текущее движение и сохраняет фокус', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/?q=#catalog');
  const header = page.getByRole('banner');
  const catalog = header.getByRole('link', { name: 'Каталог', exact: true });
  await expect(page.getByRole('article').first()).toBeVisible();
  await catalog.focus();

  const reversedInPlace = await header.evaluate(node => new Promise<boolean>(resolve => {
    let leaving: Animation | undefined;
    const observer = new MutationObserver(() => {
      if (!node.hasAttribute('data-moving')) return;
      const active = node.getAnimations().find(animation => !(animation instanceof CSSAnimation));
      if (!leaving && active) {
        leaving = active;
        leaving.pause();
        leaving.currentTime = Number(leaving.effect!.getTiming().duration) / 2;
        window.scrollTo(0, 900);
      } else if (node.hasAttribute('data-top-open')) {
        observer.disconnect();
        resolve(active === leaving && !node.hasAttribute('data-docked'));
      }
    });
    observer.observe(node, { attributes: true });
    window.scrollTo(0, 1100);
  }));
  expect(reversedInPlace).toBe(true);
  await expect(header).not.toHaveAttribute('data-moving');
  await expect(catalog).toBeFocused();
  await expect(catalog).toBeInViewport();
  await expect.poll(() => header.evaluate(node => node.getBoundingClientRect().top)).toBe(0);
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
