import { expect, test } from '@playwright/test';

test('адрес поиска сохраняет свой город, смена места доставки пересчитывает введённую партию', async ({ context, page }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 55.752, longitude: 37.618, accuracy: 30 });
  await page.goto('/?q=вода&quantity=20&unit=l&destination=kazan#account');
  await expect(page).toHaveURL(/#catalog$/);
  const place = page.getByRole('button', { name: /^Место доставки:/ });
  await expect(place).toHaveText('Москва');
  await expect(page.getByRole('combobox', { name: 'Куда доставить' })).toHaveText('Казань');

  await page.getByRole('link', { name: 'Волна и зерно', exact: true }).click();
  const amount = page.getByRole('spinbutton', { name: 'Объём, л' });
  await amount.fill('10');
  await page.getByRole('button', { name: 'Рассчитать' }).click();
  const quote = page.getByRole('status').filter({ hasText: 'Товар с доставкой' });
  await expect(quote).toContainText('380');
  await place.click();
  await page.getByRole('region', { name: 'Выбор места доставки' }).getByRole('button', { name: 'Москва', exact: true }).click();
  await expect(quote).toContainText('Москва');
  await expect(quote).toContainText('930');
  await expect(amount).toHaveValue('10');
});

test('последний поиск открывается из закупок без учётной записи с тем же направлением', async ({ page }) => {
  await page.goto('/?q=вода&destination=kazan&unit=l&quantity=10#catalog');
  await page.getByRole('search').getByRole('button', { name: 'Найти', exact: true }).click();
  await page.getByRole('link', { name: 'Мои закупки', exact: true }).click();
  await page.getByText('История поиска в этом браузере').click();
  await page.getByRole('link', { name: /вода.*Казань.*10 л/ }).click();
  await expect(page.getByRole('combobox', { name: 'Куда доставить' })).toHaveText('Казань');
  await expect(page.getByRole('spinbutton')).toHaveValue('10');
});
