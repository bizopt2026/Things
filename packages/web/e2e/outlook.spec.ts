import { test, expect, type Page } from '@playwright/test';
import { freshApp, openSetting, seed } from './helpers';

test.describe.configure({ mode: 'serial' });

async function pair(page: Page) {
  await freshApp(page, '/settings');
  await page.getByLabel('관리자 비밀번호').fill('e2e-admin-secret-0123456789');
  await page.getByRole('button', { name: '연결', exact: true }).click();
  await expect(page.getByRole('status', { name: '동기화 상태' })).not.toContainText('이 기기에만');
}
const outlook = (page: Page) => page.getByRole('region', { name: 'Outlook' });

test('settings shows outlook level and saves work hours', async ({ page }) => {
  await pair(page);
  await expect(outlook(page)).toContainText('연결 안 됨');
  // Graph is not configured on the e2e server: no account buttons, ICS is the way in.
  await expect(outlook(page).getByRole('button', { name: '회사 계정 연결(읽기·쓰기)' })).toHaveCount(0);
  await expect(outlook(page)).toContainText('회사 계정 연결이 설정되어 있지 않아');
  await outlook(page).getByLabel('ICS 주소').fill('https://127.0.0.1:9/calendar.ics');
  await outlook(page).getByRole('button', { name: 'ICS 주소로 연결' }).click();
  await expect(outlook(page)).toContainText('ICS 구독');
  await expect(outlook(page)).toContainText('Outlook에 바쁨을 쓰지 않습니다');
  await outlook(page).getByRole('checkbox', { name: '토' }).check();
  await outlook(page).getByLabel('시작').fill('08:30');
  await outlook(page).getByLabel('바쁨 문구').fill('외근');
  await outlook(page).getByRole('button', { name: '업무 시간 저장' }).click();
  await expect(outlook(page)).toContainText('저장했습니다');
  await page.reload();
  await expect(outlook(page)).toContainText('ICS 구독');
  await openSetting(page, 'Outlook');
  await expect(outlook(page).getByRole('checkbox', { name: '토' })).toBeChecked();
  await expect(outlook(page).getByLabel('시작')).toHaveValue('08:30');
  await expect(outlook(page).getByLabel('바쁨 문구')).toHaveValue('외근');
});

test('event editor warns 반영 안 됨 at level 3', async ({ page }) => {
  await pair(page); // a new browser context: pair this one too (the server keeps the Outlook connection)
  await expect(outlook(page)).toContainText('ICS 구독');
  await page.goto('/today');
  await page.locator('main').waitFor();
  // A weekday 10:00 업무 event is inside work hours, so it would be mirrored as busy — but level 3 cannot write.
  await seed(page, `
    const work = a.createArea(store, '업무');
    const d = new Date(); d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    const day = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    window.__ev = a.createEvent(store, { title: '치과', start: day + 'T10:00:00+09:00[Asia/Seoul]', end: day + 'T11:00:00+09:00[Asia/Seoul]', allDay: false, notes: '', alertMinutes: 10, outlookBusy: 'auto', areaId: work }); await store.flush();`);
  await page.goto('/upcoming');
  await page.getByText('치과').first().click();
  await expect(page.getByRole('dialog')).toContainText('Outlook에 반영 안 됨');
  await page.keyboard.press('Escape');
  await page.goto('/settings');
  await expect(outlook(page)).toContainText('ICS 구독');
  await openSetting(page, 'Outlook');
  await outlook(page).getByRole('button', { name: 'Outlook 연결 끊기' }).click();
  await page.getByRole('dialog', { name: 'Outlook 연결 끊기' }).getByRole('button', { name: '연결 끊기' }).click();
  await expect(outlook(page)).toContainText('연결 안 됨');
});

test('connecting the company account opens the sign-in window and the status updates on return', async ({ page, context }) => {
  await freshApp(page, '/settings');
  let connected = false;
  const status = () => ({ graphConfigured: true, level: connected ? 1 : null, status: connected ? 'ok' : null, lastImport: null, lastError: null, canWrite: connected,
    settings: { workHours: { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' }, busySubject: '바쁨' } });
  await page.route('**/api/outlook', (r) => r.fulfill({ json: status() }));
  await page.route('**/api/outlook/connect', (r) => r.fulfill({ json: { url: `${new URL(page.url()).origin}/api/health?signin` } }));
  await page.route('**/api/sync', (r) => r.fulfill({ json: { seq: 0, ops: [] } }));
  await page.evaluate(() => localStorage.setItem('todo.conn', JSON.stringify({ server: location.origin, token: 't', deviceId: 'd' })));
  await page.reload();
  await expect(outlook(page)).toContainText('연결 안 됨');
  const popupP = context.waitForEvent('page');
  await outlook(page).getByRole('button', { name: '회사 계정 연결(읽기·쓰기)' }).click();
  const popup = await popupP;
  await expect.poll(() => popup.url()).toContain('/api/health?signin');
  connected = true; // the user signed in; the callback page closes itself
  await popup.close();
  await page.bringToFront();
  await expect(outlook(page)).toContainText('읽기와 바쁨 쓰기');
});

test('an ICS error appears right under the ICS field', async ({ page }) => {
  await pair(page);
  await openSetting(page, 'Outlook');
  const field = outlook(page).getByLabel('ICS 주소');
  await field.fill('not a url');
  await outlook(page).getByRole('button', { name: 'ICS 주소로 연결' }).click();
  await expect(field).toHaveAttribute('aria-describedby', /.+/);
  const id = await field.getAttribute('aria-describedby');
  await expect(page.locator(`#${id}`)).toBeVisible();
});

test('in the Windows app, busy time can be written to this PC’s Outlook and taken out again', async ({ page }) => {
  // A fake Windows-app bridge that records what the page asks the shell to write.
  await page.addInitScript(() => {
    const w = window as unknown as { __calls: unknown[]; __TAURI_INTERNALS__: unknown };
    w.__calls = [];
    w.__TAURI_INTERNALS__ = { invoke: async (cmd: string, args: unknown) => { w.__calls.push({ cmd, args }); return { created: 1, updated: 0, deleted: 0, error: null }; } };
  });
  await freshApp(page, '/settings');
  await page.route('**/api/outlook', (r) => r.fulfill({ json: { graphConfigured: false, level: 3, status: 'ok', lastImport: null, lastError: null, canWrite: false,
    settings: { workHours: { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' }, busySubject: '외근' } } }));
  await page.route('**/api/sync', (r) => r.fulfill({ json: { seq: 0, ops: [] } }));
  await page.evaluate(() => localStorage.setItem('todo.conn', JSON.stringify({ server: location.origin, token: 't', deviceId: 'd' })));
  await page.reload();
  await page.locator('main').waitFor();
  await seed(page, `
    const d = new Date(); d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    const day = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    const work = a.createArea(store, '업무');
    a.createEvent(store, { title: '치과', start: day + 'T10:00:00+09:00[Asia/Seoul]', end: day + 'T11:00:00+09:00[Asia/Seoul]', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'auto', areaId: work });
    // Personal (no area): never written to the work calendar.
    a.createEvent(store, { title: '헬스', start: day + 'T12:00:00+09:00[Asia/Seoul]', end: day + 'T13:00:00+09:00[Asia/Seoul]', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'auto' }); await store.flush();`);
  const calls = () => page.evaluate(() => (window as unknown as { __calls: { cmd: string; args: { wanted: { start: string }[]; subject: string } }[] }).__calls);

  await openSetting(page, 'Outlook');
  const toggle = outlook(page).getByRole('checkbox', { name: '이 PC의 Outlook에 바쁨 쓰기' });
  await expect(toggle).not.toBeChecked();
  await expect(outlook(page)).toContainText('Windows 앱에서');
  await toggle.check();
  await expect(outlook(page)).toContainText('마지막 반영');
  await expect(outlook(page)).not.toContainText('Windows 앱에서');
  let last = (await calls()).at(-1)!;
  expect(last.cmd).toBe('outlook_busy_sync');
  expect(last.args.subject).toBe('외근');
  expect(last.args.wanted).toHaveLength(1);
  expect(last.args.wanted[0]!.start).toMatch(/T01:00:00Z$/); // 10:00 Seoul in UTC
  expect(JSON.stringify(last.args)).not.toContain('치과');

  // The event editor no longer warns on this PC: its Outlook gets the busy time.
  await page.goto('/upcoming');
  await page.getByText('치과').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog')).not.toContainText('Outlook에 반영 안 됨');
  await page.keyboard.press('Escape');

  await page.goto('/settings');
  await expect(outlook(page)).toContainText('ICS 구독');
  await openSetting(page, 'Outlook');
  await outlook(page).getByRole('checkbox', { name: '이 PC의 Outlook에 바쁨 쓰기' }).uncheck();
  await expect.poll(async () => (await calls()).at(-1)!.args.wanted.length).toBe(0);
});

test('outside the Windows app there is no PC Outlook switch', async ({ page }) => {
  await freshApp(page, '/settings');
  await expect(outlook(page).getByRole('checkbox', { name: '이 PC의 Outlook에 바쁨 쓰기' })).toHaveCount(0);
});

test('in the Windows app, company events can be read from this PC’s Outlook and sent to the server', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __calls: unknown[]; __TAURI_INTERNALS__: unknown };
    w.__calls = [];
    w.__TAURI_INTERNALS__ = { invoke: async (cmd: string, args: unknown) => {
      w.__calls.push({ cmd, args });
      if (cmd === 'outlook_read_events') return [{ uid: 'TEAMS1', title: 'Teams 회의', start: 1796605200000, end: 1796607000000, allDay: false, location: 'Microsoft Teams' }];
      return { created: 0, updated: 0, deleted: 0, error: null };
    } };
  });
  await freshApp(page, '/settings');
  const posted: unknown[] = [];
  await page.route('**/api/outlook', (r) => r.fulfill({ json: { graphConfigured: false, level: 3, status: 'ok', lastImport: null, lastError: null, canWrite: false,
    settings: { workHours: { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' }, busySubject: '바쁨' } } }));
  await page.route('**/api/outlook/desktop', (r) => { posted.push(r.request().postDataJSON()); return r.fulfill({ json: { imported: 1 } }); });
  let stopped = 0;
  await page.route('**/api/outlook/desktop/stop', (r) => { stopped++; return r.fulfill({ json: { ok: true, imported: 0 } }); });
  await page.route('**/api/sync', (r) => r.fulfill({ json: { seq: 0, ops: [] } }));
  await page.evaluate(() => localStorage.setItem('todo.conn', JSON.stringify({ server: location.origin, token: 't', deviceId: 'd' })));
  await page.reload();
  await page.locator('main').waitFor();

  await expect(outlook(page)).toContainText('ICS 구독');
  await openSetting(page, 'Outlook');
  const read = outlook(page).getByRole('checkbox', { name: '이 PC의 Outlook에서 회사 일정 읽기' });
  await expect(read).not.toBeChecked();
  await read.check();
  await expect(outlook(page)).toContainText('마지막 읽기');
  expect(posted).toEqual([{ events: [{ uid: 'TEAMS1', title: 'Teams 회의', start: 1796605200000, end: 1796607000000, allDay: false, location: 'Microsoft Teams' }] }]);
  const calls = await page.evaluate(() => (window as unknown as { __calls: { cmd: string; args: { from?: string; toExclusive?: string } }[] }).__calls);
  const readCall = calls.find((c) => c.cmd === 'outlook_read_events')!;
  expect(readCall.args.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(readCall.args.toExclusive).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  // Writing busy time stayed off: nothing was asked to be written.
  expect(calls.filter((c) => c.cmd === 'outlook_busy_sync').every((c) => (c.args as unknown as { wanted: unknown[] }).wanted.length === 0)).toBe(true);

  // Switching reading off tells the server, so the published calendar takes over again at once.
  await read.uncheck();
  await expect.poll(() => stopped).toBe(1);
});
