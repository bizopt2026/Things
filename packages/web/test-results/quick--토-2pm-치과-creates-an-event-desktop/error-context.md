# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: quick.spec.ts >> "토 2pm 치과" creates an event
- Location: e2e/quick.spec.ts:27:1

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: locator('section.up-day[data-date="2026-12-12"]')
Expected substring: "치과"
Received string:    "12토요일"
Timeout: 5000ms

Call log:
  - Expect "toContainText" locator('section.up-day[data-date="2026-12-12"]') with timeout 5000ms
  - waiting for locator('section.up-day[data-date="2026-12-12"]')
    14 × locator resolved to <section aria-label="토요일" class="up-day empty" data-date="2026-12-12">…</section>
       - unexpected value "12토요일"

```

```yaml
- region "토요일":
  - heading "12 토요일" [level=2]
```

# Test source

```ts
  1  | import { test, expect, type Page } from '@playwright/test';
  2  | import { freshApp } from './helpers';
  3  | 
  4  | type S = { todos: { title: string; when: unknown; deadline?: unknown; links: { url: string }[] }[]; events: { title: string; start: string; allDay: boolean }[] };
  5  | const state = (page: Page) => page.evaluate(() => (window as unknown as { __todo: { store: { replica: { state: S } } } }).__todo.store.replica.state);
  6  | /** Next date (after today) with the given weekday, 0=Sun..6=Sat, as YYYY-MM-DD in the page's zone. */
  7  | const nextDow = (page: Page, dow: number) => page.evaluate((dow) => {
  8  |   const d = new Date(); const add = ((dow - d.getDay() + 7) % 7) || 7; d.setDate(d.getDate() + add);
  9  |   return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  10 | }, dow);
  11 | const open = async (page: Page) => { await page.keyboard.press('Alt+n'); await expect(page.getByRole('dialog', { name: '빠른 입력' })).toBeVisible(); };
  12 | 
  13 | test('"보고서 금 3pm까지" creates a todo with Friday 15:00 deadline', async ({ page }) => {
  14 |   await freshApp(page, '/inbox');
  15 |   await open(page);
  16 |   await page.keyboard.type('보고서 금 3pm까지');
  17 |   await expect(page.getByRole('dialog', { name: '빠른 입력' }).getByText(/마감/)).toBeVisible();
  18 |   await page.keyboard.press('Enter');
  19 |   await expect(page.getByRole('dialog', { name: '빠른 입력' })).toBeHidden();
  20 |   const fri = await nextDow(page, 5);
  21 |   const s = await state(page);
  22 |   const t = s.todos.find((x) => x.title === '보고서')!;
  23 |   expect(t.deadline).toEqual({ kind: 'at', at: `${fri}T15:00:00+09:00[Asia/Seoul]` });
  24 |   await expect(page.getByText('보고서')).toBeVisible();
  25 | });
  26 | 
  27 | test('"토 2pm 치과" creates an event', async ({ page }) => {
  28 |   await freshApp(page, '/inbox');
  29 |   await open(page);
  30 |   await page.keyboard.type('토 2pm 치과');
  31 |   await expect(page.getByRole('radio', { name: '일정' })).toBeChecked();
  32 |   await page.keyboard.press('Enter');
  33 |   const sat = await nextDow(page, 6);
  34 |   const s = await state(page);
  35 |   expect(s.events.find((e) => e.title === '치과')?.start).toBe(`${sat}T14:00:00+09:00[Asia/Seoul]`);
  36 |   expect(s.todos).toHaveLength(0);
  37 |   await page.goto('/upcoming');
> 38 |   await expect(page.locator(`section.up-day[data-date="${sat}"]`)).toContainText('치과');
     |                                                                    ^ Error: expect(locator).toContainText(expected) failed
  39 | });
  40 | 
  41 | test('clicking the highlighted 내일 keeps "내일" in the title and no date', async ({ page }) => {
  42 |   await freshApp(page, '/inbox');
  43 |   await open(page);
  44 |   await page.keyboard.type('내일 전화');
  45 |   await page.getByRole('button', { name: '내일 해석 무시' }).click();
  46 |   await page.getByRole('textbox', { name: '빠른 입력' }).press('Enter');
  47 |   const s = await state(page);
  48 |   expect(s.todos[0]).toMatchObject({ title: '내일 전화', when: { kind: 'none' } });
  49 | });
  50 | 
  51 | test('kind toggle turns an event into a todo with when', async ({ page }) => {
  52 |   await freshApp(page, '/inbox');
  53 |   await open(page);
  54 |   await page.keyboard.type('토 2pm 치과');
  55 |   await page.getByRole('radio', { name: '할 일' }).click();
  56 |   await page.getByRole('textbox', { name: '빠른 입력' }).press('Enter');
  57 |   const sat = await nextDow(page, 6);
  58 |   const s = await state(page);
  59 |   expect(s.events).toHaveLength(0);
  60 |   expect(s.todos[0]).toMatchObject({ title: '치과', when: { kind: 'date', date: sat } });
  61 | });
  62 | 
  63 | test('/add?title=x&url=https://a.b opens prefilled and saves the link', async ({ page }) => {
  64 |   await freshApp(page, '/inbox');
  65 |   await page.goto('/add?title=x&url=https%3A%2F%2Fa.b');
  66 |   const box = page.getByRole('textbox', { name: '빠른 입력' });
  67 |   await expect(box).toHaveValue('x');
  68 |   await box.press('Enter');
  69 |   await expect(page).not.toHaveURL(/\/add/);
  70 |   const s = await state(page);
  71 |   expect(s.todos[0]).toMatchObject({ title: 'x', links: [{ url: 'https://a.b' }] });
  72 | });
  73 | 
  74 | test('quick entry on Today defaults When to today; Escape closes without saving', async ({ page }) => {
  75 |   await freshApp(page, '/today');
  76 |   await open(page);
  77 |   await page.keyboard.type('버릴 일');
  78 |   await page.keyboard.press('Escape');
  79 |   await expect(page.getByRole('dialog', { name: '빠른 입력' })).toBeHidden();
  80 |   expect((await state(page)).todos).toHaveLength(0);
  81 |   await open(page);
  82 |   await page.keyboard.type('장보기');
  83 |   await page.keyboard.press('Enter');
  84 |   await expect(page.getByText('장보기')).toBeVisible();
  85 | });
  86 | 
```