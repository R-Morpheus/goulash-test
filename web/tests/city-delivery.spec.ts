import { expect, test } from '@playwright/test';

test('ссылка из истории восстанавливает Екатеринбург и стоимость доставки 20 л воды в сравнении', async ({ context, page }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 55.79, longitude: 49.12, accuracy: 80 });
  await page.goto('/?q=вода&quantity=20&unit=l#catalog');
  const place = page.getByRole('button', { name: /^Место доставки:/ });
  const panel = page.getByRole('region', { name: 'Выбор места доставки' });
  await expect(place).toHaveText('Казань');
  await place.click();
  await panel.getByRole('searchbox', { name: 'Поиск города' }).fill('Екатерин');
  await panel.getByRole('button', { name: /^Екатеринбург/ }).click();

  const volna = page.getByRole('article').filter({ has: page.getByRole('link', { name: 'Волна и зерно' }) });
  await expect(volna).toContainText('Доставка · Екатеринбург · ≈ 1 356,25 ₽');
  await page.getByRole('search').getByRole('button', { name: 'Найти', exact: true }).click();
  await page.getByRole('link', { name: 'Мои закупки', exact: true }).click();
  await place.click();
  await panel.getByRole('button', { name: 'Казань', exact: true }).click();
  await page.getByText('История поиска в этом браузере').click();
  const saved = page.getByRole('link', { name: /вода.*Екатеринбург.*20 л/ });
  await expect(saved).toHaveAttribute('href', /destination=city-2763c110-cb8b-416a-9dac-ad28a55b4402(?:&|#)/);
  await saved.click();
  await expect(place).toHaveText('Казань');
  await expect(page.getByRole('combobox', { name: 'Куда доставить' })).toHaveText('Екатеринбург');

  await volna.getByRole('checkbox').check();
  await page.getByRole('checkbox', { name: /^В сравнение: Белый амбар/ }).check();
  await page.getByRole('button', { name: 'Сравнить (2)', exact: true }).click();
  const comparison = page.getByRole('dialog', { name: 'Сравнение предложений' });
  await expect(comparison.getByRole('row', { name: /^Доставка до города/ })).toContainText('≈ 1 356,25 ₽ · Екатеринбург · 717 км по прямой');
  await expect(comparison.getByRole('row', { name: /^Сумма с доставкой/ })).toContainText('≈ 1 981,85 ₽');
});
