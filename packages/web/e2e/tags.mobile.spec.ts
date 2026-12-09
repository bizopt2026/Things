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
