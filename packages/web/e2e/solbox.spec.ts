import { test, expect, type Page } from '@playwright/test';
import { freshApp, openSetting } from './helpers';

/** Saves the in-page store before a full page load, so seeded data survives it. */
const goto = async (page: Page, path: string) => { await page.evaluate(() => (window as any).__todo.store.flush()); await page.goto(path); };
const textOf = (href: string | null) => new URL(href!).searchParams.get('text');

test('finishing a 업무 to-do offers 솔박스에 기록 with the text filled in; personal to-dos do not', async ({ page }) => {
  await freshApp(page, '/settings');
  const ids = await page.evaluate(() => {
    const { store, actions: A } = (window as any).__todo;
    const work = A.createArea(store, '업무'); const home = A.createArea(store, '개인');
    const pid = A.createProject(store, { title: '한빛병원 제안', areaId: work });
    A.createTodo(store, { title: '견적서 보내기', notes: '김과장 메일로', location: { kind: 'project', projectId: pid } });
    A.createTodo(store, { title: '장보기', location: { kind: 'area', areaId: home } });
    return { work, home, pid };
  });
  const section = page.getByRole('region', { name: '솔박스' });
  await openSetting(page, '솔박스');
  await section.getByLabel('솔박스 주소').fill('https://solbox.corp:8443/');
  await expect(section.getByText('“업무” 영역과 그 안 프로젝트의 할 일이 대상입니다.')).toBeVisible();
  await section.getByRole('button', { name: '저장' }).click();
  await expect(section.getByLabel('솔박스 주소')).toHaveValue('https://solbox.corp:8443');

  await goto(page, `/project/${ids.pid}`);
  await page.getByRole('checkbox', { name: '견적서 보내기 완료' }).click();
  const link = page.locator('.toast').getByRole('link', { name: '솔박스에 기록' });
  await expect(link).toBeVisible();
  const href = await link.getAttribute('href');
  expect(href).toMatch(/^https:\/\/solbox\.corp:8443\/activities\/new\?text=/);
  expect(textOf(href)).toMatch(/^견적서 보내기\n프로젝트: 한빛병원 제안\n완료: \d{4}-\d{2}-\d{2}\n\n김과장 메일로$/);
  await expect(link).toHaveAttribute('target', '_blank');

  // The finished to-do's card in 완료 기록 keeps the link for later.
  await goto(page, '/logbook');
  await page.getByText('견적서 보내기').dblclick();
  await expect(page.getByRole('group', { name: '할 일 편집' }).getByRole('link', { name: '솔박스에 기록' })).toHaveAttribute('href', href!);
  await page.keyboard.press('Escape');

  await goto(page, `/area/${ids.home}`);
  await page.getByRole('checkbox', { name: '장보기 완료' }).click();
  await expect(page.locator('.toast')).toContainText('완료했습니다');
  await expect(page.locator('.toast').getByRole('link')).toHaveCount(0);
});

test('without a SolBox address nothing is offered', async ({ page }) => {
  await freshApp(page, '/inbox');
  const area = await page.evaluate(() => {
    const { store, actions: A } = (window as any).__todo;
    const work = A.createArea(store, '업무'); A.createTodo(store, { title: '회의록 정리', location: { kind: 'area', areaId: work } }); return work;
  });
  await goto(page, `/area/${area}`);
  await page.getByRole('checkbox', { name: '회의록 정리 완료' }).click();
  await expect(page.locator('.toast')).toContainText('완료했습니다');
  await expect(page.locator('.toast').getByRole('link')).toHaveCount(0);
});

test('with a 연결 열쇠, 업무 to-dos go to the SolBox 메모함; edits follow and deleted ones are taken out', async ({ page }) => {
  // A fake SolBox: records what it receives, answers like /api/thingz (Bearer key, CORS).
  const got: { items: { id: string; title?: string; area?: string; project?: string; status?: string; removed?: boolean }[]; auth: string }[] = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization, Content-Type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  await page.route('https://solbox.corp:8443/api/thingz/**', async (r) => {
    const req = r.request();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const auth = req.headers()['authorization'] ?? '';
    if (auth !== 'Bearer tz_good') return r.fulfill({ status: 401, headers: cors, json: { ok: false, error: '연결 열쇠가 맞지 않아요. 솔박스 내 정보에서 새 열쇠를 만들어 넣어 주세요.' } });
    if (req.url().endsWith('/ping')) return r.fulfill({ headers: cors, json: { ok: true, name: '김사원' } });
    got.push({ ...(req.postDataJSON() as { items: never[] }), auth });
    return r.fulfill({ headers: cors, json: { ok: true, created: 0, updated: 0, removed: 0 } });
  });
  await freshApp(page, '/settings');
  await page.evaluate(() => {
    const { store, actions: A } = (window as any).__todo;
    const work = A.createArea(store, '업무');
    const pid = A.createProject(store, { title: '한빛병원 제안', areaId: work });
    A.createTodo(store, { title: '견적서 보내기', location: { kind: 'project', projectId: pid } });
    A.createTodo(store, { title: '주간 보고', location: { kind: 'area', areaId: work } });
    A.createTodo(store, { title: '장보기' });
  });
  const section = page.getByRole('region', { name: '솔박스' });
  await openSetting(page, '솔박스');
  await section.getByLabel('솔박스 주소').fill('https://solbox.corp:8443');

  // A wrong key: SolBox's own message, nothing sent.
  await section.getByLabel('연결 열쇠').fill('tz_wrong');
  await section.getByRole('button', { name: '저장' }).click();
  await expect(section.getByRole('alert')).toContainText('연결 열쇠가 맞지 않아요');
  expect(got).toHaveLength(0);

  await section.getByLabel('연결 열쇠').fill('tz_good');
  await section.getByRole('button', { name: '저장' }).click();
  await expect(section.getByText('연결됐습니다 · 김사원님의 메모함')).toBeVisible();
  await expect(section.getByText(/마지막으로 보낸 때.*보낸 할 일 2개/)).toBeVisible();
  expect(got[0]!.items.map((i) => [i.title, i.area, i.project, i.status]).sort()).toEqual([['견적서 보내기', '업무', '한빛병원 제안', 'open'], ['주간 보고', '업무', '', 'open']]);

  // Only the changes go next time: a rename, and a deleted to-do as removed.
  await page.evaluate(() => {
    const { store, actions: A } = (window as any).__todo; const s = store.replica.state;
    const id = (t: string) => s.todos.find((x: { title: string }) => x.title === t).id;
    A.updateTodo(store, id('주간 보고'), { title: '주간 보고 (금)' }); A.trashTodo(store, [id('견적서 보내기')]);
  });
  await section.getByRole('button', { name: '지금 보내기' }).click();
  await expect.poll(() => got.length).toBeGreaterThan(1);
  const last = got.at(-1)!.items;
  expect(last).toHaveLength(2);
  expect(last.find((i) => i.removed)).toBeTruthy();
  expect(last.find((i) => !i.removed)?.title).toBe('주간 보고 (금)');
  await expect(page.getByRole('region', { name: '솔박스' })).toContainText('메모함 연결됨');
});
