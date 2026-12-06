import { test, expect, type Page } from '@playwright/test';
import { freshApp, seed } from './helpers';

/** Date (YYYY-MM-DD) of this week's weekday n (1=Mon..7=Sun). */
const weekday = (page: Page, n: number) => page.evaluate((k) => {
  const d = new Date(); const dow = d.getDay() || 7; d.setDate(d.getDate() - dow + k);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}, n);
const at = (date: string, hm: string) => `${date}T${hm}:00+09:00[Asia/Seoul]`;

test('week view shows an event on its weekday column and a todo dropped on Wed 10:00 becomes a block', async ({ page }) => {
  await freshApp(page, '/today');
  const thu = await weekday(page, 4); const wed = await weekday(page, 3);
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  await seed(page, `
    a.createEvent(store, { title: '스터디', start: '${at(thu, '13:00')}', end: '${at(thu, '14:00')}', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'auto' });
    a.createTodo(store, { title: '기획서', when: { kind: 'date', date: '${today}', evening: false } });`);
  await page.keyboard.press('Alt+4');
  await expect(page).toHaveURL(/\/week$/);
  await expect(page.getByRole('region', { name: new RegExp(`^${Number(thu.slice(5, 7))}월 ${Number(thu.slice(8))}일`) })).toContainText('스터디');
  const wedCol = page.getByRole('region', { name: new RegExp(`^${Number(wed.slice(5, 7))}월 ${Number(wed.slice(8))}일`) });
  const row = page.locator('li[data-todo-id]').filter({ hasText: '기획서' });
  await row.hover();
  await page.mouse.down();
  await page.mouse.move(300, 300, { steps: 4 });
  const box = (await wedCol.locator('[data-hour="10"]').boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 2, { steps: 6 });
  await page.mouse.up();
  const blocks = await page.evaluate(() => (window as any).__todo.store.replica.state.blocks);
  expect(blocks).toHaveLength(1);
  expect(blocks[0].start).toBe(at(wed, '10:00'));
  await expect(wedCol.locator('.tl-item.block')).toContainText('기획서');
});

test('clicking an event in the week view opens the editor', async ({ page }) => {
  await freshApp(page, '/week');
  const tue = await weekday(page, 2);
  await seed(page, `a.createEvent(store, { title: '면담', start: '${at(tue, '15:00')}', end: '${at(tue, '16:00')}', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'auto' });`);
  await page.getByText('면담').click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('a block whose todo is done renders as done', async ({ page }) => {
  await freshApp(page, '/today');
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  await seed(page, `
    const id = a.createTodo(store, { title: '끝난 일', when: { kind: 'date', date: '${today}', evening: false } });
    a.addBlock(store, id, '${at(today, '16:00')}');
    a.completeTodo(store, id);`);
  await expect(page.locator('.tl-item.block')).toHaveClass(/\bdone\b/);
});
