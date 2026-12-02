import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

for (const { modal, count, width } of [
  { modal: false, count: 4, width: 1514 },
  { modal: false, count: 10, width: 1200 },
  { modal: true, count: 10, width: 1200 },
]) {
  const view = modal ? 'в окне сравнения' : 'на странице сравнения';
  test(`прокрутка колесом ${view}, выбрано поставщиков: ${count}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 });
    await page.goto('/?q=вода&destination=kazan&unit=l&quantity=20#catalog');
    const dialog = page.getByRole('dialog', { name: 'Сравнение предложений' });
    if (count === 10) {
      await page.getByRole('button', { name: 'Сравнить 10 поставщиков' }).click();
      if (!modal) await dialog.getByRole('button', { name: 'Закрыть окно' }).click();
    } else {
      const checks = page.getByRole('article').getByRole('checkbox');
      for (let index = 0; index < count; index++) await checks.nth(index).check();
    }
    if (!modal) {
      await page.getByRole('navigation').getByRole('link', { name: /^Сравнение/ }).click();
    }

    const table = (modal ? dialog : page.getByRole('main')).getByRole('region', { name: 'Таблица сравнения' });
    await expect(table.getByRole('columnheader')).toHaveCount(count + 1);
    const horizontalRange = await table.evaluate(el => el.scrollWidth - el.clientWidth);
    if (count === 4) expect(horizontalRange).toBe(0);
    else expect(horizontalRange).toBeGreaterThan(380);
    await table.getByRole('cell').first().hover();
    const documentY = () => page.evaluate(() => window.scrollY);
    const verticalOffset = modal ? () => table.evaluate(el => el.scrollTop) : documentY;
    const backgroundY = await documentY();
    const initialY = await verticalOffset();

    await page.mouse.wheel(0, 360);
    await expect.poll(verticalOffset).toBeGreaterThan(initialY + 100);
    const scrolledY = await verticalOffset();
    await page.mouse.wheel(0, -180);
    await expect.poll(verticalOffset).toBeLessThan(scrolledY - 60);

    if (horizontalRange > 0) {
      await page.mouse.wheel(380, 0);
      await expect.poll(() => table.evaluate(el => el.scrollLeft)).toBeGreaterThan(100);
    }
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
    if (modal) expect(await documentY()).toBe(backgroundY);
  });
}
