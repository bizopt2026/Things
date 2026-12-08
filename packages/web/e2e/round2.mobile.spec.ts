import { test, expect, type Page } from '@playwright/test';
import { freshApp, seed } from './helpers';

const TODAY = '2026-12-08';
const at = (hm: string) => `${TODAY}T${hm}:00+09:00[Asia/Seoul]`;
async function today(page: Page, fn = '') {
  await page.clock.setFixedTime(new Date(`${TODAY}T09:30:00+09:00`));
  await freshApp(page, '/today');
  if (fn) await seed(page, fn);
}

test('long-press a to-do and drop it on the timeline: it gets a time block (mobile)', async ({ page }) => {
  await today(page, `a.createTodo(store, { title: '보고서 쓰기', when: { kind: 'date', date: '${TODAY}', evening: false } });
    a.createEvent(store, { title: '회의', start: '${at('10:00')}', end: '${at('11:00')}', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'none' });`);
  const row = (await page.locator('main li[data-todo-id]').filter({ hasText: '보고서 쓰기' }).boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const x0 = row.x + row.width / 2, y0 = row.y + row.height / 2;
  await send('touchStart', x0, y0);
  await page.waitForTimeout(450);
  await send('touchMove', x0, y0 - 2);
  // The timeline has opened 07–22 as a drop target: aim at the 11:00 line.
  const hour = (await page.locator('.tl-hour[data-hour="11"]').boundingBox())!;
  for (let i = 1; i <= 8; i++) await send('touchMove', x0, y0 + ((hour.y + 2 - y0) * i) / 8);
  await send('touchEnd');
  await expect(page.locator('.toast')).toContainText('11:00에 시간을 잡았습니다');
  await expect(page.locator('.tl-item.block')).toContainText('보고서 쓰기');
});

test('swiping left marks the row the 언제 sheet is for (mobile)', async ({ page }) => {
  await today(page, `a.createTodo(store, { title: '스와이프 대상', when: { kind: 'date', date: '${TODAY}', evening: false } });`);
  const li = page.locator('main li[data-todo-id]').filter({ hasText: '스와이프 대상' });
  const b = (await li.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await send('touchStart', b.x + b.width - 60, b.y + b.height / 2);
  for (let i = 1; i <= 8; i++) await send('touchMove', b.x + b.width - 60 - i * 15, b.y + b.height / 2);
  await send('touchEnd');
  await expect(page.getByRole('dialog', { name: '언제' })).toBeVisible();
  await expect(li).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('dialog', { name: '언제' }).getByRole('button', { name: '내일', exact: true }).click();
  const t = (await page.locator('.toast').boundingBox())!;
  expect(t.x).toBeGreaterThanOrEqual(0);
  expect(t.x + t.width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test('the now/next line drops the clock on a phone (mobile)', async ({ page }) => {
  await today(page, `a.createEvent(store, { title: '아주 긴 제목의 주간 전략 검토 회의', start: '${at('10:00')}', end: '${at('11:00')}', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'none' });`);
  await expect(page.locator('.tl-nownext')).toBeVisible();
  await expect(page.locator('.tl-nn-now')).toBeHidden();
  await expect(page.locator('.tl-nownext')).toContainText('다음 10:00');
});
