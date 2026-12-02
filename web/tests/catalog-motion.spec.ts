import { expect, test } from '@playwright/test';

test('при сбросе каталог сохраняет положение и блокирует предыдущие условия до ответа', async ({ page }) => {
  await page.goto('/?q=какао&quantity=10&unit=kg#catalog');
  const results = page.getByRole('region', { name: 'Предложения', exact: true });
  await expect(results.getByRole('article').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'С кем связаться' }).getByRole('listitem').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo({ top: 1150, behavior: 'instant' }));

  const geometry = () => page.evaluate(() => ({
    scroll: window.scrollY,
    gridTop: document.querySelector('.offers-grid')!.getBoundingClientRect().top + window.scrollY,
    height: document.documentElement.scrollHeight,
  }));
  const before = await geometry();
  expect(before.scroll).toBeGreaterThan(800);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === '/api/v1/offers' && url.searchParams.get('q') === '', async route => {
    await gate;
    await route.continue();
  });
  // Submit without focusing the button: an automatic scroll here would hide a document-height regression.
  await page.getByRole('button', { name: 'Сбросить', exact: true }).evaluate(button => (button as HTMLButtonElement).click());
  try {
    await expect(results).toHaveAttribute('aria-busy', 'true');
    await expect(results.getByText('Обновляем предложения…')).toBeVisible();
    await expect(results.getByRole('article')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Условия и контакты:/ })).toHaveCount(0);
    await expect(page.locator('.offers-grid').locator('..')).toHaveAttribute('inert', '');
    const pending = await geometry();
    expect(pending.scroll).toBeCloseTo(before.scroll, 0);
    expect(pending.gridTop).toBeCloseTo(before.gridTop, 0);
    expect(pending.height).toBeCloseTo(before.height, 0);
  } finally { release(); }

  await expect(results).toHaveAttribute('aria-busy', 'false');
  await expect(results.getByRole('heading', { name: 'Апельсины столовые' }).first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'С кем связаться' })).toHaveCount(0);
});

test('новый запрос заменяет задержанный поиск, а ошибку можно повторить', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?q=какао&quantity=10&unit=kg#catalog');
  const results = page.getByRole('region', { name: 'Предложения', exact: true });
  await expect(results.getByRole('article').first()).toBeVisible();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === '/api/v1/offers' && url.searchParams.get('q') === 'молоко', async route => {
    await gate;
    await route.fulfill({ json: { items: [], suppliers: {} } });
  });
  const water = (url: URL) => url.pathname === '/api/v1/offers' && url.searchParams.get('q') === 'вода';
  await page.route(water, route => route.fulfill({ status: 503, body: '' }), { times: 1 });
  const presets = page.getByRole('group', { name: 'Примеры закупок' });
  await presets.getByRole('button', { name: 'Молоко' }).click();
  try {
    await expect(results).toHaveAttribute('aria-busy', 'true');
    expect(await page.locator('.catalog-transition-content[inert]').last().evaluate(el => getComputedStyle(el).transitionDuration)).toBe('0s');
    await presets.getByRole('button', { name: 'Питьевая вода' }).click();
    await expect(results.getByRole('heading', { name: 'Не удалось загрузить каталог' })).toBeVisible();
    await results.getByRole('button', { name: 'Повторить поиск' }).click();
    await expect(results.getByRole('article').first()).toContainText(/вода/i);
  } finally { release(); }
  await expect(results.getByRole('article').first()).toContainText(/вода/i);
});
