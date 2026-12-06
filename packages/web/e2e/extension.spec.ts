import { test, expect, chromium } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

declare const chrome: { storage: { sync: { set(v: object): Promise<void> } } };

// Launching a second Chromium with the extension sometimes stalls under a parallel run (before the app is involved); retry it.
test.describe.configure({ retries: 2 });

const EXT = resolve(process.cwd(), '../../apps/chrome-extension');

test('the extension opens /add for the current page and saving makes a todo with the link', async ({ baseURL }) => {
  test.setTimeout(45_000); // launches its own browser with the extension; slow when the suite runs in parallel
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ext-')), {
    headless: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  try {
    const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');
    await sw.evaluate((server) => chrome.storage.sync.set({ server }), baseURL!);
    const opened = ctx.waitForEvent('page', (p) => p.url().includes('/add?'));
    await sw.evaluate(() => (self as unknown as { openAdd(i: object): Promise<void> }).openAdd({ title: '확장 문서 읽기', url: 'https://example.com/doc' }));
    const popup = await opened;
    expect(new URL(popup.url()).searchParams.get('close')).toBe('1');
    await popup.waitForFunction(() => (window as unknown as { __todo?: unknown }).__todo);
    const input = popup.getByRole('dialog', { name: '빠른 입력' }).getByRole('textbox').first();
    await expect(input).toHaveValue('확장 문서 읽기');
    const closed = popup.waitForEvent('close');
    await popup.keyboard.press('Enter');
    await closed; // the window closes itself once the to-do is saved
    const page = await ctx.newPage();
    await page.goto('/inbox'.replace(/^/, baseURL!));
    await page.waitForFunction(() => (window as unknown as { __todo?: unknown }).__todo);
    const todos = await page.evaluate(() => (window as unknown as { __todo: { store: { replica: { state: { todos: { title: string; links: { url: string }[] }[] } } } } }).__todo.store.replica.state.todos);
    expect(todos.map((t) => [t.title, t.links.map((l) => l.url)])).toEqual([['확장 문서 읽기', ['https://example.com/doc']]]);
  } finally {
    // Closing a browser with an extension loaded sometimes never settles; the test's work is done by then.
    await Promise.race([ctx.close(), new Promise((r) => setTimeout(r, 5000))]);
  }
});
