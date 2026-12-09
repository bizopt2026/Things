import { test, expect, type Page } from '@playwright/test';
import { freshApp } from './helpers';

/** A real finger tap: touch events, so the browser also sends its follow-up mouse events. */
async function fingerTap(page: Page, name: string) {
  const box = (await page.getByRole('button', { name }).boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(400);
}

test('tapping + on Home opens quick entry and it stays open', async ({ page }) => {
  await freshApp(page, '/');
  await fingerTap(page, '새 할 일 추가');
  await expect(page.getByRole('dialog', { name: '빠른 입력' })).toBeVisible();
});

test('tapping + in a list opens quick entry too, filing into that list', async ({ page }) => {
  await freshApp(page, '/inbox');
  await fingerTap(page, '새 할 일 추가');
  const dlg = page.getByRole('dialog', { name: '빠른 입력' });
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('.chip').first()).toHaveText('수신함');
});

test('card pickers open as a full-width sheet on the phone, with + hidden', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.evaluate(`(async () => { const { store, actions: a } = window.__todo; a.createTodo(store, { title: '폰 카드' }); })()`);
  await page.getByText('폰 카드').tap();
  await expect(page.getByRole('button', { name: '새 할 일 추가' })).toBeHidden();
  await page.getByRole('button', { name: '언제' }).tap();
  const vw = page.viewportSize()!;
  // Measured once the slide-up has settled.
  await expect.poll(async () => { const b = (await page.getByRole('dialog', { name: '언제' }).boundingBox())!; return b.x >= 0 && b.x + b.width <= vw.width + 0.5 && b.y + b.height <= vw.height + 0.5; }).toBe(true);
  const small = await page.evaluate(() => [...document.querySelectorAll('.popover button')].filter((b) => b.getBoundingClientRect().height < 43.5).map((b) => b.outerHTML.slice(0, 80) + ' ' + b.getBoundingClientRect().height));
  expect(small).toEqual([]);
});

test('week on the phone shows three whole days at a time, starting at today', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-17T10:00:00+09:00')); // a Thursday
  await freshApp(page, '/week');
  // Measured against the scrolling strip, which clips what lies past it.
  const vw = await page.locator('.week-scroll').evaluate((e) => e.getBoundingClientRect().right);
  const heads = page.locator('.week-head');
  const seen = await heads.evaluateAll((els, w) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.left >= 30 && r.right <= w + 1; }).length, vw);
  expect(seen).toBe(3);
  // The three days fill the width: no fourth column peeking in.
  const partly = await heads.evaluateAll((els, w) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.left < w - 1 && r.right > w + 1; }).length, vw);
  expect(partly).toBe(0);
  const today = page.locator('.week-head.today');
  const r = (await today.boundingBox())!;
  expect(r.x).toBeGreaterThan(30);
  expect(r.x + r.width).toBeLessThanOrEqual(vw + 1);
});

test('in selection mode only picked rows show a check, and completion boxes step aside', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.evaluate(`(async () => { const { store, actions: a } = window.__todo; a.createTodo(store, { title: '하나' }); a.createTodo(store, { title: '둘' }); })()`);
  const cdp = await page.context().newCDPSession(page);
  const b = (await page.locator('li[data-todo-id]').filter({ hasText: '하나' }).boundingBox())!;
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await send('touchStart', b.x + 40, b.y + b.height / 2);
  for (let i = 1; i <= 8; i++) await send('touchMove', b.x + 40 + 15 * i, b.y + b.height / 2);
  await send('touchEnd');
  await expect(page.getByRole('toolbar', { name: '선택 동작' })).toBeVisible();
  const visibleChecks = await page.locator('li[data-todo-id] .sel-dot .icon').evaluateAll((els) => els.filter((e) => getComputedStyle(e).visibility !== 'hidden').length);
  expect(visibleChecks).toBe(1);
  await expect(page.locator('li[data-todo-id] [role="checkbox"]')).toHaveCount(0);
});

/** The element a finger at (dx, dy) from the centre of `el` lands on is `el` (or inside it). */
async function hitArea(page: Page, sel: string) {
  return page.evaluate((sel) => {
    const out: string[] = [];
    for (const el of [...document.querySelectorAll<HTMLElement>(sel)].slice(0, 3)) {
      const r = el.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      for (const [dx, dy] of [[0, -21], [0, 21], [-21, 0], [21, 0]] as const) {
        const hit = document.elementFromPoint(cx + dx, cy + dy);
        if (!hit || !(hit === el || el.contains(hit))) out.push(`${sel} @${dx},${dy} → ${hit?.className || hit?.tagName}`);
      }
    }
    return out;
  }, sel);
}

test('small controls take a 44px finger target', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.evaluate(`(async () => { const { store, actions: a } = window.__todo;
    const t = a.createTag(store, '집'); const id = a.createTodo(store, { title: '폰 카드', tagIds: [t], deadline: { kind: 'date', date: '2026-12-31' } });
    a.updateTodo(store, id, { checklist: [{ id: 'c1', title: '하나', done: false, order: 'a' }] }); })()`);
  await page.getByText('폰 카드').tap();
  const misses = [
    ...await hitArea(page, '.card .tools button'),
    ...await hitArea(page, '.card .chips .chip'),
    ...await hitArea(page, '.checklist .check'),
    ...await hitArea(page, '.back'),
  ];
  await page.getByRole('button', { name: '언제' }).tap();
  misses.push(...await hitArea(page, '.cal-nav button'));
  expect(misses).toEqual([]);
});

test('card footer uses one chip style for tags too', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.evaluate(`(async () => { const { store, actions: a } = window.__todo; const t = a.createTag(store, '집'); a.createTodo(store, { title: '태그 카드', tagIds: [t] }); })()`);
  await page.getByText('태그 카드').tap();
  await expect(page.locator('.card .chips .chip', { hasText: '집' })).toBeVisible();
  await expect(page.locator('.card .tag-pill')).toHaveCount(0);
});

test('settings has no ＋ button; leaving settings brings it back', async ({ page }) => {
  await freshApp(page, '/settings');
  await expect(page.getByRole('heading', { name: '설정' })).toBeVisible();
  await expect(page.getByRole('button', { name: '새 할 일 추가' })).toHaveCount(0);
  await page.goto('/inbox');
  await expect(page.getByRole('button', { name: '새 할 일 추가' })).toBeVisible();
});
