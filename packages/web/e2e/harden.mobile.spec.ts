import { test, expect, type Page } from '@playwright/test';
import { freshApp, seed } from './helpers';

async function touch(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const path = async (x0: number, y0: number, x1: number, y1: number) => { for (let i = 1; i <= 10; i++) await send('touchMove', x0 + ((x1 - x0) * i) / 10, y0 + ((y1 - y0) * i) / 10); };
  return {
    async swipe(x0: number, y0: number, dy: number) { await send('touchStart', x0, y0); await path(x0, y0, x0, y0 + dy); await send('touchEnd'); },
    async longDrag(x0: number, y0: number, dy: number) { await send('touchStart', x0, y0); await page.waitForTimeout(450); await path(x0, y0, x0, y0 + dy); await send('touchEnd'); },
  };
}
const blockStart = (page: Page) => page.evaluate(() => (window as unknown as { __todo: { store: { replica: { state: { blocks: { start: string }[] } } } } }).__todo.store.replica.state.blocks[0]!.start);
async function withBlock(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-08T09:30:00+09:00'));
  await freshApp(page, '/today');
  await seed(page, `const id = a.createTodo(store, { title: '집중 작업', when: { kind: 'date', date: '2026-12-08', evening: false } });
    for (let i = 0; i < 25; i++) a.createTodo(store, { title: '항목 ' + i, when: { kind: 'date', date: '2026-12-08', evening: false } });
    a.addBlock(store, id, '2026-12-08T14:00:00+09:00[Asia/Seoul]');`);
  return (await page.locator('.tl-item.block').boundingBox())!;
}

test('a swipe that starts on a time block scrolls the page and leaves the block where it was (mobile)', async ({ page }) => {
  const b = await withBlock(page);
  const t = await touch(page);
  await t.swipe(b.x + b.width / 2, b.y + b.height / 2, -120);
  await page.waitForTimeout(200);
  expect(await blockStart(page)).toBe('2026-12-08T14:00:00+09:00[Asia/Seoul]');
});

test('long-press then drag moves a time block and offers 실행 취소 (mobile)', async ({ page }) => {
  const b = await withBlock(page);
  const t = await touch(page);
  await t.longDrag(b.x + b.width / 2, b.y + b.height / 2, 40);
  await expect(page.locator('.toast')).toContainText('시간 블록을 옮겼습니다: 15:00–16:00');
  expect(await blockStart(page)).toBe('2026-12-08T15:00:00+09:00[Asia/Seoul]');
  await page.locator('.toast').getByRole('button', { name: '실행 취소' }).click();
  await expect.poll(() => blockStart(page)).toBe('2026-12-08T14:00:00+09:00[Asia/Seoul]');
});
