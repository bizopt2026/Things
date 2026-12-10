import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

const flushAndReload = async (page: import('@playwright/test').Page) => {
  await seed(page, 'await store.flush();');
  await page.reload();
  await page.locator('main').waitFor();
};

test('a note typed then closed with Escape survives a reload', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '자료' });`);
  await page.getByText('자료').dblclick();
  await page.getByRole('textbox', { name: '메모' }).click();
  await page.keyboard.type('참고 링크');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: '할 일 편집' })).toHaveCount(0);
  await flushAndReload(page);
  await page.getByText('자료').dblclick();
  await expect(page.getByRole('group', { name: '할 일 편집' })).toContainText('참고 링크');
});

test('a note typed then closed by clicking outside survives, even with no title', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '' });`);
  await page.getByRole('option').first().dblclick();
  await page.getByRole('textbox', { name: '메모' }).click();
  await page.keyboard.type('제목 없는 메모');
  await page.locator('main h1').click();
  await expect(page.getByRole('group', { name: '할 일 편집' })).toHaveCount(0);
  await flushAndReload(page);
  const notes = await page.evaluate(() => (window as unknown as { __todo: { store: { replica: { state: { todos: { notes: string }[] } } } } }).__todo.store.replica.state.todos.map((t) => t.notes));
  expect(notes).toEqual(['제목 없는 메모']);
});

test('Delete on a focused time block removes only the block', async ({ page }) => {
  await freshApp(page, '/today');
  await seed(page, `
    const d = new Date(); const day = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    const z = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const off = -d.getTimezoneOffset(); const sign = off >= 0 ? '+' : '-'; const hh = String(Math.floor(Math.abs(off)/60)).padStart(2,'0'); const mm = String(Math.abs(off)%60).padStart(2,'0');
    const id = a.createTodo(store, { title: '블록 할 일', when: { kind: 'date', date: day, evening: false } });
    a.addBlock(store, id, day + 'T15:00:00' + sign + hh + ':' + mm + '[' + z + ']');`);
  const block = page.locator('.timeline .tl-item.block').first();
  await block.click();
  await page.keyboard.press('Delete');
  await expect(page.locator('main')).toContainText('블록 할 일');
  const trashed = await page.evaluate(() => (window as unknown as { __todo: { store: { replica: { state: { todos: { trashedAt?: string }[] } } } } }).__todo.store.replica.state.todos.filter((t) => t.trashedAt).length);
  expect(trashed).toBe(0);
});

test('/todo/:id opens that todo\'s card', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `window.__id = a.createTodo(store, { title: '알림 대상' }); await store.flush();`);
  const id = await page.evaluate(() => (window as unknown as { __id: string }).__id);
  await page.goto(`/todo/${id}`);
  await expect(page.getByRole('group', { name: '할 일 편집' })).toBeVisible();
  await expect(page.getByRole('group', { name: '할 일 편집' }).getByRole('textbox').first()).toHaveValue('알림 대상');
});

test('/add?close=1 saves before the window closes', async ({ page, context }) => {
  await freshApp(page, '/inbox');
  const popup = await context.newPage();
  await popup.goto('/add?title=%EB%B9%A0%EB%A5%B8%20%EC%9E%85%EB%A0%A5&close=1');
  await popup.waitForFunction(() => (window as unknown as { __todo?: unknown }).__todo);
  // At the moment close() is called, read what is on disk (an IndexedDB read started then sees only earlier writes).
  await popup.evaluate(() => {
    const w = window as unknown as { __snap?: Promise<string[]> };
    window.close = () => {
      w.__snap = new Promise((res) => {
        const r = indexedDB.open('keyval-store');
        r.onsuccess = () => {
          // The to-dos are stored in chunks (todo.state.c.todos.0 … .15); read them all in one transaction.
          const st = r.result.transaction('keyval').objectStore('keyval');
          const g = st.getAll(IDBKeyRange.bound('todo.state.c.todos.', 'todo.state.c.todos.\uffff'));
          g.onsuccess = () => res((g.result as { rows: { title: string }[] }[]).flatMap((c) => c.rows).map((t) => t.title));
        };
      });
    };
  });
  await expect(popup.locator('.qe-input')).toBeFocused(); // the dialog is up: a person types only once it is
  await popup.keyboard.press('Enter');
  await popup.waitForFunction(() => (window as unknown as { __snap?: unknown }).__snap);
  expect(await popup.evaluate(() => (window as unknown as { __snap: Promise<string[]> }).__snap)).toEqual(['빠른 입력']);
});


test('in the Windows app, /add?close=1 signals the shell to hide the window once saved, never window.close()', async ({ page, context }) => {
  await freshApp(page, '/inbox');
  const popup = await context.newPage();
  await popup.addInitScript(() => {
    const w = window as unknown as { __calls: string[]; __TAURI_INTERNALS__: unknown };
    w.__calls = [];
    // close_quick is refused here, as it may be on the PC: the title must still get the window hidden.
    w.__TAURI_INTERNALS__ = { invoke: async (cmd: string) => { w.__calls.push(cmd); if (cmd === 'close_quick') throw new Error('not allowed'); return null; } };
  });
  await popup.goto('/add?title=%EC%B0%BD%20%EB%8B%AB%EA%B8%B0&close=1');
  await popup.waitForFunction(() => (window as unknown as { __todo?: unknown }).__todo);
  await popup.evaluate(() => { window.close = () => { (window as unknown as { __closed: boolean }).__closed = true; }; });
  await expect(popup.locator('.qe-input')).toBeFocused(); // the dialog is up: a person types only once it is
  await popup.keyboard.press('Enter');
  await popup.waitForFunction(() => (window as unknown as { __calls: string[] }).__calls.includes('close_quick'));
  await expect(popup).toHaveTitle('todo:quick-saved'); // the shell hides the window on this title even if the call is refused
  expect(await popup.evaluate(() => (window as unknown as { __closed?: boolean }).__closed)).toBeUndefined();
});


test('rows are draggable with a mouse', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '끌기' });`);
  await expect(page.locator('main [draggable="true"]')).toHaveCount(1);
});

test('Ctrl+Z right after dragging a time block moves it back', async ({ page }) => {
  await freshApp(page, '/today');
  await seed(page, `
    const d = new Date(); const day = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    const id = a.createTodo(store, { title: '되돌릴 블록', when: { kind: 'date', date: day, evening: false } });
    a.addBlock(store, id, day + 'T15:00:00+09:00[Asia/Seoul]');`);
  const startOf = () => page.evaluate(() => (window as any).__todo.store.replica.state.blocks[0].start.slice(11, 16));
  const box = (await page.locator('.timeline .tl-item.block').boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + 30, box.y + 8 + 40, { steps: 5 });
  await page.mouse.up();
  await expect.poll(startOf).toBe('16:00');
  await page.locator('.timeline .tl-item.block').focus(); // e.g. reached with Tab
  await page.keyboard.press('Control+z');
  await expect.poll(startOf).toBe('15:00');
});
