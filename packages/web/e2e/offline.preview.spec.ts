import { test, expect } from '@playwright/test';

test.use({ baseURL: 'http://localhost:4173' });

test('app loads offline after first visit', async ({ page, context }) => {
  await page.goto('/today');
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === 'activated');
  await page.reload(); // now controlled by the service worker
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.goto('/inbox');
  await expect(page.getByRole('heading', { name: 'Inbox' })).toBeVisible();
  await context.setOffline(false);
});

test('manifest declares the app', async ({ request }) => {
  const html = await (await request.get('/today')).text();
  const href = /<link rel="manifest" href="([^"]+)"/.exec(html)?.[1];
  expect(href).toBeTruthy();
  const m = await (await request.get(href!)).json();
  expect(m).toMatchObject({ name: '할 일', display: 'standalone', start_url: '/today', theme_color: '#FFFFFF' });
  expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  expect(m.shortcuts.map((s: { url: string }) => s.url)).toEqual(expect.arrayContaining(['/add', '/today']));
});
