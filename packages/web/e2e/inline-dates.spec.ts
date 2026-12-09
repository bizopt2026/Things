import { test, expect } from '@playwright/test';
import { freshApp } from './helpers';

test('a new row reads its typed day and time range, as quick entry does', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.keyboard.press(' ');
  const input = page.getByRole('textbox', { name: '할 일 제목' });
  await expect(input).toBeFocused();
  await input.fill('회의 내일 14시부터 17시까지');
  await input.press('Enter');
  await expect(page.getByText('14:00–17:00에 시간을 잡았습니다')).toBeVisible();
  const saved = await page.evaluate(() => {
    const st = (window as any).__todo.store.replica.state;
    const t = st.todos.find((x: any) => x.title === '회의');
    const b = st.blocks.find((x: any) => x.todoId === t?.id);
    return { when: t?.when.kind, start: b?.start.slice(11, 16), end: b?.end.slice(11, 16) };
  });
  expect(saved).toEqual({ when: 'date', start: '14:00', end: '17:00' });
});

test('renaming an existing to-do keeps date words as plain title text', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.keyboard.press(' ');
  const input = page.getByRole('textbox', { name: '할 일 제목' });
  await input.fill('우유');
  await input.press('Enter');
  await page.getByText('우유', { exact: true }).click();
  await page.getByText('우유', { exact: true }).dblclick();
  const card = page.locator('input.card-title');
  await card.fill('우유 내일');
  await card.press('Enter');
  await expect.poll(() => page.evaluate(() => (window as any).__todo.store.replica.state.todos.map((t: any) => [t.title, t.when.kind])))
    .toEqual([['우유 내일', 'none']]);
});
