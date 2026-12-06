import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

test('creating a todo in Inbox with Space shows it', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.keyboard.press('Space');
  await page.keyboard.type('우유 사기');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listitem').filter({ hasText: '우유 사기' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Inbox/ })).toContainText('1');
});

test('checking a todo keeps it 1.2s then removes it; clicking again within 1.2s keeps it', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: 'A' }); a.createTodo(store, { title: 'B' });`);
  const a = page.getByRole('listitem').filter({ hasText: 'A' });
  await a.getByRole('checkbox').click();
  await page.waitForTimeout(600);
  await expect(a).toBeVisible();
  await expect(a.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
  await expect(a).toBeHidden({ timeout: 2500 });
  const b = page.getByRole('listitem').filter({ hasText: 'B' });
  await b.getByRole('checkbox').click();
  await page.waitForTimeout(300);
  await b.getByRole('checkbox').click();
  await page.waitForTimeout(1500);
  await expect(b).toBeVisible();
  await expect(b.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
});

test('undo toast restores a completed todo', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '되돌릴 일' });`);
  await page.getByRole('listitem').filter({ hasText: '되돌릴 일' }).getByRole('checkbox').click();
  await expect(page.getByRole('listitem').filter({ hasText: '되돌릴 일' })).toBeHidden({ timeout: 2500 });
  await page.getByRole('button', { name: '실행 취소' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: '되돌릴 일' })).toBeVisible();
});

test('two quick completions both disappear and undo restores the last one first', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '첫째' }); a.createTodo(store, { title: '둘째' });`);
  await page.getByRole('listitem').filter({ hasText: '첫째' }).getByRole('checkbox').click();
  await page.getByRole('listitem').filter({ hasText: '둘째' }).getByRole('checkbox').click();
  await expect(page.getByRole('listitem')).toHaveCount(0, { timeout: 3000 });
  await page.getByRole('button', { name: '실행 취소' }).click();
  await expect(page.getByRole('listitem')).toHaveText([/둘째/]);
});

test('a 300-char title renders on one line with ellipsis', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '가'.repeat(300) });`);
  const title = page.getByRole('listitem').first().locator('.row-title');
  const box = await title.boundingBox();
  expect(box!.height).toBeLessThan(30);
  expect(await title.evaluate((el) => getComputedStyle(el).textOverflow)).toBe('ellipsis');
});

test('sidebar counts update', async ({ page }) => {
  await freshApp(page, '/today');
  await seed(page, `const d = new Date(); const today = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    a.createTodo(store, { title: 't1', when: { kind: 'date', date: today, evening: false }, location: { kind: 'area', areaId: 'x' } });
    a.createTodo(store, { title: 'i1' }); a.createTodo(store, { title: 'i2' });`);
  await expect(page.getByRole('link', { name: /Inbox/ })).toContainText('2');
  await expect(page.getByRole('link', { name: /Today/ })).toContainText('1');
});

test('project progress pie reflects completed/total', async ({ page }) => {
  await freshApp(page, '/today');
  await seed(page, `const p = a.createProject(store, { title: '이사 준비' });
    const t1 = a.createTodo(store, { title: 'a', location: { kind: 'project', projectId: p } });
    a.createTodo(store, { title: 'b', location: { kind: 'project', projectId: p } });
    a.completeTodo(store, t1);`);
  await expect(page.getByRole('link', { name: /이사 준비/ }).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
});
