import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

test('пустая вкладка доступна с любой страницы и возвращает в каталог на телефоне', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const tab = page.getByRole('navigation').getByRole('link', { name: 'Сравнение', exact: true });
  for (const hash of ['catalog', 'favorites', 'purchases', 'supplier/demo-volna']) {
    await page.goto('/#' + hash);
    await expect(tab).toHaveAttribute('href', '#comparison');
    await tab.click();
    await expect(tab).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: 'Пока нечего сравнивать' })).toBeVisible();
  }
  const link = page.getByRole('main').getByRole('link', { name: 'Перейти в каталог' });
  const box = await link.boundingBox();
  expect(Math.abs(box!.x + box!.width / 2 - 160)).toBeLessThan(3);
  await link.click();
  await expect(page.getByRole('heading', { name: 'Поиск поставщиков' })).toBeInViewport();
  await expect(page).toHaveURL(/#catalog$/);
});

test('выбор в каталоге, переход из закупок, обновление, замена и удаление синхронизированы', async ({ page }) => {
  const names = ['Волна и зерно', 'Белый амбар', 'Невский припас'];
  await page.goto('/?q=вода&destination=kazan&unit=l&quantity=20#catalog');
  const card = (name: string) => page.getByRole('article').filter({ has: page.getByRole('link', { name, exact: true }) });
  await card(names[0]).getByRole('checkbox').check();
  await page.getByRole('navigation').getByRole('link', { name: 'Мои закупки' }).click();
  const tab = page.getByRole('navigation').getByRole('link', { name: /^Сравнение/ });
  await tab.click();
  const sheet = page.getByRole('main');
  const columns = sheet.getByRole('columnheader').getByRole('link');
  await expect(columns).toHaveText([names[0]]);
  await expect(sheet.getByText('Добавьте второго поставщика', { exact: false })).toBeVisible();
  await expect(sheet.getByRole('row', { name: /Сумма с доставкой/ })).toContainText('1 085,60');
  await page.goto('/#comparison');
  await expect(columns).toHaveText([names[0]]);
  await expect(page).toHaveURL(url => url.searchParams.get('q') === 'вода' && url.hash === '#comparison');
  await expect(sheet.getByRole('row', { name: /Сумма с доставкой/ })).toContainText('1 085,60');

  await sheet.getByRole('button', { name: 'Добавить поставщика', exact: true }).click();
  await sheet.getByRole('combobox', { name: 'Новый поставщик' }).click();
  await page.getByRole('option', { name: new RegExp(names[1]) }).click();
  await sheet.getByLabel('Только различия').check();
  await sheet.getByRole('button', { name: 'Заменить ' + names[0] }).click();
  await sheet.getByRole('combobox', { name: 'Новый поставщик' }).click();
  await page.getByRole('option', { name: new RegExp(names[2]) }).click();
  await expect(columns).toHaveText([names[2], names[1]]);
  await columns.first().click();
  await expect(page.getByRole('heading', { name: names[2] })).toBeVisible();
  await page.goBack();
  await expect(columns).toHaveText([names[2], names[1]]);
  for (const name of [names[2], names[1]]) {
    await sheet.getByRole('button', { name: 'Убрать из сравнения: ' + name }).press('Enter');
  }
  const back = sheet.getByRole('link', { name: 'Перейти в каталог' });
  await expect(back).toBeFocused();
  await back.click();
  for (const name of names) await expect(card(name).getByRole('checkbox')).not.toBeChecked();
  await expect(tab).toHaveAccessibleName('Сравнение');
});

test('сравнение восстанавливает вторую страницу после временного сбоя API', async ({ page }) => {
  await page.goto('/?q=#catalog');
  const cards = page.getByRole('article');
  await expect(cards).toHaveCount(40);
  await page.getByRole('button', { name: 'Показать ещё' }).click();
  const offer = cards.nth(40);
  await expect(offer).toBeVisible();
  const name = await offer.locator('.supplier-name').innerText();
  await offer.getByRole('checkbox').check();
  await page.getByRole('navigation').getByRole('link', { name: /^Сравнение/ }).click();
  const columns = page.getByRole('columnheader').getByRole('link');
  await expect(columns).toHaveText([name]);
  await page.route(/\/api\/v1\/offers\?.*offset=40/, route => route.fulfill({ status: 503 }));
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Не удалось загрузить сравнение');
  await page.unroute(/\/api\/v1\/offers\?.*offset=40/);
  await page.getByRole('button', { name: 'Повторить загрузку' }).click();
  await expect(columns).toHaveText([name]);
});

test('город, изменённый в закупках, обновляет доставку у ранее выбранного поставщика', async ({ page }) => {
  await page.goto('/?q=вода&destination=kazan&unit=l&quantity=20#catalog');
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: 'Волна и зерно' }) });
  await card.getByRole('checkbox').check();
  await page.goto('/#purchases');
  await page.getByRole('button', { name: /^Место доставки:/ }).click();
  await page.getByRole('region', { name: 'Выбор места доставки' }).getByRole('button', { name: 'Москва', exact: true }).click();
  await page.getByRole('link', { name: /^Сравнение/ }).click();
  await expect(page.getByRole('row', { name: /Доставка до города/ })).toContainText('Москва');
  await page.reload();
  await expect(page.getByRole('columnheader').getByRole('link')).toHaveText('Волна и зерно');
  await expect(page.getByRole('row', { name: /Доставка до города/ })).toContainText('Москва');
});
