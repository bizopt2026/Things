import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

test('phone: many tags stay one scrollable row and do not widen the page (mobile)', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `for (let i = 0; i < 14; i++) { const t = a.createTag(store, '긴 태그 이름 ' + i); a.createTodo(store, { title: '할 일 ' + i, tagIds: [t] }); }`);
  const bar = page.getByRole('group', { name: '태그 필터' });
  await expect(bar).toBeVisible();
  const m = await bar.evaluate((e) => {
    const tops = new Set([...e.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().top)));
    return { rows: tops.size, scrolls: e.scrollWidth > e.clientWidth, page: document.documentElement.scrollWidth <= window.innerWidth };
  });
  expect(m).toEqual({ rows: 1, scrolls: true, page: true });
});

test('phone: + under a tag filter adds a to-do with that tag (mobile)', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `const w = a.createTag(store, '업무'); a.createTodo(store, { title: '보고서', tagIds: [w] }); a.createTodo(store, { title: '청소' });`);
  await page.getByRole('group', { name: '태그 필터' }).getByRole('button', { name: '업무' }).click();
  await page.getByRole('button', { name: '새 할 일 추가' }).click();
  await page.keyboard.type('회의 준비');
  await page.keyboard.press('Enter');
  await expect(page.locator('main li[data-todo-id]').filter({ hasText: '회의 준비' })).toBeVisible();
});
