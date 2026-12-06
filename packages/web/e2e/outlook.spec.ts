import { test, expect, type Page } from '@playwright/test';
import { freshApp, seed } from './helpers';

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
  // Graph is not configured on the e2e server: account buttons are off, ICS is the way in.
  await expect(outlook(page).getByRole('button', { name: '회사 계정 연결(읽기·쓰기)' })).toBeDisabled();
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
  await expect(outlook(page).getByRole('checkbox', { name: '토' })).toBeChecked();
  await expect(outlook(page).getByLabel('시작')).toHaveValue('08:30');
  await expect(outlook(page).getByLabel('바쁨 문구')).toHaveValue('외근');
});

test('event editor warns 반영 안 됨 at level 3', async ({ page }) => {
  await pair(page); // a new browser context: pair this one too (the server keeps the Outlook connection)
  await expect(outlook(page)).toContainText('ICS 구독');
  await page.goto('/today');
  await page.locator('main').waitFor();
  // A weekday 10:00 event is inside work hours, so it would be mirrored as busy — but level 3 cannot write.
  await seed(page, `
    const d = new Date(); d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    const day = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    window.__ev = a.createEvent(store, { title: '치과', start: day + 'T10:00:00+09:00[Asia/Seoul]', end: day + 'T11:00:00+09:00[Asia/Seoul]', allDay: false, notes: '', alertMinutes: 10, outlookBusy: 'auto' }); await store.flush();`);
  await page.goto('/upcoming');
  await page.getByText('치과').first().click();
  await expect(page.getByRole('dialog')).toContainText('Outlook에 반영 안 됨');
  await page.keyboard.press('Escape');
  await page.goto('/settings');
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
  const field = outlook(page).getByLabel('ICS 주소');
  await field.fill('not a url');
  await outlook(page).getByRole('button', { name: 'ICS 주소로 연결' }).click();
  await expect(field).toHaveAttribute('aria-describedby', /.+/);
  const id = await field.getAttribute('aria-describedby');
  await expect(page.locator(`#${id}`)).toBeVisible();
});
