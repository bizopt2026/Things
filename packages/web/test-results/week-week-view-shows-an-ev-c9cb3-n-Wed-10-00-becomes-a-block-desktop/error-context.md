# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: week.spec.ts >> week view shows an event on its weekday column and a todo dropped on Wed 10:00 becomes a block
- Location: e2e/week.spec.ts:11:1

# Error details

```
Error: expect(page).toHaveURL(expected) failed

Expected pattern: /\/week$/
Received string:  "http://localhost:5173/logbook"
Timeout: 5000ms

Call log:
  - Expect "toHaveURL" with timeout 5000ms
    14 × locator resolved to <html lang="ko">…</html>
       - unexpected value "http://localhost:5173/logbook"

```

```yaml
- complementary:
  - navigation "리스트":
    - link "수신함":
      - /url: /inbox
    - link "오늘 1":
      - /url: /today
  - navigation "일정":
    - link "예정":
      - /url: /upcoming
    - link "주간":
      - /url: /week
    - link "언제든지":
      - /url: /anytime
    - link "언젠가":
      - /url: /someday
    - link "완료 기록":
      - /url: /logbook
    - link "휴지통":
      - /url: /trash
  - button "새 프로젝트"
  - button "영역"
  - link "설정":
    - /url: /settings
- main:
  - heading "완료 기록" [level=1]
  - text: 완료한 일이 여기에 기록됩니다
```

# Test source

```ts
  1  | import { test, expect, type Page } from '@playwright/test';
  2  | import { freshApp, seed } from './helpers';
  3  | 
  4  | /** Date (YYYY-MM-DD) of this week's weekday n (1=Mon..7=Sun). */
  5  | const weekday = (page: Page, n: number) => page.evaluate((k) => {
  6  |   const d = new Date(); const dow = d.getDay() || 7; d.setDate(d.getDate() - dow + k);
  7  |   return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  8  | }, n);
  9  | const at = (date: string, hm: string) => `${date}T${hm}:00+09:00[Asia/Seoul]`;
  10 | 
  11 | test('week view shows an event on its weekday column and a todo dropped on Wed 10:00 becomes a block', async ({ page }) => {
  12 |   await freshApp(page, '/today');
  13 |   const thu = await weekday(page, 4); const wed = await weekday(page, 3);
  14 |   const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  15 |   await seed(page, `
  16 |     a.createEvent(store, { title: '스터디', start: '${at(thu, '13:00')}', end: '${at(thu, '14:00')}', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'auto' });
  17 |     a.createTodo(store, { title: '기획서', when: { kind: 'date', date: '${today}', evening: false } });`);
  18 |   await page.keyboard.press('Alt+7');
> 19 |   await expect(page).toHaveURL(/\/week$/);
     |                      ^ Error: expect(page).toHaveURL(expected) failed
  20 |   await expect(page.getByRole('region', { name: new RegExp(`^${Number(thu.slice(5, 7))}월 ${Number(thu.slice(8))}일`) })).toContainText('스터디');
  21 |   const wedCol = page.getByRole('region', { name: new RegExp(`^${Number(wed.slice(5, 7))}월 ${Number(wed.slice(8))}일`) });
  22 |   const row = page.locator('li[data-todo-id]').filter({ hasText: '기획서' });
  23 |   await row.hover();
  24 |   await page.mouse.down();
  25 |   await page.mouse.move(300, 300, { steps: 4 });
  26 |   const box = (await wedCol.locator('[data-hour="10"]').boundingBox())!;
  27 |   await page.mouse.move(box.x + 20, box.y + 2, { steps: 6 });
  28 |   await page.mouse.up();
  29 |   const blocks = await page.evaluate(() => (window as any).__todo.store.replica.state.blocks);
  30 |   expect(blocks).toHaveLength(1);
  31 |   expect(blocks[0].start).toBe(at(wed, '10:00'));
  32 |   await expect(wedCol.locator('.tl-item.block')).toContainText('기획서');
  33 | });
  34 | 
  35 | test('clicking an event in the week view opens the editor', async ({ page }) => {
  36 |   await freshApp(page, '/week');
  37 |   const tue = await weekday(page, 2);
  38 |   await seed(page, `a.createEvent(store, { title: '면담', start: '${at(tue, '15:00')}', end: '${at(tue, '16:00')}', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'auto' });`);
  39 |   await page.getByText('면담').click();
  40 |   await expect(page.getByRole('dialog')).toBeVisible();
  41 | });
  42 | 
  43 | test('a block whose todo is done renders as done', async ({ page }) => {
  44 |   await freshApp(page, '/today');
  45 |   const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  46 |   await seed(page, `
  47 |     const id = a.createTodo(store, { title: '끝난 일', when: { kind: 'date', date: '${today}', evening: false } });
  48 |     a.addBlock(store, id, '${at(today, '16:00')}');
  49 |     a.completeTodo(store, id);`);
  50 |   await expect(page.locator('.tl-item.block')).toHaveClass(/\bdone\b/);
  51 | });
  52 | 
```