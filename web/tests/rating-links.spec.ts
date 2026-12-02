import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce', viewport: { width: 390, height: 780 } });

test('клик по рейтингу приводит к отзывам нужного поставщика, а Назад возвращает запрос', async ({ page }) => {
  const search = '/?q=вода&destination=kazan&unit=l&quantity=20#catalog';
  await page.goto(search);
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: 'Волна и зерно', exact: true }) });
  const rating = card.getByRole('link', { name: /^Отзывы о поставщике Волна и зерно/ });
  await expect(rating).toContainText('3 отзыва');
  await rating.click();
  await expect(page).toHaveURL(/#supplier\/demo-volna\/reviews$/);
  const reviews = page.getByRole('heading', { name: /Отзывы.*4,7/ });
  await expect(reviews).toBeFocused();
  await expect(reviews).toBeInViewport();
  await page.reload();
  await expect(reviews).toBeFocused();
  await page.goBack();
  await expect(card).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: 'Объём' })).toHaveValue('20');
});

test('из таблицы рейтинг открывает профиль, а источник без отзывов показывает пустое состояние', async ({ page }) => {
  await page.goto('/?q=вода#catalog');
  await page.getByRole('button', { name: 'Сравнить 10 поставщиков' }).click();
  const dialog = page.getByRole('dialog', { name: 'Сравнение предложений' });
  const link = dialog.getByRole('row', { name: /^Рейтинг/ }).getByRole('link').first();
  const href = await link.getAttribute('href');
  await link.click();
  expect(new URL(page.url()).hash).toBe(href);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /^Отзывы/ })).toBeFocused();

  await page.goto('/#supplier/ingerman/reviews');
  await expect(page.getByRole('heading', { name: 'Отзывы', exact: true })).toBeFocused();
  await expect(page.getByText('Пока нет отзывов о поставщике.')).toBeInViewport();
});
