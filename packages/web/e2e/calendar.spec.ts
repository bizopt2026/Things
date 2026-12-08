import { test, expect, type Page } from '@playwright/test';
import { freshApp, seed } from './helpers';

const day = (page: Page, offset: number) => page.evaluate((o) => {
  const d = new Date(); d.setDate(d.getDate() + o);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}, offset);
const at = (date: string, hm: string) => `${date}T${hm}:00+09:00[Asia/Seoul]`;
const put = (collection: string, id: string, fields: object) =>
  `store.commit([{ kind: 'put', collection: '${collection}', id: '${id}', fields: ${JSON.stringify({ id, ...fields })} }], 'seed');`;

test('today shows external 09:00, event 12:30, block 14:00 in order', async ({ page }) => {
  await freshApp(page, '/today');
  const d = await day(page, 0);
  await seed(page, [
    put('external', 'x1', { title: '주간회의', start: at(d, '09:00'), end: at(d, '10:00'), allDay: false }),
    put('events', 'e1', { title: '점심 약속', start: at(d, '12:30'), end: at(d, '13:30'), allDay: false, notes: '', alertMinutes: 10, outlookBusy: 'auto' }),
    `a.createTodo(store, { id: 't1', title: '보고서 초안', when: { kind: 'date', date: '${d}', evening: false } });`,
    put('blocks', 'b1', { todoId: 't1', start: at(d, '14:00'), end: at(d, '15:00') }),
  ].join('\n'));
  const items = page.getByRole('region', { name: '오늘 일정' }).locator('.tl-item');
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText('주간회의');
  await expect(items.nth(0)).toContainText('Outlook');
  await expect(items.nth(1)).toContainText('점심 약속');
  await expect(items.nth(2)).toContainText('보고서 초안');
});

test('dragging a todo to 14:00 creates a 1h block and the todo stays in Today', async ({ page }) => {
  await freshApp(page, '/today');
  const d = await day(page, 0);
  await seed(page, `a.createTodo(store, { title: '집중 작업', when: { kind: 'date', date: '${d}', evening: false } });`);
  const row = page.locator('li[data-todo-id]').filter({ hasText: '집중 작업' });
  await row.hover();
  await page.mouse.down();
  await page.mouse.move(400, 300, { steps: 4 });
  const hour = page.locator('[data-hour="14"]');
  await expect(hour).toBeVisible();
  await hour.evaluate((e) => e.scrollIntoView({ block: 'center' })); // the Today timeline scrolls inside a bounded height
  const box = (await hour.boundingBox())!;
  await page.mouse.move(box.x + 120, box.y + 2, { steps: 6 });
  await expect(page.getByTestId('drop-guide')).toContainText('14:00');
  await page.mouse.up();
  const blocks = await page.evaluate(() => (window as any).__todo.store.replica.state.blocks);
  expect(blocks).toHaveLength(1);
  expect(blocks[0].start).toBe(at(d, '14:00'));
  expect(blocks[0].end).toBe(at(d, '15:00'));
  await expect(page.getByRole('region', { name: '오늘 일정' }).locator('.tl-item')).toContainText('집중 작업');
  await expect(row).toBeVisible();
});

test('event editor saves a weekly event that appears next week in Upcoming', async ({ page }) => {
  await freshApp(page, '/upcoming');
  const d = await day(page, 2);
  await page.getByRole('button', { name: '새 일정' }).click();
  const ed = page.getByRole('dialog', { name: '일정 편집' });
  await ed.getByLabel('제목').fill('요가');
  await ed.getByLabel('날짜').fill(d);
  await ed.getByLabel('시작').fill('07:00');
  await ed.getByLabel('종료').fill('08:00');
  await ed.getByRole('button', { name: '더 보기' }).click();
  await ed.getByLabel('반복').selectOption('weekly');
  await ed.getByRole('button', { name: '저장' }).click();
  await expect(ed).toBeHidden();
  const next = await day(page, 9), between = await day(page, 3);
  await expect(page.locator(`section.up-day[data-date="${d}"]`)).toContainText('07:00');
  await expect(page.locator(`section.up-day[data-date="${d}"]`)).toContainText('요가');
  await expect(page.locator(`section.up-day[data-date="${next}"]`)).toContainText('요가');
  await expect(page.locator(`section.up-day[data-date="${between}"]`)).not.toContainText('요가');
});

test('upcoming shows deadline-only todo under its date', async ({ page }) => {
  await freshApp(page, '/upcoming');
  const d = await day(page, 3);
  await seed(page, `a.createTodo(store, { title: '세금 신고', deadline: { kind: 'date', date: '${d}' } });`);
  const sec = page.locator(`section.up-day[data-date="${d}"]`);
  await expect(sec).toContainText('세금 신고');
});

test('outlook event opens a read-only detail sheet (no editor)', async ({ page }) => {
  await freshApp(page, '/today');
  const d = await day(page, 0);
  await seed(page, put('external', 'x1', { title: '임원 보고', start: at(d, '10:00'), end: at(d, '11:00'), allDay: false }));
  await page.getByText('임원 보고').click();
  await expect(page.getByRole('dialog', { name: '일정 편집' })).toHaveCount(0);
  const sheet = page.getByRole('dialog', { name: '임원 보고' });
  await expect(sheet).toContainText('10:00–11:00');
  await expect(sheet).toContainText('Outlook에서 고치면');
  await expect(sheet.locator('input, select, textarea')).toHaveCount(0);
});

test('B on a selected todo opens time sheet and books it', async ({ page }) => {
  await freshApp(page, '/today');
  const d = await day(page, 0);
  await seed(page, `a.createTodo(store, { title: '전화', when: { kind: 'date', date: '${d}', evening: false } });`);
  await page.getByText('전화').click();
  await page.keyboard.press('b');
  const sheet = page.getByRole('dialog', { name: '시간 잡기' });
  await sheet.getByLabel('시작').fill('16:30');
  await sheet.getByLabel('길이').selectOption('30');
  await sheet.getByRole('button', { name: '잡기' }).click();
  const blocks = await page.evaluate(() => (window as any).__todo.store.replica.state.blocks);
  expect(blocks[0]).toMatchObject({ start: at(d, '16:30'), end: at(d, '17:00') });
});
