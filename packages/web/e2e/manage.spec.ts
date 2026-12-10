import { test, expect, type Page } from '@playwright/test';
import { freshApp, seed } from './helpers';

// No browser prompt/confirm anywhere: fail the test if one opens.
const noNativeDialogs = (page: Page) => { const seen: string[] = []; page.on('dialog', (d) => { seen.push(d.message()); void d.dismiss(); }); return seen; };
let native: string[] = [];
test.afterEach(() => { expect(native, 'a browser prompt/confirm opened').toEqual([]); native = []; });
const side = (page: Page) => page.locator('.sidebar');
// Save what the page made before loading another page.
async function goto(page: Page, path: string) {
  await page.evaluate(() => (window as any).__todo.store.flush());
  await page.goto(path);
}

test('영역 creates an area and names it in place', async ({ page }) => {
  native = noNativeDialogs(page);
  await freshApp(page, '/inbox');
  await side(page).getByRole('button', { name: '영역' }).click();
  const name = page.getByRole('textbox', { name: '영역 이름' });
  await expect(name).toBeFocused();
  await name.fill('집');
  await name.press('Enter');
  await expect(side(page).getByRole('link', { name: '집' })).toBeVisible();
});

test('an untitled, empty area is discarded on leaving', async ({ page }) => {
  await freshApp(page, '/inbox');
  await side(page).getByRole('button', { name: '영역' }).click();
  await expect(page.getByRole('textbox', { name: '영역 이름' })).toBeFocused();
  await side(page).getByRole('link', { name: '수신함' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__todo.store.replica.state.areas.length)).toBe(0);
});

test('머리글 추가 adds a heading named in place; it can be renamed and deleted', async ({ page }) => {
  native = noNativeDialogs(page);
  await freshApp(page, '/inbox');
  const id = await page.evaluate(() => { const w = window as any; return w.__todo.actions.createProject(w.__todo.store, { title: '이사' }); });
  await goto(page, `/project/${id}`);
  await page.getByRole('button', { name: '머리글 추가' }).click();
  const h = page.getByRole('textbox', { name: '머리글 이름' });
  await expect(h).toBeFocused();
  await h.fill('짐 싸기');
  await h.press('Enter');
  await expect(page.getByRole('textbox', { name: '머리글 이름' })).toHaveValue('짐 싸기');
  await page.getByRole('textbox', { name: '머리글 이름' }).fill('포장');
  await page.getByRole('textbox', { name: '머리글 이름' }).press('Enter');
  await expect.poll(() => page.evaluate(() => (window as any).__todo.store.replica.state.headings[0].title)).toBe('포장');
  await headingMenu(page, '삭제');
  await expect(page.getByRole('textbox', { name: '머리글 이름' })).toHaveCount(0);
  await page.locator('.toast-region').getByRole('button', { name: '실행 취소' }).click();
  await expect(page.getByRole('textbox', { name: '머리글 이름' })).toHaveValue('포장');
});

test('a project can be deleted from its page, with undo; its to-dos go and come back with it', async ({ page }) => {
  native = noNativeDialogs(page);
  await freshApp(page, '/inbox');
  await seed(page, `const p = a.createProject(store, { title: '이사' }); a.createTodo(store, { title: '짐 싸기', location: { kind: 'project', projectId: p } });`);
  await side(page).getByRole('link', { name: '이사' }).click();
  await page.getByRole('button', { name: '프로젝트 메뉴' }).click();
  await page.getByRole('menuitem', { name: '프로젝트 삭제' }).click();
  await expect(side(page).getByRole('link', { name: '이사' })).toHaveCount(0);
  await side(page).getByRole('link', { name: '휴지통' }).click();
  await expect(page.getByText('짐 싸기')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(side(page).getByRole('link', { name: '이사' })).toBeVisible();
  await expect(page.getByText('짐 싸기')).toHaveCount(0);
});

test('an area can be renamed and deleted; its projects and to-dos stay', async ({ page }) => {
  native = noNativeDialogs(page);
  await freshApp(page, '/inbox');
  await seed(page, `const ar = a.createArea(store, '회사'); a.createProject(store, { title: '보고서', areaId: ar }); a.createTodo(store, { title: '메일 정리', location: { kind: 'area', areaId: ar } });`);
  await side(page).getByRole('link', { name: '회사' }).click();
  const name = page.getByRole('textbox', { name: '영역 이름' });
  await name.fill('일');
  await name.press('Enter');
  await expect(side(page).getByRole('link', { name: '일', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '영역 메뉴' }).click();
  await page.getByRole('menuitem', { name: '영역 삭제' }).click();
  await expect(side(page).getByRole('link', { name: '일', exact: true })).toHaveCount(0);
  await expect(side(page).getByRole('link', { name: '보고서' })).toBeVisible();
  await side(page).getByRole('link', { name: '수신함' }).click();
  await expect(page.getByText('메일 정리')).toBeVisible();
});

test('a tag can be renamed and deleted from its page', async ({ page }) => {
  native = noNativeDialogs(page);
  await freshApp(page, '/inbox');
  const id = await page.evaluate(() => { const w = window as any; const t = w.__todo.actions.createTag(w.__todo.store, '급함'); w.__todo.actions.createTodo(w.__todo.store, { title: '세금', tagIds: [t] }); return t; });
  await goto(page, `/tag/${id}`);
  const name = page.getByRole('textbox', { name: '태그 이름' });
  await name.fill('긴급');
  await name.press('Enter');
  await expect.poll(() => page.evaluate(() => (window as any).__todo.store.replica.state.tags[0].title)).toBe('긴급');
  await page.getByRole('button', { name: '태그 메뉴' }).click();
  await page.getByRole('menuitem', { name: '태그 삭제' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__todo.store.replica.state.todos[0].tagIds.length)).toBe(0);
});

test('emptying the trash asks inside the app', async ({ page }) => {
  native = noNativeDialogs(page);
  await freshApp(page, '/inbox');
  await seed(page, `const t = a.createTodo(store, { title: '버릴 것' }); a.trashTodo(store, [t]);`);
  await goto(page, '/trash');
  await page.getByRole('button', { name: '휴지통 비우기' }).click();
  const ask = page.getByRole('dialog', { name: '휴지통 비우기' });
  await expect(ask).toContainText('되돌릴 수 없습니다');
  await ask.getByRole('button', { name: '취소' }).click();
  await expect(page.getByText('버릴 것')).toBeVisible();
  await page.getByRole('button', { name: '휴지통 비우기' }).click();
  await page.getByRole('dialog', { name: '휴지통 비우기' }).getByRole('button', { name: '영구히 지우기' }).click();
  await expect(page.getByText('버릴 것')).toHaveCount(0);
});

test('a project deadline is set from the project menu, shown under the title and in its area, and can be cleared', async ({ page }) => {
  native = noNativeDialogs(page);
  await freshApp(page, '/inbox');
  const ids = await page.evaluate(() => {
    const { store, actions: A } = (window as any).__todo;
    const areaId = A.createArea(store, '회사');
    return { areaId, pid: A.createProject(store, { title: '분기 보고서', areaId }) };
  });
  await goto(page, `/project/${ids.pid}`);
  await expect(page.locator('.project-deadline')).toHaveCount(0);
  await page.getByRole('button', { name: '프로젝트 메뉴' }).click();
  await page.getByRole('menuitem', { name: '마감 정하기' }).click();
  await page.getByRole('dialog', { name: '마감' }).locator('.popover-input').fill('내일');
  await page.keyboard.press('Enter');
  const chip = page.getByRole('button', { name: /^마감 내일/ });
  await expect(chip).toBeVisible();
  await goto(page, `/area/${ids.areaId}`);
  await expect(page.locator('.project-links .side-item', { hasText: '분기 보고서' }).getByLabel(/마감 내일/)).toBeVisible();
  await goto(page, `/project/${ids.pid}`);
  await page.getByRole('button', { name: /^마감 내일/ }).click();
  await page.getByRole('dialog', { name: '마감' }).getByRole('button', { name: '마감 지우기' }).click();
  await expect(page.locator('.project-deadline')).toHaveCount(0);
  await expect.poll(() => page.evaluate((id) => (window as any).__todo.store.replica.state.projects.find((p: any) => p.id === id).deadline ?? null, ids.pid)).toBe(null);
});

test('a project due in the coming days shows on that day in 예정 and opens the project', async ({ page }) => {
  await freshApp(page, '/inbox');
  const pid = await page.evaluate(() => {
    const { store, actions: A } = (window as any).__todo;
    const d = new Date(Date.now() + 3 * 864e5); const date = d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
    return A.createProject(store, { title: '분기 보고서', deadline: { kind: 'date', date } });
  });
  await goto(page, '/upcoming');
  const day = page.locator('.up-day', { has: page.getByRole('navigation', { name: '이날 마감인 프로젝트' }) });
  await expect(day).toHaveCount(1);
  await day.getByRole('link', { name: /분기 보고서/ }).click();
  await expect(page).toHaveURL(new RegExp(`/project/${pid}$`));
});

test('오늘 shows projects due today and overdue ones in red, and leaves later ones to 예정', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.evaluate(() => {
    const { store, actions: A } = (window as any).__todo;
    const day = (n: number) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
    A.createProject(store, { title: '오늘 마감', deadline: { kind: 'date', date: day(0) } });
    A.createProject(store, { title: '지난 마감', deadline: { kind: 'date', date: day(-2) } });
    A.createProject(store, { title: '다음 주 마감', deadline: { kind: 'date', date: day(7) } });
  });
  await goto(page, '/today');
  const due = page.getByRole('navigation', { name: '마감인 프로젝트' });
  await expect(due.getByRole('link')).toHaveText([/지난 마감/, /오늘 마감/]);
  await expect(due.getByRole('link', { name: /지난 마감/ }).locator('.deadline.overdue')).toBeVisible();
  await expect(page.getByText('오늘 할 일이 없습니다')).toHaveCount(0);
});

const headingProject = `const p = a.createProject(store, { title: '이사' }); const h = a.createHeading(store, p, '포장');
  a.createTodo(store, { title: '박스 사기', location: { kind: 'project', projectId: p, headingId: h } });
  a.createTodo(store, { title: '테이프 사기', location: { kind: 'project', projectId: p, headingId: h } });`;
const headingMenu = async (page: Page, item: string) => {
  await page.getByRole('button', { name: '머리글 메뉴' }).click();
  await page.getByRole('menuitem', { name: item }).click();
};

test('archiving a heading with open to-dos asks, completes them and hides the heading', async ({ page }) => {
  native = noNativeDialogs(page);
  await freshApp(page, '/inbox');
  await seed(page, headingProject);
  await side(page).getByRole('link', { name: '이사' }).click();
  await headingMenu(page, '보관');
  await expect(page.getByText('남은 할 일 2개를 완료로 처리하고 보관할까요?')).toBeVisible();
  await page.getByRole('button', { name: '보관', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '머리글 이름' })).toHaveCount(0);
  await expect(page.getByText('박스 사기')).toHaveCount(0);
  const st = () => page.evaluate(() => { const s = (window as any).__todo.store.replica.state; return { done: s.todos.filter((t: any) => t.status === 'done' && t.completedAt).length, n: s.todos.length, arch: s.headings[0].archived }; });
  await expect.poll(st).toEqual({ done: 2, n: 2, arch: true });
});

test('archiving an empty heading needs no confirmation', async ({ page }) => {
  native = noNativeDialogs(page);
  await freshApp(page, '/inbox');
  await seed(page, `const p = a.createProject(store, { title: '이사' }); a.createHeading(store, p, '빈 머리글');`);
  await side(page).getByRole('link', { name: '이사' }).click();
  await headingMenu(page, '보관');
  await expect(page.getByRole('textbox', { name: '머리글 이름' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '보관된 머리글 1개' })).toBeVisible();
});

test('archived headings are listed at the project foot and can be restored', async ({ page }) => {
  native = noNativeDialogs(page);
  await freshApp(page, '/inbox');
  await seed(page, headingProject);
  await side(page).getByRole('link', { name: '이사' }).click();
  await expect(page.getByRole('button', { name: /보관된 머리글/ })).toHaveCount(0);
  await headingMenu(page, '보관');
  await page.getByRole('button', { name: '보관', exact: true }).click();
  await page.getByRole('button', { name: '보관된 머리글 1개' }).click();
  await expect(page.getByText('포장')).toBeVisible();
  await page.getByRole('button', { name: '되돌리기' }).click();
  await expect(page.getByRole('textbox', { name: '머리글 이름' })).toHaveValue('포장');
  await expect(page.getByRole('button', { name: /보관된 머리글/ })).toHaveCount(0);
  await expect(page.getByText('박스 사기')).toHaveCount(0); // the to-dos stay completed
});

test('Ctrl+Z after archiving restores the heading and its open to-dos', async ({ page }) => {
  native = noNativeDialogs(page);
  await freshApp(page, '/inbox');
  await seed(page, headingProject);
  await side(page).getByRole('link', { name: '이사' }).click();
  await headingMenu(page, '보관');
  await page.getByRole('button', { name: '보관', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '머리글 이름' })).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('textbox', { name: '머리글 이름' })).toHaveValue('포장');
  await expect(page.getByText('박스 사기')).toBeVisible();
  await expect(page.getByText('테이프 사기')).toBeVisible();
});

test('archiving completes a repeating to-do without creating its next occurrence', async ({ page }) => {
  native = noNativeDialogs(page);
  await freshApp(page, '/inbox');
  await seed(page, `const p = a.createProject(store, { title: '이사' }); const h = a.createHeading(store, p, '포장');
    const t = a.createTodo(store, { title: '주간 정리', location: { kind: 'project', projectId: p, headingId: h } });
    a.updateTodo(store, t, { repeat: { mode: 'schedule', freq: 'weekly', interval: 1, anchorDate: '2026-12-01' } }, '반복');`);
  await side(page).getByRole('link', { name: '이사' }).click();
  await headingMenu(page, '보관');
  await page.getByRole('button', { name: '보관', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '머리글 이름' })).toHaveCount(0);
  const st = () => page.evaluate(() => (window as any).__todo.store.replica.state.todos.map((t: any) => t.status));
  await expect.poll(st).toEqual(['done']);
});

test('a to-do reopened under an archived heading shows with the loose to-dos', async ({ page }) => {
  await freshApp(page, '/inbox');
  const p = await page.evaluate(`(async () => { const { store, actions: a } = window.__todo; const p = a.createProject(store, { title: '이사' }); const h = a.createHeading(store, p, '포장');
    a.archiveHeading(store, h); a.createTodo(store, { title: '다시 열린 일', location: { kind: 'project', projectId: p, headingId: h } }); await store.flush(); return p; })()`) as string;
  await page.goto(`/project/${p}`);
  await expect(page.locator('main li[data-todo-id]').filter({ hasText: '다시 열린 일' })).toBeVisible();
});
