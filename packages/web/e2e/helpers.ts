import type { Page } from '@playwright/test';

/** Fresh app with an empty local database. */
export async function freshApp(page: Page, path = '/today') {
  await page.goto('/');
  await page.evaluate(async () => { localStorage.clear(); indexedDB.deleteDatabase('keyval-store'); });
  await page.goto(path);
  await page.waitForFunction(() => (window as unknown as { __todo?: unknown }).__todo);
}
/** Runs actions against the in-page store: (api) => …, where api = { store, actions }. */
export async function seed(page: Page, fn: string) {
  await page.evaluate(`(async () => { const { store, actions: a } = window.__todo; ${fn} })()`);
}
