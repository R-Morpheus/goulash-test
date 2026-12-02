import { expect, test, type Page } from '@playwright/test';

const launcher = (page: Page) => page.getByRole('button', { name: 'Обучение', exact: true });
const guide = (page: Page) => page.getByRole('dialog', { name: 'Обучение', exact: true });
const water = '/?q=вода&destination=kazan&unit=l&quantity=20#catalog';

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

test('на телефоне обучение в пустом сравнении, избранном и закупках показывает первые действия', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#comparison');
  await walk(page, ['Сравнение поставщиков', 'Выберите предложения в каталоге']);
  await page.getByRole('link', { name: 'Избранное', exact: true }).click();
  await walk(page, ['Товары и поставщики', 'Сохраните первый вариант']);
  await page.getByRole('link', { name: 'Мои закупки', exact: true }).click();
  await walk(page, ['Ваши закупки', 'Создайте первую закупку']);
  await launcher(page).click();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Избранное', exact: true })).toBeVisible();
  await expect(guide(page)).toHaveCount(0);
});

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

test('при выбранных поставщиках обучение показывает таблицу, управление составом и различия', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(water);
  const cards = page.getByRole('article');
  await cards.nth(0).getByRole('checkbox').check();
  await cards.nth(1).getByRole('checkbox').check();
  await page.getByRole('link', { name: /Сравнение/ }).click();
  await expect(page.getByRole('region', { name: 'Таблица сравнения' })).toBeVisible();
  await walk(page, ['Сравнение поставщиков', 'Измените состав сравнения', 'Сопоставьте условия', 'Оставьте только различия']);
  await expect(page.getByRole('checkbox', { name: 'Только различия' })).not.toBeChecked();
  await expect(page.getByRole('button', { name: /Убрать из сравнения:/ })).toHaveCount(2);
});
