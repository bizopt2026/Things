import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

test('magic plus tap opens quick entry, and what is typed lands in this list (mobile)', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '기존' });`);
  await page.getByRole('button', { name: '새 할 일 추가' }).click();
  const dlg = page.getByRole('dialog', { name: '빠른 입력' });
  await expect(dlg).toBeVisible();
  await page.keyboard.type('새 메모');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(page.locator('main li[data-todo-id]').filter({ hasText: '새 메모' })).toBeVisible();
});

test('magic plus drag between rows inserts there (mobile)', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '첫째' }); a.createTodo(store, { title: '둘째' }); a.createTodo(store, { title: '셋째' });`);
  const btn = await page.getByRole('button', { name: '새 할 일 추가' }).boundingBox();
  const first = await page.getByText('첫째').boundingBox();
  await page.mouse.move(btn!.x + btn!.width / 2, btn!.y + btn!.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(400);
  const y = first!.y + first!.height + 2; // just below 첫째 → between 첫째 and 둘째
  await page.mouse.move(first!.x + 40, y, { steps: 8 });
  await expect(page.getByTestId('insert-line')).toBeVisible();
  await page.mouse.up();
  const rows = page.locator('main li[data-todo-id]');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText('첫째');
  await expect(rows.nth(1).getByRole('group', { name: '할 일 편집' })).toBeVisible();
  await expect(rows.nth(2)).toContainText('둘째');
});
