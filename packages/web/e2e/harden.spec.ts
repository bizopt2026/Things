import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

test('the ? shortcuts sheet closes with Escape and with its 닫기 button', async ({ page }) => {
  await freshApp(page, '/today');
  await page.keyboard.press('Shift+Slash');
  const sheet = page.getByRole('dialog', { name: '단축키' });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('타임라인의 시간 블록');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await page.keyboard.press('Shift+Slash');
  await sheet.getByRole('button', { name: '닫기' }).click();
  await expect(sheet).toBeHidden();
});

test('moving a time block with the arrow keys says where it went, with 실행 취소', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T09:30:00+09:00'));
  await freshApp(page, '/today');
  await seed(page, `const id = a.createTodo(store, { title: '집중 작업', when: { kind: 'date', date: '2026-12-08', evening: false } });
    a.addBlock(store, id, '2026-12-08T14:00:00+09:00[Asia/Seoul]');`);
  await page.locator('.tl-item.block').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.toast')).toContainText('시간 블록을 옮겼습니다: 14:15–15:15');
  await expect(page.locator('.toast').getByRole('button', { name: '실행 취소' })).toBeVisible();
});

test('a malformed event does not blank the app: the rest of Today still shows', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T09:30:00+09:00'));
  await freshApp(page, '/today');
  await seed(page, `a.createTodo(store, { title: '살아남는 할 일', when: { kind: 'date', date: '2026-12-08', evening: false } });
    a.createEvent(store, { title: '정상 일정', start: '2026-12-08T10:00:00+09:00[Asia/Seoul]', end: '2026-12-08T11:00:00+09:00[Asia/Seoul]', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'none' });
    a.createEvent(store, { title: '깨진 일정', start: '2026-12-08T12:00:00+09:00', end: '2026-12-08T13:00:00+09:00', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'none' });`);
  await expect(page.getByText('살아남는 할 일')).toBeVisible();
  await expect(page.locator('.timeline')).toContainText('정상 일정');
  await expect(page.getByRole('navigation').or(page.locator('aside')).first()).toBeVisible();
});
