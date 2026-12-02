import { expect, test, type Page } from '@playwright/test';

const launcher = (page: Page) => page.getByRole('button', { name: 'Обучение', exact: true });
const guide = (page: Page) => page.getByRole('dialog', { name: 'Обучение', exact: true });

async function walk(page: Page, titles: string[]) {
  const button = launcher(page);
  const dialog = guide(page);
  await expect(dialog).toHaveCount(0);
  await button.click();
  for (const [index, title] of titles.entries()) {
    await expect(dialog.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(dialog).toContainText('Шаг ' + (index + 1) + ' из ' + titles.length);
    await expect.poll(() => page.evaluate(() => {
      const ring = document.querySelector('.tour-spotlight')?.getBoundingClientRect();
      const card = document.querySelector('.tour-card')?.getBoundingClientRect();
      return !!ring && !!card && [ring, card].every(box => box.top >= -1 && box.left >= -1
        && box.bottom <= innerHeight + 1 && box.right <= innerWidth + 1 && box.height > 15)
        && (card.bottom <= ring.top || card.top >= ring.bottom || card.right <= ring.left || card.left >= ring.right);
    })).toBe(true);
    await dialog.getByRole('button', { name: index === titles.length - 1 ? 'Готово' : 'Далее', exact: true }).click();
  }
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
}

test('профиль объясняет документы и расчёт доставки, обучение оставляет поставщика в избранном', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto('/#supplier/demo-volna');
  await page.getByRole('button', { name: /Добавить поставщика в избранное/ }).click();
  await walk(page, ['Сохраните поставщика', 'Откройте товар поставщика', 'Посмотрите отзывы', 'Проверьте документы', 'Оцените доставку']);
  await page.getByRole('link', { name: 'Избранное', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Профиль и ассортимент' })).toBeVisible();
  await walk(page, ['Товары и поставщики', 'Вернитесь к поставщику', 'Уберите из избранного']);
  await expect(page.getByRole('article', { name: 'Волна и зерно' })).toBeVisible();
});

test('обучение в закупке сохраняет заметку и оставляет черновик запроса закрытым', async ({ page }) => {
  const created = await page.request.post('/api/v1/purchases', { data: {
    name: 'Обучение закупкам', query: 'вода', destination: 'kazan', unit: 'l', quantity: 20, offerId: 'demo-volna-water',
  } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  try {
    await page.goto('/#purchases');
    await walk(page, ['Ваши закупки', 'Откройте закупку']);
    await page.getByRole('button', { name: 'Обучение закупкам', exact: true }).click();
    const note = page.getByLabel('Заметка');
    await note.fill('Ждём ответ к среде');
    await walk(page, ['Вернитесь к списку закупок', 'Сравните кандидатов', 'Повторите закупку', 'Проверьте сохранённые условия',
      'Отметьте результат переговоров', 'Подготовьте запрос цены']);
    await expect(note).toHaveValue('Ждём ответ к среде');
    await expect(page.getByRole('button', { name: 'Подготовить запрос' })).toHaveAttribute('aria-expanded', 'false');
  } finally { await page.request.delete('/api/v1/purchases/' + id); }
});
