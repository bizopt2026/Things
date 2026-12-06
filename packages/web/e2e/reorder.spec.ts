import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

test('desktop: dragging a row onto another reorders the list', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '첫째' }); a.createTodo(store, { title: '둘째' }); a.createTodo(store, { title: '셋째' });`);
  const c = page.locator('li[data-todo-id]').filter({ hasText: '셋째' });
  const a = (await page.locator('li[data-todo-id]').filter({ hasText: '첫째' }).boundingBox())!;
  await c.hover();
  await page.mouse.down();
  await page.mouse.move(a.x + 100, a.y + 20, { steps: 4 });
  await page.mouse.move(a.x + 100, a.y + 4, { steps: 4 });
  await expect(page.getByTestId('reorder-line')).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => page.locator('li[data-todo-id] .row-title').allTextContents()).toEqual(['셋째', '첫째', '둘째']);
});
