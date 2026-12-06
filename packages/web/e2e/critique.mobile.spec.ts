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
