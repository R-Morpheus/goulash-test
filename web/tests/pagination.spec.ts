import { expect, test } from '@playwright/test';

test('следующие страницы каталога сохраняют выбор, а новый поиск сбрасывает смещение', async ({ page }) => {
  await page.goto('/?q=#catalog');
  const results = page.getByRole('region', { name: 'Предложения', exact: true });
  const cards = results.getByRole('article');
  const more = results.getByRole('button', { name: 'Показать ещё' });
  await expect(cards).toHaveCount(40);
  await cards.first().getByRole('checkbox').check();
  await page.route('**/api/v1/offers?**offset=40', route => route.fulfill({ status: 503 }), { times: 1 });
  await more.click();
  await expect(results.getByRole('alert')).toContainText('Не удалось загрузить следующую страницу');
  await results.getByRole('button', { name: 'Повторить загрузку' }).click();
  await expect(cards).toHaveCount(80);
  await more.click();
  await expect(cards).toHaveCount(120);
  await expect(cards.first().getByRole('checkbox')).toBeChecked();
  await page.getByRole('searchbox', { name: 'Что закупаем' }).fill('Киноа');
  await page.getByRole('button', { name: 'Найти', exact: true }).click();
  await expect(cards).toHaveCount(20);
  await expect(cards.first().getByRole('heading')).toHaveText('Киноа белая');
  await expect(more).toHaveCount(0);
  await expect(results.getByRole('checkbox', { checked: true })).toHaveCount(0);
});
