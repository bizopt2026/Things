import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

test('phone: a heading is archived from its menu and restored from the foot without overflow (mobile)', async ({ page }) => {
  await freshApp(page, '/inbox');
  const id = await page.evaluate(() => { const w = window as any; const a = w.__todo.actions, store = w.__todo.store; const p = a.createProject(store, { title: '이사' }); const h = a.createHeading(store, p, '포장');
    a.createTodo(store, { title: '박스 사기', location: { kind: 'project', projectId: p, headingId: h } }); return p; });
  await page.evaluate(() => (window as any).__todo.store.flush());
  await page.goto(`/project/${id}`);
  await page.getByRole('button', { name: '머리글 메뉴' }).click();
  await page.getByRole('menuitem', { name: '보관' }).click();
  await page.getByRole('button', { name: '보관', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '머리글 이름' })).toHaveCount(0);
  await page.getByRole('button', { name: '보관된 머리글 1개' }).click();
  await expect(page.getByText('포장')).toBeVisible();
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: '되돌리기' }).click();
  await expect(page.getByRole('textbox', { name: '머리글 이름' })).toHaveValue('포장');
  expect(await fits()).toBe(true);
});
