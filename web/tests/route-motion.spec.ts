import { expect, test } from '@playwright/test';

for (const preference of ['no-preference', 'reduce'] as const) {
  test('переходы между разделами сохраняют черновик и учитывают режим движения ' + preference, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: preference });
    await page.goto('/?q=какао#catalog');
    const workspace = page.getByRole('main');
    const search = page.getByRole('searchbox', { name: 'Что закупаем' });
    await search.fill('шоколад');
    const recorded = await workspace.evaluateHandle(main => {
      // Capture the first committed frame, even when the test runner is slower than the fade.
      type Frame = { fades: number; top: number };
      const frames = new Map<string, Frame>();
      const observer = new MutationObserver(() => {
        if (frames.has(location.hash)) return;
        const fades = main.getAnimations().filter(animation => {
          const effect = animation.effect;
          return effect instanceof KeyframeEffect && effect.getKeyframes().some(frame => frame.opacity !== undefined);
        });
        frames.set(location.hash, { fades: fades.length, top: window.scrollY });
      });
      observer.observe(main, { childList: true, subtree: true });
      return frames;
    });
    const nav = page.getByRole('navigation', { name: 'Рабочее пространство' });
    await nav.getByRole('link', { name: 'Избранное' }).click();
    await expect(workspace.getByRole('heading', { name: 'Избранное', exact: true })).toBeVisible();
    await nav.getByRole('link', { name: 'Сравнение' }).click();
    await expect(workspace.getByRole('link', { name: /каталог/i }).first()).toBeVisible();
    await page.goBack();
    await expect(nav.getByRole('link', { name: 'Избранное' })).toHaveAttribute('aria-current', 'page');
    await page.goBack();
    await expect(search).toHaveValue('шоколад');
    await expect(workspace.getByRole('heading', { name: 'Поиск поставщиков' })).toBeInViewport();
    const frames = await recorded.evaluate(entries => ['#favorites', '#comparison'].map(hash => entries.get(hash)));
    const expected = { top: 0, fades: preference === 'reduce' ? 0 : 1 };
    expect(frames).toEqual([expected, expected]);
  });
}
