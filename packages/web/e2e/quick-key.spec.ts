import { test, expect, type Page } from '@playwright/test';
import { E2E_ADMIN_SECRET } from '../playwright.config';
import { freshApp, openSetting } from './helpers';

// One key per server: these tests share the e2e sync server, so they run one after another.
test.describe.configure({ mode: 'serial' });

/** Pairs this browser with the real e2e sync server and opens Settings. */
async function paired(page: Page) {
  await freshApp(page, '/settings');
  const res = await page.request.post('/api/devices', { data: { name: 'e2e-quick', secret: E2E_ADMIN_SECRET } });
  const { token, deviceId } = (await res.json()) as { token: string; deviceId: string };
  await page.evaluate((c) => localStorage.setItem('todo.conn', JSON.stringify(c)), { server: new URL(page.url()).origin, token, deviceId });
  await page.reload();
  await page.locator('main').waitFor();
  return token;
}

test('shows a new key once and then only its status; the key is accepted by /api/quick', async ({ page }) => {
  const token = await paired(page);
  await page.request.delete('/api/quick/key', { headers: { authorization: `Bearer ${token}` } });
  await page.reload();
  const section = page.getByRole('region', { name: '단축어 입력' });
  await openSetting(page, '단축어 입력');
  await expect(section.getByRole('status', { name: '단축어 입력 상태' })).toHaveText('열쇠 없음');
  await section.getByRole('button', { name: '열쇠 만들기' }).click();
  const key = await section.getByLabel('입력 열쇠').inputValue();
  expect(key).toMatch(/^qk_.{40,}$/);
  await expect(section.getByLabel('보낼 주소')).toHaveValue(`${new URL(page.url()).origin}/api/quick`);
  await expect(section.getByText('이 화면을 떠나면 다시 볼 수 없습니다.')).toBeVisible();

  const sent = await page.request.post('/api/quick', { headers: { authorization: `Bearer ${key}` }, data: { title: '[회의] 2026-12-09 14:30', notes: '전사', done: true } });
  expect(sent.status()).toBe(200);

  await page.reload();
  await openSetting(page, '단축어 입력');
  await expect(section.getByLabel('입력 열쇠')).toHaveCount(0);
  await expect(section.getByRole('status', { name: '단축어 입력 상태' })).toContainText('마지막 사용');
  await expect(page.locator('body')).not.toContainText(key);
});

test('끊기 turns the key off after a confirmation', async ({ page }) => {
  const token = await paired(page);
  const made = await page.request.post('/api/quick/key', { headers: { authorization: `Bearer ${token}` }, data: {} });
  const { key } = (await made.json()) as { key: string };
  await page.reload();
  const section = page.getByRole('region', { name: '단축어 입력' });
  await openSetting(page, '단축어 입력');
  await section.getByRole('button', { name: '끊기' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '끊기' }).click();
  await expect(section.getByRole('status', { name: '단축어 입력 상태' })).toHaveText('열쇠 없음');
  const sent = await page.request.post('/api/quick', { headers: { authorization: `Bearer ${key}` }, data: { title: 't' } });
  expect(sent.status()).toBe(401);
});

test('without a sync connection the row says the server takes the input', async ({ page }) => {
  await freshApp(page, '/settings');
  await expect(page.getByText('단축어 입력은 서버가 받습니다.')).toBeVisible();
});
