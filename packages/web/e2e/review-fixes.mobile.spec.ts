import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

test('/add outside the installed app and unpaired warns that it saves only in this browser', async ({ page }) => {
  await freshApp(page, '/add?title=x');
  await expect(page.getByRole('dialog')).toContainText('이 브라우저에만 저장');
});

test('rows let the page pan and pinch-zoom; rows are not HTML-draggable on touch', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '줌' });`);
  const li = page.getByRole('listitem').first();
  await expect(li).toBeVisible();
  const actions = await page.evaluate(() => [...document.querySelectorAll('main li, main li *')].map((e) => getComputedStyle(e).touchAction).filter((t) => t !== 'auto'));
  expect(actions.every((t) => t.includes('pinch-zoom') || t === 'manipulation')).toBe(true);
  expect(await page.locator('main [draggable="true"]').count()).toBe(0);
});

test('text fields in the card and quick entry are at least 16px (no iOS zoom on focus)', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `const id = a.createTodo(store, { title: '크기', checklist: [{ id: 'c1', title: '항목', done: false, order: 'a0' }] });`);
  await page.getByText('크기').tap();
  await expect(page.getByRole('group', { name: '할 일 편집' })).toBeVisible();
  const small = await page.evaluate(() => [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]), textarea, select')]
    .filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.outerHTML.slice(0, 60)));
  expect(small).toEqual([]);
});
