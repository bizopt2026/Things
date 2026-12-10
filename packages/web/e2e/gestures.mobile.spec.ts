import { test, expect, type Page } from '@playwright/test';
import { freshApp, seed } from './helpers';

async function touch(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  return {
    async swipe(x0: number, y0: number, dx: number, dy = 0) {
      await send('touchStart', x0, y0);
      for (let i = 1; i <= 8; i++) await send('touchMove', x0 + (dx * i) / 8, y0 + (dy * i) / 8);
      await send('touchEnd');
    },
    async longDrag(x0: number, y0: number, x1: number, y1: number) {
      await send('touchStart', x0, y0);
      await page.waitForTimeout(450);
      for (let i = 1; i <= 10; i++) await send('touchMove', x0 + ((x1 - x0) * i) / 10, y0 + ((y1 - y0) * i) / 10);
      await send('touchEnd');
    },
  };
}
const rowBox = async (page: Page, text: string) => (await page.locator('li[data-todo-id]').filter({ hasText: text }).boundingBox())!;
const titles = (page: Page) => page.locator('li[data-todo-id] .row-title').allTextContents();

test('swipe left opens when sheet and choosing 내일 moves the todo', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '미룰 일' });`);
  const t = await touch(page); const b = await rowBox(page, '미룰 일');
  await t.swipe(b.x + b.width - 40, b.y + b.height / 2, -120);
  const sheet = page.getByRole('dialog', { name: '언제' });
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: '내일', exact: true }).click();
  await expect(page.getByText('미룰 일')).toBeHidden();
  const w = await page.evaluate(() => (window as any).__todo.store.replica.state.todos[0].when);
  expect(w.kind).toBe('date');
});

test('swipe right enters multi-select and completes two todos', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '하나' }); a.createTodo(store, { title: '둘' }); a.createTodo(store, { title: '셋' });`);
  const t = await touch(page); const b = await rowBox(page, '하나');
  await t.swipe(b.x + 40, b.y + b.height / 2, 120);
  const bar = page.getByRole('toolbar', { name: '선택 동작' });
  await expect(bar).toBeVisible();
  await page.getByText('둘').click();
  await expect(bar).toContainText('2개 선택');
  await bar.getByRole('button', { name: '완료' }).click();
  await expect(page.locator('li[data-todo-id]')).toHaveCount(1, { timeout: 4000 });
  await expect(page.locator('li[data-todo-id]')).toContainText('셋');
  await expect(bar).toBeHidden();
});

test('swipe starting at the left edge does nothing', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '가장자리' });`);
  const t = await touch(page); const b = await rowBox(page, '가장자리');
  await t.swipe(8, b.y + b.height / 2, 150);
  await page.waitForTimeout(200);
  await expect(page.getByRole('toolbar', { name: '선택 동작' })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: '언제' })).toHaveCount(0);
});

test('vertical drag scrolls instead of swiping', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `for (let i = 0; i < 30; i++) a.createTodo(store, { title: '항목 ' + i });`);
  const t = await touch(page); const b = await rowBox(page, '항목 5');
  await t.swipe(b.x + 100, b.y + 10, -70, -200);
  await page.waitForTimeout(200);
  await expect(page.getByRole('dialog', { name: '언제' })).toHaveCount(0);
  await expect(page.getByRole('toolbar', { name: '선택 동작' })).toHaveCount(0);
});

test('long-press drag reorders rows and the order persists after reload', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '첫째' }); a.createTodo(store, { title: '둘째' }); a.createTodo(store, { title: '셋째' });`);
  const t = await touch(page); const a = await rowBox(page, '첫째'); const c = await rowBox(page, '셋째');
  await t.longDrag(c.x + 100, c.y + c.height / 2, a.x + 100, a.y + 4);
  await expect.poll(() => titles(page)).toEqual(['셋째', '첫째', '둘째']);
  await page.evaluate(() => (window as any).__todo.store.flush());
  await page.reload();
  await expect.poll(() => titles(page)).toEqual(['셋째', '첫째', '둘째']);
});

test('tapping a row opens its card (mobile)', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '탭할 일' });`);
  await page.getByText('탭할 일').tap();
  await expect(page.getByRole('group', { name: '할 일 편집' })).toBeVisible();
});

/** Long-press a row, drag it onto a drop tray slot and let go. `check` runs while the finger is over the slot. */
async function trayDrop(page: Page, text: string, slot: (tray: ReturnType<Page['getByRole']>) => ReturnType<Page['locator']>, check?: () => Promise<void>) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const b = await rowBox(page, text); const x0 = b.x + 80, y0 = b.y + b.height / 2;
  await send('touchStart', x0, y0);
  await page.waitForTimeout(450);
  await send('touchMove', x0, y0 + 20);
  const tray = page.getByRole('group', { name: '여기에 놓아 옮기기' });
  await expect(tray).toBeVisible();
  const s = (await slot(tray).boundingBox())!; const x1 = s.x + s.width / 2, y1 = s.y + s.height / 2;
  for (let i = 1; i <= 8; i++) await send('touchMove', x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * i) / 8);
  await check?.();
  await send('touchEnd');
  await expect(tray).toBeHidden();
}

test('long-press drag shows the drop tray; letting go on a project moves the todo there', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createProject(store, { title: '이사' }); a.createTodo(store, { title: '짐 싸기' }); a.createTodo(store, { title: '남기' });`);
  await trayDrop(page, '짐 싸기', (tray) => tray.locator('[data-tray^="project:"]').filter({ hasText: '이사' }),
    () => expect(page.locator('.drop-slot[data-over]')).toHaveText('이사'));
  await expect(page.getByText('이사로 옮겼습니다')).toBeVisible();
  await expect.poll(() => titles(page)).toEqual(['남기']);
});

test('dropping on 오늘 in the tray schedules it for today; 더보기 opens the move finder', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '오늘 할 일' }); a.createTodo(store, { title: '옮길 일' });`);
  await trayDrop(page, '오늘 할 일', (tray) => tray.locator('[data-tray="today"]'));
  await expect(page.getByText('오늘로 옮겼습니다')).toBeVisible();
  const w = await page.evaluate(() => (window as any).__todo.store.replica.state.todos.find((x: any) => x.title === '오늘 할 일').when);
  expect(w.kind).toBe('date');
  await trayDrop(page, '옮길 일', (tray) => tray.locator('[data-tray="more"]'));
  await expect(page.getByPlaceholder('어디로 옮길까요?')).toBeVisible();
});

test('holding a dragged row just above the drop tray scrolls the list down to its last row', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, Array.from({ length: 30 }, (_, i) => `a.createTodo(store, { title: '항목 ${String(i + 1).padStart(2, '0')}' });`).join(' '));
  const main = page.locator('main.main');
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const b = await rowBox(page, '항목 01'); const x = b.x + 80;
  await send('touchStart', x, b.y + b.height / 2);
  await page.waitForTimeout(450);
  await send('touchMove', x, b.y + b.height / 2 + 20);
  const tray = (await page.getByRole('group', { name: '여기에 놓아 옮기기' }).boundingBox())!;
  for (let i = 1; i <= 6; i++) await send('touchMove', x, b.y + ((tray.y - 12 - b.y) * i) / 6);
  // Held still: the list keeps scrolling until it reaches the end, and the last row clears the tray.
  await expect.poll(() => main.evaluate((m) => m.scrollTop + m.clientHeight >= m.scrollHeight - 1), { timeout: 8000 }).toBe(true);
  const last = (await rowBox(page, '항목 30'));
  expect(last.y + last.height).toBeLessThan(tray.y);
  await send('touchEnd');
  // Let go between rows (not on the tray): only the order changes, the to-do stays in 수신함.
  await expect(page.getByRole('group', { name: '여기에 놓아 옮기기' })).toBeHidden();
  await expect.poll(() => titles(page).then((t) => t.length)).toBe(30);
  await expect.poll(() => titles(page).then((t) => t.at(-1))).toBe('항목 01');
});
