import { test, expect, type Page } from '@playwright/test';
import { freshApp } from './helpers';

/** A real finger tap: touch events, so the browser also sends its follow-up mouse events. */
async function fingerTap(page: Page, name: string) {
  const box = (await page.getByRole('button', { name }).boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(400);
}

test('tapping + on Home opens quick entry and it stays open', async ({ page }) => {
  await freshApp(page, '/');
  await fingerTap(page, '새 할 일 추가');
  await expect(page.getByRole('dialog', { name: '빠른 입력' })).toBeVisible();
});

test('tapping + in a list opens a new card with its title ready to type', async ({ page }) => {
  await freshApp(page, '/inbox');
  await fingerTap(page, '새 할 일 추가');
  await expect(page.getByRole('textbox', { name: '제목' })).toBeFocused();
});

test('card pickers open as a full-width sheet on the phone, with + hidden', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.evaluate(`(async () => { const { store, actions: a } = window.__todo; a.createTodo(store, { title: '폰 카드' }); })()`);
  await page.getByText('폰 카드').tap();
  await expect(page.getByRole('button', { name: '새 할 일 추가' })).toBeHidden();
  await page.getByRole('button', { name: '언제' }).tap();
  const vw = page.viewportSize()!;
  // Measured once the slide-up has settled.
  await expect.poll(async () => { const b = (await page.getByRole('dialog', { name: '언제' }).boundingBox())!; return b.x >= 0 && b.x + b.width <= vw.width + 0.5 && b.y + b.height <= vw.height + 0.5; }).toBe(true);
  const small = await page.evaluate(() => [...document.querySelectorAll('.popover button')].filter((b) => b.getBoundingClientRect().height < 43.5).map((b) => b.outerHTML.slice(0, 80) + ' ' + b.getBoundingClientRect().height));
  expect(small).toEqual([]);
});
