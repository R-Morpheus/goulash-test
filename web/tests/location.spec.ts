import { expect, test, type Page } from '@playwright/test';

function locationButton(page: Page) {
  return page.getByRole('button', { name: /^Место доставки:/ });
}
function locationPanel(page: Page) {
  return page.getByRole('region', { name: 'Выбор места доставки' });
}

test('город браузера используется в каталоге, сравнении и калькуляторе', async ({ context, page }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 55.75204, longitude: 37.61781, accuracy: 80 });
  const urls: string[] = [];
  page.on('request', request => urls.push(request.url()));
  await page.goto('/?q=вода&quantity=20&unit=l#catalog');
  await expect(locationButton(page)).toHaveText('Москва');
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: 'Волна и зерно', exact: true }) });
  await expect(card).toContainText('Доставка · Москва');
  await page.getByRole('button', { name: 'Сравнить 10 поставщиков' }).click();
  await expect(page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Доставка до города', exact: true }) })).toContainText('Москва');
  await page.keyboard.press('Escape');
  await card.getByRole('link', { name: 'Волна и зерно', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Товар с доставкой' })).toContainText('Доставка до города · Москва');
  expect(urls.join('\n')).not.toMatch(/55\.75204|37\.61781/);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/55\.75204|37\.61781/);
});

test('после отказа доступны повтор и ручной выбор, который сохраняется и действует в другой вкладке', async ({ page, context }) => {
  await context.addInitScript(() => {
    let calls = 0;
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      getCurrentPosition(success: PositionCallback, error: PositionErrorCallback) {
        calls++;
        document.documentElement.dataset.geoCalls = String(calls);
        if (calls === 1) error({ code: 1 } as GeolocationPositionError);
        else success({ coords: {latitude: 55.78874, longitude: 49.12214, accuracy: 60} } as GeolocationPosition);
      },
    } });
  });
  await page.goto('/');
  const button = locationButton(page);
  await button.click();
  const panel = locationPanel(page);
  await expect(panel.getByRole('status')).toContainText('Доступ к геолокации закрыт');
  await page.reload();
  await button.click();
  await expect(panel.getByRole('status')).toContainText('Доступ к геолокации закрыт');
  expect(await page.locator('html').getAttribute('data-geo-calls')).toBeNull();
  // First explicit attempt on the reloaded document is also denied by the fixture.
  await panel.getByRole('button', { name: 'Определить автоматически' }).click();
  await panel.getByRole('button', { name: 'Определить автоматически' }).click();
  await expect(button).toHaveText('Казань');
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  const other = await context.newPage();
  await other.goto('/');
  await expect(locationButton(other)).toHaveText('Казань');
  await button.click();
  await panel.getByRole('button', { name: 'Санкт-Петербург', exact: true }).click();
  await expect(locationButton(other)).toHaveText('Санкт-Петербург');
  await other.reload();
  await expect(locationButton(other)).toHaveText('Санкт-Петербург');
  expect(await other.locator('html').getAttribute('data-geo-calls')).toBeNull();
  for (const width of [320, 390, 821, 941, 1101]) {
    await page.setViewportSize({ width, height: 720 });
    await button.click();
    const bounds = await panel.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
  }
});

for (const config of [
  { title: 'вне зоны', latitude: 43.11, longitude: 131.88, accuracy: 50, message: 'Выберите город вручную' },
  { title: 'низкая точность', latitude: 55.75, longitude: 37.62, accuracy: 90000, message: 'Точности местоположения недостаточно' },
]) {
  test('геолокация: ' + config.title + ' — автоматической подстановки нет', async ({ context, page }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({latitude: config.latitude, longitude: config.longitude, accuracy: config.accuracy});
    await page.goto('/?q=вода&quantity=20&unit=l#catalog');
    await locationButton(page).click();
    await expect(locationPanel(page).getByRole('status')).toContainText(config.message);
    await expect(locationButton(page)).toHaveText('Выбрать город');
    await expect(page.getByRole('article').first()).not.toContainText('Доставка ·');
  });
}

test('ручной выбор имеет приоритет над уже отправленным запросом геолокации', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      getCurrentPosition(success: PositionCallback) {
        document.documentElement.dataset.geoCalls = String(Number(document.documentElement.dataset.geoCalls || 0) + 1);
        window.addEventListener('late-location', () => success({ coords: {latitude:55.752,longitude:37.618,accuracy:30} } as GeolocationPosition), { once:true });
      },
    } });
  });
  await page.goto('/?q=вода&quantity=20&unit=l&destination=moscow#catalog');
  await expect(page.locator('html')).toHaveAttribute('data-geo-calls', '1');
  await locationButton(page).click();
  await locationPanel(page).getByRole('button', { name:'Казань', exact:true }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('late-location')));
  await expect(locationButton(page)).toHaveText('Казань');
  await expect(page.getByRole('article').filter({has:page.getByRole('link',{name:'Волна и зерно'})})).toContainText('Доставка · Казань');
});
