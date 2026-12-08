import { test, expect, type Page, type Route } from '@playwright/test';
import { freshApp } from './helpers';

const SOLBOX = 'https://solbox.corp:8443';

/** A fake SolBox: answers ping for the right key and records what was posted. */
async function fakeSolbox(page: Page) {
  const posts: { id: string; title?: string; removed?: boolean; status?: string }[][] = [];
  await page.route(`${SOLBOX}/api/thingz/**`, async (route: Route) => {
    const req = route.request();
    const ok = req.headers()['authorization'] === 'Bearer tz_good';
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization, Content-Type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (!ok) return route.fulfill({ status: 401, headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'x' }) });
    if (req.url().endsWith('/ping')) return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, name: '김과장' }) });
    posts.push(JSON.parse(req.postData() ?? '{}').items);
    return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
  return posts;
}

test('work to-dos go to the SolBox memo box by themselves, changes and removals too', async ({ page }) => {
  const posts = await fakeSolbox(page);
  await freshApp(page, '/settings');
  const ids = await page.evaluate(() => {
    const { store, actions: A } = (window as any).__todo;
    const work = A.createArea(store, '업무'); const home = A.createArea(store, '개인');
    const pid = A.createProject(store, { title: '한빛병원 제안', areaId: work });
    const t1 = A.createTodo(store, { title: '견적서 보내기', notes: '김과장 메일로', location: { kind: 'project', projectId: pid } });
    A.createTodo(store, { title: '장보기', location: { kind: 'area', areaId: home } });
    return { t1 };
  });
  const section = page.getByRole('region', { name: '솔박스' });
  await section.getByLabel('솔박스 주소').fill(SOLBOX + '/');
  await section.getByLabel('연결 열쇠').fill('tz_wrong');
  await section.getByRole('button', { name: '확인하고 저장' }).click();
  await expect(section.getByRole('alert')).toContainText('연결 열쇠가 맞지 않아요');
  await section.getByLabel('연결 열쇠').fill('tz_good');
  await section.getByRole('button', { name: '확인하고 저장' }).click();
  await expect(section.getByLabel('솔박스 주소')).toHaveValue(SOLBOX);
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toEqual([expect.objectContaining({ id: ids.t1, title: '견적서 보내기', notes: '김과장 메일로', area: '업무', project: '한빛병원 제안', status: 'open' })]);
  await expect(section.getByRole('status', { name: '솔박스 상태' })).toContainText('마지막으로 보낸 때');

  // Completing it sends the change (only that one); trashing sends a removal.
  await page.evaluate((id) => { const { store, actions: A } = (window as any).__todo; A.completeTodo(store, id); }, ids.t1);
  await expect.poll(() => posts.length, { timeout: 10_000 }).toBe(2);
  expect(posts[1]).toEqual([expect.objectContaining({ id: ids.t1, status: 'done' })]);
  await page.evaluate((id) => { const { store, actions: A } = (window as any).__todo; A.deleteTodo(store, id); }, ids.t1);
  await expect.poll(() => posts.length, { timeout: 10_000 }).toBe(3);
  expect(posts[2]).toEqual([{ id: ids.t1, removed: true }]);
});

test('without SolBox settings nothing is sent and no link is offered on completion', async ({ page }) => {
  const posts = await fakeSolbox(page);
  await freshApp(page, '/inbox');
  const area = await page.evaluate(() => {
    const { store, actions: A } = (window as any).__todo;
    const work = A.createArea(store, '업무'); A.createTodo(store, { title: '회의록 정리', location: { kind: 'area', areaId: work } }); return work;
  });
  await page.evaluate(() => (window as any).__todo.store.flush());
  await page.goto(`/area/${area}`);
  await page.getByRole('checkbox', { name: '회의록 정리 완료' }).click();
  await expect(page.locator('.toast')).toContainText('완료했습니다');
  await expect(page.locator('.toast').getByRole('link')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(posts).toEqual([]);
});
