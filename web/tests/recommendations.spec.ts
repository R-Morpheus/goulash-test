import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

test('объём закупки меняет первого кандидата и открывает его условия', async ({ page }) => {
  await page.goto('/?q=какао&destination=kazan&unit=kg&quantity=10#catalog');
  const panel = page.getByRole('region', { name: 'С кем связаться', exact: true });
  const first = panel.getByRole('listitem').first();
  await expect(first).toContainText('Ингерман');
  await expect(first).toContainText(/9\s?840/);
  await expect(first).toContainText(/доставк|перевозк/i);
  await first.getByRole('button', { name: /Условия и контакты/ }).click();
  const offer = page.getByRole('dialog');
  await expect(offer.getByRole('link', { name: 'Источник цены' })).toBeVisible();
  await expect(offer.getByRole('link', { name: /@/ })).toHaveAttribute('href', /^mailto:/);
  await page.keyboard.press('Escape');

  await page.getByRole('spinbutton', { name: 'Объём' }).fill('7');
  await expect(first).toContainText('Ингерман');
  await page.getByRole('button', { name: 'Найти', exact: true }).click();
  await expect(first).toContainText('Приправы-Оптом.ру');
  await expect(panel).not.toContainText('Ингерман');
  await page.getByRole('button', { name: 'Сбросить', exact: true }).click();
  await expect(panel).toHaveCount(0);
});

test('рекомендация на телефоне учитывает город доставки той же партии воды', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/?q=вода&destination=kazan&unit=l&quantity=20#catalog');
  const panel = page.getByRole('region', { name: 'С кем связаться', exact: true });
  const first = panel.getByRole('listitem').first();
  await expect(first).toContainText('Волна и зерно');
  await expect(first).toContainText(/1\s?085,60/);
  await expect(panel).toContainText(/демо/i);
  await expect(panel.getByRole('listitem')).toHaveCount(1);
  await panel.getByRole('button', { name: 'Ещё 2 поставщика' }).click();
  await expect(panel.getByRole('listitem')).toHaveCount(3);
  await page.getByRole('button', { name: /^Место доставки/ }).click();
  await page.getByRole('region', { name: 'Выбор места доставки' }).getByRole('button', { name: 'Москва', exact: true }).click();
  await expect(first).toContainText('Купаж Москвы');
  await expect(first).toContainText(/1\s?068/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('для категории объясняется выбор по ассортименту', async ({ page }) => {
  await page.goto('/?q=овощи&destination=kazan&unit=kg&quantity=20#catalog');
  const panel = page.getByRole('region', { name: 'С кем связаться', exact: true });
  const first = panel.getByRole('listitem').first();
  await expect(first).toContainText(/позиций по вашему запросу в ассортименте/i);
  await expect(panel).not.toContainText(/самая низкая|минимальная известная стоимость/i);
  await first.getByRole('button', { name: /Условия и контакты/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
