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

test('desktop: dragging a row onto a sidebar project moves it there', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createProject(store, { title: '이사' }); a.createTodo(store, { title: '짐 싸기' }); a.createTodo(store, { title: '남기' });`);
  const project = page.locator('.sidebar').getByRole('link', { name: '이사' });
  await page.locator('li[data-todo-id]').filter({ hasText: '짐 싸기' }).locator('.row').dragTo(project);
  await expect(page.getByText('이사로 옮겼습니다')).toBeVisible();
  await expect.poll(() => page.locator('li[data-todo-id] .row-title').allTextContents()).toEqual(['남기']);
  await project.click();
  await expect(page.locator('li[data-todo-id]').filter({ hasText: '짐 싸기' })).toBeVisible();
});

test('desktop: dragging a selected row onto 오늘 takes the whole selection', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '하나' }); a.createTodo(store, { title: '둘' }); a.createTodo(store, { title: '셋' });`);
  const rows = page.locator('li[data-todo-id]');
  await rows.filter({ hasText: '하나' }).locator('.row').click();
  await rows.filter({ hasText: '둘' }).locator('.row').click({ modifiers: ['Shift'] });
  await rows.filter({ hasText: '둘' }).locator('.row').dragTo(page.locator('.sidebar').getByRole('link', { name: /^오늘/ }));
  await expect(page.getByText('2개를 오늘로 옮겼습니다')).toBeVisible();
  await page.locator('.sidebar').getByRole('link', { name: /^오늘/ }).click();
  await expect.poll(() => page.locator('li[data-todo-id] .row-title').allTextContents()).toEqual(expect.arrayContaining(['하나', '둘']));
});
