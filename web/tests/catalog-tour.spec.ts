import { expect, test, type Page } from '@playwright/test';

const targets = [
  '.query-field .field-control',
  '.city-field [role="combobox"]',
  '.volume-field .field-control',
  '.unit-field [role="combobox"]',
  '.search-submit',
  '.results-toolbar .compare-button',
];

function launcher(page: Page) {
  return page.getByRole('button', { name: 'Обучение', exact: true });
}

function tour(page: Page) {
  return page.getByRole('dialog', { name: 'Обучение', exact: true });
}

async function expectStep(page: Page, index: number) {
  await expect(tour(page)).toContainText(`Шаг ${index + 1} из ${targets.length}`);
  // Read all three boxes in one frame as the next target may scroll into view.
  await expect.poll(() => page.evaluate(selector => {
    const target = document.querySelector(selector)?.getBoundingClientRect();
    const ring = document.querySelector('.tour-spotlight')?.getBoundingClientRect();
    const card = document.querySelector('.tour-card')?.getBoundingClientRect();
    if (!target || !ring || !card) return 'не хватает элемента';
    const edges = [target.top - ring.top, ring.right - target.right, ring.bottom - target.bottom, target.left - ring.left];
    if (edges.some(gap => gap < -1 || gap > 12)) return 'рамка не совпадает с полем';
    if ([ring, card].some(box => box.top < -1 || box.bottom > innerHeight + 1 || box.left < -1 || box.right > innerWidth + 1))
      return 'подсказка или поле вышли за край экрана';
    if (card.top < ring.bottom && card.bottom > ring.top && card.left < ring.right && card.right > ring.left)
      return 'подсказка закрывает поле';
    return 'готово';
  }, targets[index])).toBe('готово');
}

test('первый вход открывает поиск и геолокацию, подсказки запускает кнопка обучения', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      getCurrentPosition(_success: PositionCallback, error: PositionErrorCallback) {
        const html = document.documentElement;
        html.dataset.geoRequests = String(Number(html.dataset.geoRequests ?? 0) + 1);
        error({ code: 1 } as GeolocationPositionError);
      },
    } });
  });
  await page.goto('/');
  await expect(launcher(page)).toBeVisible();
  await expect(tour(page)).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-geo-requests', '1');
  await launcher(page).click();
  await expectStep(page, 0);
  await tour(page).getByRole('button', { name: 'Далее' }).click();
  await expectStep(page, 1);
  await tour(page).getByRole('button', { name: 'Назад' }).click();
  await expectStep(page, 0);
  await tour(page).getByRole('button', { name: 'Пропустить' }).click();
  await expect(tour(page)).toBeHidden();
  const search = page.getByRole('searchbox', { name: 'Что закупаем' });
  await expect(launcher(page)).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-geo-requests', '1');
  await search.fill('вода');
  await page.getByRole('combobox', { name: 'Единица' }).click();
  await page.getByRole('option', { name: 'Литры' }).click();
  await page.getByRole('button', { name: 'Найти', exact: true }).click();
  await expect(page).toHaveURL(url => url.searchParams.get('q') === 'вода');
  await expect(page.getByRole('article').first()).toBeVisible();
  await page.reload();
  await expect(search).toHaveValue('вода');
  await expect(tour(page)).toHaveCount(0);
});

test('на телефоне видны подсветка и кнопки каждого шага, после завершения обучение остаётся доступно', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await launcher(page).click();
  for (let index = 0; index < targets.length; index++) {
    await expectStep(page, index);
    await tour(page).getByRole('button', { name: index === targets.length - 1 ? 'Готово' : 'Далее' }).click();
  }
  await expect(tour(page)).toHaveCount(0);
  await page.reload();
  const search = page.getByRole('searchbox', { name: 'Что закупаем' });
  await search.fill('мука');
  const quantity = page.getByRole('spinbutton', { name: 'Объём' });
  const city = page.getByRole('combobox', { name: 'Куда доставить' });
  await quantity.fill('25');
  await city.click();
  await page.getByRole('option', { name: 'Москва', exact: true }).click();
  await launcher(page).click();
  await expectStep(page, 0);
  for (const key of ['Shift+Tab', 'Tab', 'Tab', 'Tab']) {
    await page.keyboard.press(key);
    expect(await tour(page).evaluate(el => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(launcher(page)).toBeFocused();
  await expect(tour(page)).toHaveCount(0);
  await expect(search).toHaveValue('мука');
  await expect(quantity).toHaveValue('25');
  await expect(city).toHaveText('Москва');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('переходы по прямой ссылке, назад и вперёд оставляют обучение закрытым', async ({ page }) => {
  await page.goto('/#purchases');
  const purchases = page.getByRole('heading', { name: 'Мои закупки', exact: true });
  await expect(purchases).toBeVisible();
  await expect(tour(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Каталог', exact: true }).click();
  await expect(launcher(page)).toBeVisible();
  await expect(tour(page)).toHaveCount(0);
  await launcher(page).click();
  await expectStep(page, 0);
  await page.goBack();
  await expect(purchases).toBeVisible();
  await expect(tour(page)).toHaveCount(0);
  await page.goForward();
  await expect(launcher(page)).toBeVisible();
  await expect(tour(page)).toHaveCount(0);
});

test('при сужении экрана последний шаг остаётся у видимой кнопки сравнения', async ({ page }) => {
  await page.goto('/');
  await launcher(page).click();
  for (let index = 1; index < targets.length; index++) {
    await tour(page).getByRole('button', { name: 'Далее' }).click();
  }
  await expectStep(page, targets.length - 1);
  await page.setViewportSize({ width: 320, height: 640 });
  await expectStep(page, targets.length - 1);
  await tour(page).getByRole('button', { name: 'Готово' }).click();
  await expect(tour(page)).toHaveCount(0);
});
