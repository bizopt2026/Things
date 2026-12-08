import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

test('phone: a long title is not cut for its badges, and card tools are labelled (mobile)', async ({ page }) => {
  await freshApp(page, '/today');
  await seed(page, `const t = a.createTag(store, '급함');
    a.createTodo(store, { title: '4분기 매출 요약 초안 쓰기', tagIds: [t], when: { kind: 'date', date: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }), evening: false }, deadline: { kind: 'date', date: '2026-12-31' } });`);
  const title = page.locator('.row-title').first();
  expect(await title.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await title.tap();
  const tools = page.getByRole('toolbar', { name: '속성' });
  for (const l of ['태그', '체크', '언제', '마감', '반복', '시간']) await expect(tools.getByText(l, { exact: true })).toBeVisible();
});
