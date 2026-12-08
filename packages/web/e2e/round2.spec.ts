import { test, expect, type Page } from '@playwright/test';
import { freshApp, seed } from './helpers';

const TODAY = '2026-12-08';
const at = (hm: string) => `${TODAY}T${hm}:00+09:00[Asia/Seoul]`;
async function today(page: Page, fn = '') {
  await page.clock.setFixedTime(new Date(`${TODAY}T09:30:00+09:00`));
  await freshApp(page, '/today');
  if (fn) await seed(page, fn);
}
const ev = (title: string, s: string, e: string) => `a.createEvent(store, { title: '${title}', start: '${at(s)}', end: '${at(e)}', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'none' });`;

test('arrow keys keep focus on the block, even when it moves into another hour', async ({ page }) => {
  await today(page, `const id = a.createTodo(store, { title: '집중 작업', when: { kind: 'date', date: '${TODAY}', evening: false } });
    a.addBlock(store, id, '${at('14:00')}');`);
  await page.locator('.tl-item.block').focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
  await expect(page.locator('.toast')).toContainText('15:00–16:00');
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.blockId ?? null)).not.toBeNull();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.toast')).toContainText('15:15–16:15');
});

test('a block says it is busy in Outlook when it will be written there', async ({ page }) => {
  await today(page, `const id = a.createTodo(store, { title: '집중 작업', when: { kind: 'date', date: '${TODAY}', evening: false } });
    a.addBlock(store, id, '${at('14:00')}');`);
  const block = page.locator('.tl-item.block');
  await expect(block).toHaveAttribute('title', /집중 작업 · 14:00–15:00/);
});

test('the shortcuts sheet opens at its top, and the sidebar has a way to it', async ({ page }) => {
  await today(page);
  await page.getByRole('button', { name: '단축키' }).click();
  const sheet = page.getByRole('dialog', { name: '단축키' });
  await expect(sheet).toBeVisible();
  await expect(sheet).toBeFocused();
  expect(await sheet.evaluate((el) => el.scrollTop)).toBe(0);
});

test('Tab stops on the row, not on its completion box', async ({ page }) => {
  await today(page, `a.createTodo(store, { title: '하나', when: { kind: 'date', date: '${TODAY}', evening: false } });`);
  await expect(page.getByRole('checkbox', { name: '하나 완료로 표시' })).toHaveAttribute('tabindex', '-1');
});

test('Ctrl+Shift+N is left to the browser; Alt+N opens quick entry', async ({ page }) => {
  await today(page);
  await page.keyboard.press('Control+Shift+KeyN');
  await expect(page.getByRole('dialog', { name: '빠른 입력' })).toHaveCount(0);
  await page.keyboard.press('Alt+KeyN');
  await expect(page.getByRole('dialog', { name: '빠른 입력' })).toBeVisible();
});

test('an empty day keeps a timeline slot; clicking it starts a new event', async ({ page }) => {
  await today(page, `a.createTodo(store, { title: '할 일 하나', when: { kind: 'date', date: '${TODAY}', evening: false } });`);
  const band = page.getByRole('button', { name: /일정 없음/ });
  await expect(band).toBeVisible();
  await band.click();
  await expect(page.getByRole('dialog', { name: '일정 편집' })).toBeVisible();
});

test('dragging a to-do on an empty day opens the hours over the list without moving it', async ({ page }) => {
  await today(page, `a.createTodo(store, { title: '할 일 하나', when: { kind: 'date', date: '${TODAY}', evening: false } });`);
  const row = page.locator('main li[data-todo-id]').first();
  const y0 = (await row.boundingBox())!.y;
  await row.locator('.row').dispatchEvent('dragstart', { dataTransfer: await page.evaluateHandle(() => new DataTransfer()) });
  await expect(page.locator('.timeline.tl-empty.dragging .tl-hour[data-hour="7"]')).toBeAttached();
  expect((await row.boundingBox())!.y).toBe(y0);
  await row.locator('.row').dispatchEvent('dragend');
  await expect(page.locator('.timeline.dragging')).toHaveCount(0);
});

test('free time between events is a button that starts an event there; the current hour is shown', async ({ page }) => {
  await today(page, ev('주간 회의', '14:00', '15:00') + ev('저녁 약속', '19:00', '20:00'));
  await expect(page.locator('.tl-hour[data-hour="9"]')).toBeAttached();
  await expect(page.locator('.tl-now')).toBeAttached();
  await page.getByRole('button', { name: /15:00–19:00 4시간 비어 있음/ }).click();
  const dlg = page.getByRole('dialog', { name: '일정 편집' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByLabel('시작')).toHaveValue('15:00');
});

test('overlapping events sit in lanes that lead with the title', async ({ page }) => {
  await today(page, ev('왼쪽 회의', '14:00', '15:00') + ev('오른쪽 회의', '14:00', '15:00'));
  await expect(page.locator('.tl-item.laned')).toHaveCount(2);
  const [t, time] = await page.locator('.tl-item.laned').first().evaluate((el) => [el.querySelector('.tl-title')!.getBoundingClientRect().top, el.querySelector('.tl-time')!.getBoundingClientRect().top]);
  expect(t).toBeLessThan(time);
});
