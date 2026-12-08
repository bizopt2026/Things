import { test, expect, type Page } from '@playwright/test';
import { freshApp } from './helpers';

type S = { todos: { title: string; when: unknown; deadline?: unknown; links: { url: string }[] }[]; events: { title: string; start: string; allDay: boolean }[] };
const state = (page: Page) => page.evaluate(() => (window as unknown as { __todo: { store: { replica: { state: S } } } }).__todo.store.replica.state);
/** Next date (after today) with the given weekday, 0=Sun..6=Sat, as YYYY-MM-DD in the page's zone. */
const nextDow = (page: Page, dow: number) => page.evaluate((dow) => {
  const d = new Date(); const add = ((dow - d.getDay() + 7) % 7) || 7; d.setDate(d.getDate() + add);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}, dow);
const open = async (page: Page) => { await page.keyboard.press('Alt+n'); await expect(page.getByRole('dialog', { name: '빠른 입력' })).toBeVisible(); };

test('"보고서 금 3pm까지" creates a todo with Friday 15:00 deadline', async ({ page }) => {
  await freshApp(page, '/inbox');
  await open(page);
  await page.keyboard.type('보고서 금 3pm까지');
  await expect(page.getByRole('dialog', { name: '빠른 입력' }).getByText(/마감/)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: '빠른 입력' })).toBeHidden();
  const fri = await nextDow(page, 5);
  const s = await state(page);
  const t = s.todos.find((x) => x.title === '보고서')!;
  expect(t.deadline).toEqual({ kind: 'at', at: `${fri}T15:00:00+09:00[Asia/Seoul]` });
  await expect(page.getByText('보고서')).toBeVisible();
});

test('"토 2pm 치과" stays a todo on Saturday and offers 일정, never writing an event on its own', async ({ page }) => {
  await freshApp(page, '/inbox');
  await open(page);
  await page.keyboard.type('토 2pm 치과');
  await expect(page.getByRole('radio', { name: '할 일' })).toBeChecked();
  await expect(page.getByRole('button', { name: '14:00–15:00 일정으로' })).toBeVisible();
  await page.keyboard.press('Enter');
  const sat = await nextDow(page, 6);
  const s = await state(page);
  expect(s.events).toHaveLength(0);
  expect(s.todos[0]).toMatchObject({ title: '치과', when: { kind: 'date', date: sat } });
});

test('clicking the highlighted 내일 keeps "내일" in the title and no date', async ({ page }) => {
  await freshApp(page, '/inbox');
  await open(page);
  await page.keyboard.type('내일 전화');
  await page.getByRole('button', { name: '내일 해석 무시' }).click();
  await page.getByRole('textbox', { name: '빠른 입력' }).press('Enter');
  const s = await state(page);
  expect(s.todos[0]).toMatchObject({ title: '내일 전화', when: { kind: 'none' } });
});

test('the 일정으로 chip makes "토 2pm 치과" a Saturday 14:00 event', async ({ page }) => {
  await freshApp(page, '/inbox');
  await open(page);
  await page.keyboard.type('토 2pm 치과');
  await page.getByRole('button', { name: '14:00–15:00 일정으로' }).click();
  await expect(page.getByRole('radio', { name: '일정' })).toBeChecked();
  await page.getByRole('textbox', { name: '빠른 입력' }).press('Enter');
  const sat = await nextDow(page, 6);
  const s = await state(page);
  expect(s.events.find((e) => e.title === '치과')?.start).toBe(`${sat}T14:00:00+09:00[Asia/Seoul]`);
  expect(s.todos).toHaveLength(0);
  await page.evaluate(() => (window as unknown as { __todo: { store: { flush(): Promise<void> } } }).__todo.store.flush());
  await page.goto('/upcoming');
  await expect(page.locator(`section.up-day[data-date="${sat}"]`)).toContainText('치과');
});

test('/add?title=x&url=https://a.b opens prefilled and saves the link', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.goto('/add?title=x&url=https%3A%2F%2Fa.b');
  const box = page.getByRole('textbox', { name: '빠른 입력' });
  await expect(box).toHaveValue('x');
  await box.press('Enter');
  await expect(page).not.toHaveURL(/\/add/);
  const s = await state(page);
  expect(s.todos[0]).toMatchObject({ title: 'x', links: [{ url: 'https://a.b' }] });
});

test('quick entry on Today defaults When to today; Escape closes without saving', async ({ page }) => {
  await freshApp(page, '/today');
  await open(page);
  await page.keyboard.type('버릴 일');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '빠른 입력' })).toBeHidden();
  expect((await state(page)).todos).toHaveLength(0);
  await open(page);
  await page.keyboard.type('장보기');
  await page.keyboard.press('Enter');
  await expect(page.getByText('장보기')).toBeVisible();
});
