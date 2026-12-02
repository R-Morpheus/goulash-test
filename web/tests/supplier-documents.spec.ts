import { expect, test } from '@playwright/test';

test('демообразец открывается из профиля и относится только к указанному товару', async ({ page }) => {
  await page.goto('/#supplier/demo-volna');
  const section = page.getByRole('region', { name: 'Документы и сертификаты' });
  const certificate = section.getByRole('link', { name: /Сертификат качества.*Вода питьевая негазированная.*Демообразец/ });
  await expect(certificate).toBeVisible();
  const [sample] = await Promise.all([page.waitForEvent('popup'), certificate.click()]);
  await expect(sample.getByRole('heading', { name: 'Сертификат качества' })).toBeVisible();
  await expect(sample.getByText('Демонстрационный образец', { exact: true })).toBeVisible();
  await expect(sample.getByText('Волна и зерно', { exact: true })).toBeVisible();
  await expect(sample.getByText('Вода питьевая негазированная', { exact: true })).toBeVisible();
  await sample.close();

  const acceptance = section.getByRole('link', { name: /Условия приёмки/ });
  await expect(acceptance).toContainText('Весь ассортимент');
  const [terms] = await Promise.all([page.waitForEvent('popup'), acceptance.click()]);
  await expect(terms.getByRole('heading', { name: 'Условия приёмки партии' })).toBeVisible();
  await expect(terms.getByText('Весь ассортимент поставщика')).toBeVisible();
  await terms.close();

  await page.getByRole('button', { name: /Какао-порошок натуральный/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Сертификаты на этот товар пока не опубликованы.')).toBeVisible();
  await expect(dialog.getByRole('link', { name: /Условия приёмки партии/ })).toBeVisible();
  await expect(dialog.getByRole('link', { name: /Сертификат качества/ })).toHaveCount(0);
});

test('продавец без опубликованных документов показывает пустое состояние', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/#supplier/demo-neva-baza');
  const section = page.getByRole('region', { name: 'Документы и сертификаты' });
  await expect(section.getByText('В каталоге пока нет документов и сертификатов этого поставщика.')).toBeVisible();
  await expect(section.getByRole('link')).toHaveCount(0);
  await page.getByRole('button', { name: /Вода питьевая негазированная/ }).click();
  await expect(page.getByRole('dialog').getByText('Документы и сертификаты на этот товар пока не опубликованы.')).toBeVisible();
});

test('сравнение показывает документы на воду и отделяет поставщика без сведений', async ({ page }) => {
  await page.goto('/?q=вода&unit=l&quantity=10#catalog');
  for (const name of ['Волна и зерно', 'Невский припас']) {
    const card = page.getByRole('article').filter({ has: page.getByRole('link', { name, exact: true }) });
    await card.getByRole('checkbox').check();
  }
  await page.getByRole('link', { name: /Сравнение/ }).click();
  const documents = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Документы на товар' }) });
  await expect(documents.getByRole('cell').first()).toContainText('Сертификат качества · образец');
  await expect(documents.getByRole('cell').last()).toContainText('Документы и сертификаты на этот товар пока не опубликованы.');
});
