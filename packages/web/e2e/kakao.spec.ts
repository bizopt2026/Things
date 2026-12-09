import { test, expect, type Page } from '@playwright/test';
import { freshApp, seed } from './helpers';

async function pair(page: Page) {
  await freshApp(page, '/settings');
  await page.getByLabel('관리자 비밀번호').fill('e2e-admin-secret-0123456789');
  await page.getByRole('button', { name: '연결', exact: true }).click();
  await expect(page.getByRole('status', { name: '동기화 상태' })).not.toContainText('이 기기에만');
}
const kakao = (page: Page) => page.getByRole('region', { name: '카카오 톡캘린더' });

test('settings offers only the iCal address for kakao', async ({ page }) => {
  await pair(page);
  await expect(kakao(page)).toContainText('연결 안 됨');
  await expect(kakao(page).getByLabel('iCal 주소')).toBeVisible();
  await expect(kakao(page).getByRole('button', { name: '카카오 계정 연결' })).toHaveCount(0);
  await expect(kakao(page)).not.toContainText('KAKAO_CLIENT_ID');
});

test('an iCal address that is not https or webcal is refused with a message', async ({ page }) => {
  await pair(page);
  await kakao(page).getByLabel('iCal 주소').fill('http://example.com/cal.ics');
  await kakao(page).getByRole('button', { name: 'iCal 주소로 연결' }).click();
  await expect(kakao(page).getByRole('alert')).toContainText('iCal 주소');
  await expect(kakao(page)).toContainText('연결 안 됨');
});

const dayStr = (page: Page) => page.evaluate(() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
});
const putExternal = (id: string, fields: object) =>
  `store.commit([{ kind: 'put', collection: 'external', id: '${id}', fields: ${JSON.stringify({ id, ...fields })} }], 'seed');`;
const row = (page: Page, id: string) => page.evaluate((i) => (window as any).__todo.store.replica.state.external.find((x: any) => x.id === i), id);

test('kakao sheet sets outlook busy and undo restores it', async ({ page }) => {
  await freshApp(page, '/today');
  const d = await dayStr(page);
  await seed(page, putExternal('k:1', { title: '치과', start: `${d}T10:00:00+09:00[Asia/Seoul]`, end: `${d}T11:00:00+09:00[Asia/Seoul]`, allDay: false }));
  await page.getByText('치과').click();
  const sheet = page.getByRole('dialog', { name: '치과' });
  await expect(sheet).toContainText('제목 없이');
  await expect(sheet.getByLabel('Outlook 바쁨')).toHaveValue('auto');
  await sheet.getByLabel('Outlook 바쁨').selectOption({ label: '항상 바쁨으로 표시' });
  await expect.poll(async () => (await row(page, 'k:1')).outlookBusy).toBe('on');
  await sheet.getByRole('button', { name: '닫기' }).click();
  await expect(sheet).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await row(page, 'k:1')).outlookBusy).toBeUndefined();
});

test('outlook sheet has no busy choice', async ({ page }) => {
  await freshApp(page, '/today');
  const d = await dayStr(page);
  await seed(page, putExternal('o:1', { title: '임원 보고', start: `${d}T10:00:00+09:00[Asia/Seoul]`, end: `${d}T11:00:00+09:00[Asia/Seoul]`, allDay: false }));
  await page.getByText('임원 보고').click();
  await expect(page.getByRole('dialog', { name: '임원 보고' })).toBeVisible();
  await expect(page.getByLabel('Outlook 바쁨')).toHaveCount(0);
});
