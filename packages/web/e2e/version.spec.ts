import { test, expect, type Page } from '@playwright/test';
import { freshApp, openSetting } from './helpers';

/** Pretends to be the Windows app: `answers` are the shell's replies, a string starting with "!" is a rejection. */
async function fakeShell(page: Page, answers: Record<string, unknown>) {
  await page.addInitScript((a) => {
    class Channel { onmessage: (m: unknown) => void = () => {}; }
    const invoke = async (cmd: string, args?: { onProgress?: Channel }) => {
      (window as unknown as { __calls: string[] }).__calls.push(cmd);
      if (!(cmd in a)) throw `Command ${cmd} not allowed by ACL`;
      const r = a[cmd];
      if (cmd === 'update_install') args?.onProgress?.onmessage({ received: 3_250_586, total: 6_501_172 });
      if (typeof r === 'string' && r.startsWith('!')) throw r.slice(1);
      if (r === 'never') return new Promise(() => {});
      return r;
    };
    Object.assign(window, { __calls: [], __TAURI__: { core: { invoke, Channel } } });
  }, answers);
}

test('a browser shows the screen version and nothing about the Windows app', async ({ page }) => {
  await freshApp(page, '/settings');
  const row = page.getByRole('region', { name: '버전과 업데이트' });
  await expect(row.getByRole('status', { name: '버전 상태' })).toHaveText(/^화면 \d+\.\d+\.\d+/);
  await openSetting(page, '버전과 업데이트');
  await expect(row.getByRole('button', { name: '화면 새로 고침' })).toBeVisible();
  await expect(row.getByText('Windows 앱')).toHaveCount(0);
  await expect(page.getByRole('img', { name: '새 버전이 있습니다' })).toHaveCount(0);
});

test('a newer Windows app shows its notes, a dot on the settings link, and installs on the button', async ({ page }) => {
  await fakeShell(page, { shell_version: '0.2.0', update_check: { current: '0.2.0', available: { version: '0.2.1', notes: '- 달력을 고쳤습니다', date: '2026-12-11' } }, update_install: 'never' });
  await freshApp(page, '/settings');
  const row = page.getByRole('region', { name: '버전과 업데이트' });
  await expect(row.getByRole('status', { name: '버전 상태' })).toHaveText('Windows 앱 0.2.0 → 0.2.1 새 버전이 있습니다');
  await expect(row.getByLabel('바뀐 내용')).toHaveText('- 달력을 고쳤습니다');
  await expect(page.getByRole('img', { name: '새 버전이 있습니다' })).toBeVisible();
  await row.getByRole('button', { name: '업데이트', exact: true }).click();
  await expect(row.getByRole('status', { name: '업데이트 진행' })).toContainText('받는 중 3.1 / 6.2MB (50%)');
  await expect(row.getByRole('button', { name: '업데이트하는 중…' })).toBeDisabled();
  expect(await page.evaluate(() => (window as unknown as { __calls: string[] }).__calls)).toContain('update_install');
});

test('a failed install says why and can be tried again', async ({ page }) => {
  await fakeShell(page, { shell_version: '0.2.0', update_check: { current: '0.2.0', available: { version: '0.2.1', notes: '', date: null } }, update_install: '!업데이트하지 못했습니다: 서명이 맞지 않습니다' });
  await freshApp(page, '/settings');
  const row = page.getByRole('region', { name: '버전과 업데이트' });
  await row.getByRole('button', { name: '업데이트', exact: true }).click();
  await expect(row.getByRole('alert')).toHaveText('업데이트하지 못했습니다: 서명이 맞지 않습니다');
  await expect(row.getByRole('button', { name: '업데이트', exact: true })).toBeEnabled();
});

test('the newest Windows app says so and shows no dot', async ({ page }) => {
  await fakeShell(page, { shell_version: '0.2.0', update_check: { current: '0.2.0', available: null } });
  await freshApp(page, '/settings');
  const row = page.getByRole('region', { name: '버전과 업데이트' });
  await expect(row.getByRole('status', { name: '버전 상태' })).toHaveText('Windows 앱 0.2.0 · 최신 버전입니다');
  await expect(page.getByRole('img', { name: '새 버전이 있습니다' })).toHaveCount(0);
});

test('a check that fails shows the reason and a way to ask again', async ({ page }) => {
  await fakeShell(page, { shell_version: '0.2.0', update_check: '!업데이트를 확인하지 못했습니다 (https 서버에서만 업데이트합니다)' });
  await freshApp(page, '/settings');
  const row = page.getByRole('region', { name: '버전과 업데이트' });
  await expect(row.getByRole('alert')).toHaveText('업데이트를 확인하지 못했습니다 (https 서버에서만 업데이트합니다)');
  await expect(row.getByRole('button', { name: '다시 확인' })).toBeEnabled();
});

test('an old Windows app (no version command) is told to install once more', async ({ page }) => {
  await fakeShell(page, {});
  await freshApp(page, '/settings');
  const row = page.getByRole('region', { name: '버전과 업데이트' });
  await expect(row.getByText('업데이트 버튼이 없는 옛 버전입니다')).toBeVisible();
  await expect(row.getByRole('link', { name: '설치 파일 받기' })).toHaveAttribute('href', '/download/ddingz-windows-setup.exe');
  await expect(row.getByRole('button', { name: '업데이트', exact: true })).toHaveCount(0);
});
