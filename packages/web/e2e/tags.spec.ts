import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

const bar = (page: import('@playwright/test').Page) => page.getByRole('group', { name: '태그 필터' });
const todayJs = `new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })`;

test('filter bar shows only tags used in the list and filters rows', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `const w = a.createTag(store, '업무'); const h = a.createTag(store, '집'); a.createTag(store, '안씀');
    a.createTodo(store, { title: '보고서', tagIds: [w] }); a.createTodo(store, { title: '청소', tagIds: [h] }); a.createTodo(store, { title: '태그없음' });`);
  const b = bar(page);
  await expect(b.getByRole('button')).toHaveText(['전체', '업무', '집']);
  await b.getByRole('button', { name: '업무' }).click();
  await expect(page.getByText('보고서', { exact: true })).toBeVisible();
  await expect(page.getByText('청소', { exact: true })).toHaveCount(0);
  await expect(page.getByText('태그없음', { exact: true })).toHaveCount(0);
  await b.getByRole('button', { name: '전체' }).click();
  await expect(page.getByText('청소', { exact: true })).toBeVisible();
});

test('choosing a parent tag keeps child-tagged rows', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `const p = a.createTag(store, '업무'); const c = a.createTag(store, '회의', p); const h = a.createTag(store, '집');
    a.createTodo(store, { title: '회의록', tagIds: [c] }); a.createTodo(store, { title: '청소', tagIds: [h] });`);
  await expect(bar(page).getByRole('button')).toHaveText(['전체', '업무', '집', '회의']);
  await bar(page).getByRole('button', { name: '업무' }).click();
  await expect(page.getByText('회의록', { exact: true })).toBeVisible();
  await expect(page.getByText('청소', { exact: true })).toHaveCount(0);
});

test('a project tag filters every to-do in that project', async ({ page }) => {
  await freshApp(page, '/anytime');
  await seed(page, `const t = a.createTag(store, '업무'); const p = a.createProject(store, { title: '이사', tagIds: [t] });
    a.createTodo(store, { title: '상자 사기', location: { kind: 'project', projectId: p }, when: { kind: 'anytime' } });
    a.createTodo(store, { title: '산책', when: { kind: 'anytime' }, tagIds: [a.createTag(store, '집')] });`);
  await bar(page).getByRole('button', { name: '업무' }).click();
  await expect(page.getByText('상자 사기', { exact: true })).toBeVisible();
  await expect(page.getByText('산책', { exact: true })).toHaveCount(0);
});

test('tag page lists to-dos of child tags', async ({ page }) => {
  await freshApp(page, '/inbox');
  const id = await page.evaluate(`(async () => { const { store, actions: a } = window.__todo; const p = a.createTag(store, '업무'); const c = a.createTag(store, '회의', p);
    a.createTodo(store, { title: '회의록', tagIds: [c] }); a.createTodo(store, { title: '청소' }); await store.flush(); return p; })()`);
  await page.goto(`/tag/${id}`);
  await expect(page.getByText('회의록', { exact: true })).toBeVisible();
  await expect(page.getByText('청소', { exact: true })).toHaveCount(0);
});

test('list without tags shows no bar', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTag(store, '업무'); a.createTodo(store, { title: '그냥' });`);
  await expect(page.getByText('그냥', { exact: true })).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});

test('Today: filter applies to to-dos', async ({ page }) => {
  await freshApp(page, '/today');
  await seed(page, `const t = a.createTag(store, '업무');
    a.createTodo(store, { title: '가', tagIds: [t], when: { kind: 'date', date: ${todayJs}, evening: false } });
    a.createTodo(store, { title: '나', when: { kind: 'date', date: ${todayJs}, evening: false } });`);
  await bar(page).getByRole('button', { name: '업무' }).click();
  await expect(page.getByText('가', { exact: true })).toBeVisible();
  await expect(page.getByText('나', { exact: true })).toHaveCount(0);
});

const tagMenu = async (page: import('@playwright/test').Page, name: string) => {
  await page.getByRole('button', { name: '태그 메뉴' }).click();
  await page.getByRole('menuitem', { name }).click();
};
const tagState = (page: import('@playwright/test').Page, title: string) =>
  page.evaluate(`window.__todo.store.replica.state.tags.find((t) => t.title === ${JSON.stringify(title)})`) as Promise<{ id: string; parentId?: string | null; shortcut?: string | null }>;

test('tag menu sets a parent and the picker hides descendants', async ({ page }) => {
  await freshApp(page, '/inbox');
  const ids = await page.evaluate(`(async () => { const { store, actions: a } = window.__todo; const p = a.createTag(store, '업무'); const c = a.createTag(store, '회의', p); const o = a.createTag(store, '집'); await store.flush(); return { p, c, o }; })()`) as { p: string; c: string; o: string };
  await page.goto(`/tag/${ids.p}`);
  await tagMenu(page, '상위 태그 정하기');
  const sheet = page.getByRole('dialog', { name: '상위 태그 정하기' });
  await expect(sheet.getByRole('button')).toHaveText(['상위 없음', '집']);
  await sheet.getByRole('button', { name: '집' }).click();
  expect((await tagState(page, '업무')).parentId).toBe(ids.o);
  await page.goto(`/tag/${ids.c}`);
  await tagMenu(page, '상위 태그 정하기');
  await expect(page.getByRole('dialog', { name: '상위 태그 정하기' }).getByRole('button')).toHaveText(['상위 없음', '업무', '집']);
});

test('tag menu sets a one-letter shortcut and a second tag cannot take it', async ({ page }) => {
  await freshApp(page, '/inbox');
  const ids = await page.evaluate(`(async () => { const { store, actions: a } = window.__todo; const w = a.createTag(store, '업무'); const h = a.createTag(store, '집'); await store.flush(); return { w, h }; })()`) as { w: string; h: string };
  await page.goto(`/tag/${ids.w}`);
  await tagMenu(page, '단축키 정하기');
  await page.keyboard.press('Shift+KeyW'); // capturing: must not toggle or open anything else
  await expect.poll(async () => (await tagState(page, '업무')).shortcut).toBe('w');
  await page.evaluate(`window.__todo.store.flush()`);
  await page.goto(`/tag/${ids.h}`);
  await tagMenu(page, '단축키 정하기');
  await page.keyboard.press('KeyW');
  await expect(page.getByRole('alert').filter({ hasText: '‘업무’ 태그가 쓰고 있습니다' })).toBeVisible();
  expect((await tagState(page, '집')).shortcut ?? null).toBeNull();
  await page.getByRole('button', { name: '지우기' }).click();
  await page.goto(`/tag/${ids.w}`);
  await tagMenu(page, '단축키 정하기');
  await page.getByRole('button', { name: '지우기' }).click();
  await expect.poll(async () => (await tagState(page, '업무')).shortcut ?? null).toBeNull();
});

test('shortcut sheet still captures a key after clicking its title', async ({ page }) => {
  await freshApp(page, '/inbox');
  const id = await page.evaluate(`(async () => { const { store, actions: a } = window.__todo; const w = a.createTag(store, '업무'); await store.flush(); return w; })()`) as string;
  await page.goto(`/tag/${id}`);
  await tagMenu(page, '단축키 정하기');
  await page.getByRole('heading', { name: '단축키 정하기' }).click();
  await page.keyboard.press('KeyK');
  await expect.poll(async () => (await tagState(page, '업무')).shortcut).toBe('k');
});

test('Shift+letter toggles the tag on selected rows, also with the Korean layout', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `const w = a.createTag(store, '업무'); a.updateTag(store, w, { shortcut: 'w' });
    a.createTodo(store, { title: '하나' }); a.createTodo(store, { title: '둘' });`);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.row.selected')).toHaveCount(2);
  // Korean layout: key is 'ㅈ' but the physical code is KeyW
  await page.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ㅈ', code: 'KeyW', shiftKey: true, bubbles: true }))`);
  await expect(page.getByText('‘업무’ 태그를 붙였습니다')).toBeVisible();
  const count = () => page.evaluate(`window.__todo.store.replica.state.todos.filter((t) => t.tagIds.length === 1).length`);
  expect(await count()).toBe(2);
  await page.keyboard.press('Shift+KeyW');
  await expect(page.getByText('‘업무’ 태그를 뗐습니다')).toBeVisible();
  expect(await count()).toBe(0);
  await page.keyboard.press('Control+z');
  await expect.poll(count).toBe(2);
});

test('Shift+letter with no matching tag does nothing', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTag(store, '업무'); a.createTodo(store, { title: '하나' });`);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+KeyQ');
  await expect(page.locator('.row.selected')).toHaveCount(1);
  expect(await page.evaluate(`window.__todo.store.replica.state.todos[0].tagIds.length`)).toBe(0);
  await expect(page.getByText('태그를 붙였습니다').or(page.getByText('태그를 뗐습니다'))).toHaveCount(0);
});

test('Space under a tag filter makes a to-do with that tag, so it stays in view', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `const w = a.createTag(store, '업무'); a.createTodo(store, { title: '보고서', tagIds: [w] }); a.createTodo(store, { title: '청소' });`);
  await bar(page).getByRole('button', { name: '업무' }).click();
  await page.keyboard.press(' ');
  await page.keyboard.type('회의 준비');
  await page.keyboard.press('Enter');
  await expect(page.locator('main li[data-todo-id]').filter({ hasText: '회의 준비' })).toBeVisible();
  const tags = await page.evaluate(`(() => { const st = window.__todo.store.replica.state; const t = st.todos.find((x) => x.title === '회의 준비'); return t.tagIds.map((id) => st.tags.find((g) => g.id === id).title); })()`);
  expect(tags).toEqual(['업무']);
});

test('choosing a filter clears the selection, and hidden rows ignore keys', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `const w = a.createTag(store, '업무'); a.createTodo(store, { title: '보고서', tagIds: [w] }); a.createTodo(store, { title: '청소' });`);
  await page.getByText('청소', { exact: true }).click();
  await expect(page.locator('.row.selected')).toHaveCount(1);
  await bar(page).getByRole('button', { name: '업무' }).click();
  await expect(page.locator('.row.selected')).toHaveCount(0);
  await page.keyboard.press('Delete');
  await page.keyboard.press('KeyT');
  const open = () => page.evaluate(`window.__todo.store.replica.state.todos.filter((t) => !t.trashedAt && t.when.kind === 'none').map((t) => t.title).sort()`);
  expect(await open()).toEqual(['보고서', '청소']);
});

test('a row that leaves the filter while selected is not acted on', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `const w = a.createTag(store, '업무'); a.updateTag(store, w, { shortcut: 'w' });
    a.createTodo(store, { title: '보고서', tagIds: [w] }); a.createTodo(store, { title: '회의록', tagIds: [w] });`);
  await bar(page).getByRole('button', { name: '업무' }).click();
  await page.getByText('보고서', { exact: true }).click();
  await page.keyboard.press('Shift+KeyW'); // takes the tag off: the row leaves the filtered list
  await expect(page.getByText('보고서', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Delete');
  expect(await page.evaluate(`window.__todo.store.replica.state.todos.filter((t) => !t.trashedAt).length`)).toBe(2);
});

test('a shortcut set while a row is selected works right away', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTag(store, '업무'); a.createTodo(store, { title: '하나' });`);
  await page.getByText('하나', { exact: true }).click();
  await seed(page, `a.updateTag(store, store.replica.state.tags[0].id, { shortcut: 'w' });`);
  await page.keyboard.press('Shift+KeyW');
  await expect(page.getByText('‘업무’ 태그를 붙였습니다')).toBeVisible();
});
