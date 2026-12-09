import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

const T = (h: number) => `2026-12-08T${String(h).padStart(2, '0')}:00:00+09:00[Asia/Seoul]`;

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-08T09:30:00+09:00'));
  await freshApp(page, '/today');
  await seed(page, `
    a.createEvent(store, { title: '주간 회의', start: '${T(10)}', end: '${T(11)}', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'none' });
    a.createEvent(store, { title: '점심 약속', start: '${T(12)}', end: '${T(13)}', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'none' });
    for (const [h, t] of [[15, '셋'], [16, '넷'], [17, '다섯'], [19, '여섯'], [20, '일곱'], [21, '여덟']]) a.createEvent(store, { title: t, start: '2026-12-08T' + h + ':00:00+09:00[Asia/Seoul]', end: '2026-12-08T' + h + ':45:00+09:00[Asia/Seoul]', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'none' });
    a.createTodo(store, { title: '치과 예약 전화', when: { kind: 'date', date: '2026-12-08', evening: false } });
    a.createTodo(store, { title: '장보기', when: { kind: 'date', date: '2026-12-08', evening: true } });`);
});

test('Today stays quiet: no status line or free-time labels, events show their start time', async ({ page }) => {
  await expect(page.locator('.tl-nownext')).toHaveCount(0);
  await expect(page.locator('.timeline')).not.toContainText('비어 있음');
  await expect(page.locator('.tl-item').first()).toContainText('10:00');
  await expect(page.locator('.tl-item').first()).toHaveAttribute('aria-label', /10:00–11:00/);
});

test('a busy day scrolls inside the timeline and says how many events are below', async ({ page }) => {
  const more = page.getByRole('button', { name: /아래에 일정 \d+개 더/ });
  await expect(more).toBeVisible();
  const tl = (await page.locator('.timeline').boundingBox())!;
  expect(tl.height).toBeLessThan(360);
});

test('lists and checkboxes have distinct, plain names for screen readers', async ({ page }) => {
  await expect(page.getByRole('listbox', { name: '오늘 할 일', exact: true })).toBeVisible();
  await expect(page.getByRole('listbox', { name: '오늘 저녁 할 일' })).toBeVisible();
  await expect(page.getByRole('option', { name: '치과 예약 전화', exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: '치과 예약 전화 완료로 표시' })).toHaveAttribute('aria-checked', 'false');
});

test('free time gets room by its length: a 2-hour gap is taller than a 1-hour one', async ({ page }) => {
  // 11→12 (1h: 주간 회의 ends 11, 점심 12) and 13→15 (2h: 점심 ends 13, 셋 at 15).
  const h = async (name: RegExp) => (await page.getByRole('button', { name }).boundingBox())!.height;
  expect(await h(/13:00–15:00 비어 있음/)).toBeGreaterThan(await h(/11:00–12:00 비어 있음/));
});

test('a block moved onto an event says so in its toast', async ({ page }) => {
  await seed(page, `a.createTodoWithBlock(store, { title: '집중 작업' }, '${T(9)}');`);
  await page.locator('[data-block-id]', { hasText: '집중 작업' }).focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
  await expect(page.locator('.toast')).toContainText('10:00 주간 회의 일정과 겹칩니다');
});

test('Enter opens the card with the caret in the title; Esc closes it and keeps the row selected', async ({ page }) => {
  await page.getByText('치과 예약 전화').click();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: '할 일 제목' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: '할 일 편집' })).toHaveCount(0);
  await expect(page.locator('.row.selected')).toContainText('치과 예약 전화');
  await page.keyboard.press('Escape');
  await expect(page.locator('.row.selected')).toHaveCount(0);
});
