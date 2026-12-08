import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

import { E2E_ADMIN_SECRET as ADMIN_SECRET } from '../playwright.config';

test('connect with admin secret then the status shows 동기화됨', async ({ page }) => {
  await freshApp(page, '/settings');
  await page.getByLabel('관리자 비밀번호').fill(ADMIN_SECRET);
  await page.getByRole('button', { name: '연결' }).click();
  await expect(page.getByRole('status', { name: '동기화 상태' })).toContainText('동기화됨', { timeout: 10_000 });
  await expect(page.getByText(/마지막 동기화/)).toBeVisible();
});

test('wrong secret shows an error and stays local', async ({ page }) => {
  await freshApp(page, '/settings');
  await page.getByLabel('관리자 비밀번호').fill('wrong-secret-wrong-secret');
  await page.getByRole('button', { name: '연결' }).click();
  await expect(page.getByRole('alert')).toContainText('연결하지 못했습니다');
  await expect(page.getByRole('status', { name: '동기화 상태' })).toContainText('이 기기에만');
});

test('pair code from device A registers device B and data flows', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await freshApp(a, '/settings');
  await a.getByLabel('관리자 비밀번호').fill(ADMIN_SECRET);
  await a.getByRole('button', { name: '연결' }).click();
  await expect(a.getByRole('status', { name: '동기화 상태' })).toContainText('동기화됨', { timeout: 10_000 });
  await a.getByRole('button', { name: '기기 연결 코드 만들기' }).click();
  const code = (await a.getByTestId('pair-code').textContent())!.replace(/\D/g, '');
  expect(code).toMatch(/^\d{6}$/);

  await freshApp(b, '/settings');
  await b.getByRole('tab', { name: '코드로 연결' }).click();
  await b.getByLabel('연결 코드').fill(code);
  await b.getByRole('button', { name: '연결' }).click();
  await expect(b.getByRole('status', { name: '동기화 상태' })).toContainText('동기화됨', { timeout: 10_000 });

  const title = `둘이 보는 일 ${Date.now()}`;
  await seed(a, `a.createTodo(store, { title: '${title}' });`);
  await b.goto('/inbox');
  await expect(b.getByText(title)).toBeVisible({ timeout: 10_000 });
});

test('export downloads the whole database as JSON', async ({ page }) => {
  await freshApp(page, '/settings');
  await seed(page, `a.createTodo(store, { title: '내보낼 일' });`);
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: '전체 내보내기' }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^todo-\d{4}-\d{2}-\d{2}\.json$/);
});

test('settings shows which build is running', async ({ page }) => {
  await freshApp(page, '/settings');
  const about = page.getByRole('region', { name: '앱 정보' });
  await expect(about.getByText(/^\d+\.\d+\.\d+/)).toBeVisible();
  await expect(about.getByText(/\d{4}년 \d{1,2}월 \d{1,2}일 \d{2}:\d{2}/)).toBeVisible();
});
