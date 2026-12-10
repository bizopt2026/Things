import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

test('a long logbook shows the newest days first and more on 더 보기, ending each page on a whole day', async ({ page }) => {
  await freshApp(page, '/logbook');
  // 450 finished to-dos, three a day over 150 days.
  await seed(page, `
    const drafts = [];
    for (let i = 0; i < 450; i++) {
      const d = new Date(Date.UTC(2026, 11, 9) - Math.floor(i / 3) * 864e5).toISOString().slice(0, 10);
      drafts.push({ kind: 'put', collection: 'todos', id: 'done' + String(i).padStart(4, '0'), fields: { title: '완료 ' + i, notes: '', location: { kind: 'inbox' },
        when: { kind: 'anytime' }, tagIds: [], checklist: [], reminders: [], status: 'done', links: [], order: 'a0' + String(i).padStart(4, '0') + 'V',
        completedAt: d + 'T1' + (2 - (i % 3)) + ':00:00+09:00[Asia/Seoul]' } });
    }
    store.commit(drafts, 'seed');`);
  const rows = page.locator('main li[data-todo-id]');
  const more = page.getByRole('button', { name: /이전 기록 더 보기/ });
  // 200 reach into a day whose third to-do is the 201st: the page ends after it.
  await expect(rows).toHaveCount(201);
  await expect(more).toContainText('249개 남음');
  await expect(page.getByText('완료 200', { exact: true })).toBeVisible();
  await expect(page.getByText('완료 201', { exact: true })).toHaveCount(0);
  await more.click();
  await expect(rows).toHaveCount(402);
  await more.click();
  await expect(rows).toHaveCount(450);
  await expect(more).toHaveCount(0);
});

test('a short logbook has no 더 보기', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `const id = a.createTodo(store, { title: '끝낸 일' }); a.completeTodo(store, id);`);
  await page.getByRole('link', { name: '완료 기록' }).click();
  await expect(page.getByText('끝낸 일', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /이전 기록 더 보기/ })).toHaveCount(0);
});
