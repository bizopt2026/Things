import { test, expect, devices, type Browser, type Page } from '@playwright/test';
import { E2E_ADMIN_SECRET } from '../playwright.config';

test.use({ baseURL: 'http://localhost:4173' });
test.setTimeout(60_000);

async function device(browser: Browser, kind: 'desktop' | 'iphone'): Promise<Page> {
  const opts = kind === 'iphone'
    ? { ...devices['iPhone 13'], locale: 'ko-KR', timezoneId: 'Asia/Seoul', baseURL: 'http://localhost:4173' }
    : { viewport: { width: 1280, height: 800 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', baseURL: 'http://localhost:4173' };
  const page = await (await browser.newContext(opts)).newPage();
  await page.goto('/settings');
  await page.waitForFunction(() => (window as any).__todo);
  return page;
}
const status = (p: Page) => p.getByRole('status', { name: '동기화 상태' });
const today = (p: Page) => p.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });

test('desktop and iPhone edit the same to-do offline and both converge', async ({ browser }) => {
  const pc = await device(browser, 'desktop');
  await pc.getByLabel('관리자 비밀번호').fill(E2E_ADMIN_SECRET);
  await pc.getByRole('button', { name: '연결' }).click();
  await expect(status(pc)).toContainText('동기화됨', { timeout: 15_000 });
  await pc.getByRole('button', { name: '기기 연결 코드 만들기' }).click();
  const code = (await pc.getByTestId('pair-code').textContent())!.replace(/\D/g, '');

  const phone = await device(browser, 'iphone');
  await phone.getByRole('tab', { name: '코드로 연결' }).click();
  await phone.getByLabel('연결 코드').fill(code);
  await phone.getByRole('button', { name: '연결' }).click();
  await expect(status(phone)).toContainText('동기화됨', { timeout: 15_000 });

  // One shared to-do, created on the PC and synced to the phone.
  const id = await pc.evaluate(() => (window as any).__todo.actions.createTodo((window as any).__todo.store, { title: '원래 제목' }));
  await phone.goto('/inbox');
  await expect(phone.getByText('원래 제목')).toBeVisible({ timeout: 15_000 });

  // Both go offline and change different fields of it.
  await pc.context().setOffline(true);
  await phone.context().setOffline(true);
  await pc.goto('/inbox');
  await pc.getByText('원래 제목').dblclick();
  const title = pc.getByRole('textbox', { name: '할 일 제목' });
  await title.fill('고친 제목');
  await title.press('Enter');
  const d = await today(phone);
  await phone.evaluate(([id, d]) => (window as any).__todo.actions.setWhen((window as any).__todo.store, id, { kind: 'date', date: d, evening: false }), [id, d] as const);

  // Back online: each screen shows both changes.
  await pc.context().setOffline(false);
  await phone.context().setOffline(false);
  await pc.goto('/today');
  await phone.goto('/today');
  await expect(pc.getByText('고친 제목')).toBeVisible({ timeout: 20_000 });
  await expect(phone.getByText('고친 제목')).toBeVisible({ timeout: 20_000 });
});
