import type { Page } from '@playwright/test';

/** Fresh app with an empty local database, rendered and ready for input. */
export async function freshApp(page: Page, path = '/today') {
  await page.goto('/settings');
  await page.waitForFunction(() => (window as unknown as { __todo?: unknown }).__todo);
  await page.evaluate(async () => {
    localStorage.clear();
    await (window as unknown as { __todo: { resetAll(): Promise<void> } }).__todo.resetAll();
  });
  await page.goto(path);
  await page.waitForFunction(() => (window as unknown as { __todo?: unknown }).__todo);
  await page.locator('main').waitFor();
  await page.waitForTimeout(50);
}
/** Runs actions against the in-page store: `store` and `a` (actions) are in scope. */
export async function seed(page: Page, fn: string) {
  await page.evaluate(`(async () => { const { store, actions: a } = window.__todo; ${fn} })()`);
}
/** Opens a collapsible settings row (Outlook, 카카오 톡캘린더, 솔박스) if it is closed. */
export async function openSetting(page: Page, name: string) {
  const toggle = page.getByRole('region', { name }).getByRole('button', { name, exact: true });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
}
