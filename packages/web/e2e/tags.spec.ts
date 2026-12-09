import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

const bar = (page: import('@playwright/test').Page) => page.getByRole('group', { name: '태그 필터' });
const todayJs = `new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })`;

test('filter bar shows only tags used in the list and filters rows', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `const w = a.createTag(store, '업무'); const h = a.createTag(store, '집'); a.createTag(store, '안씀');
    a.createTodo(store, { title: '보고서', tagIds: [w] }); a.createTodo(store, { title: '청소', tagIds: [h] }); a.createTodo(store, { title: '태그없음' });`);
  const b = bar(page);
  await expect(b.getByRole('button')).toHaveText(['전체', '업무', '집']);
  await b.getByRole('button', { name: '업무' }).click();
  await expect(page.getByText('보고서', { exact: true })).toBeVisible();
  await expect(page.getByText('청소', { exact: true })).toHaveCount(0);
  await expect(page.getByText('태그없음', { exact: true })).toHaveCount(0);
  await b.getByRole('button', { name: '전체' }).click();
  await expect(page.getByText('청소', { exact: true })).toBeVisible();
});

test('choosing a parent tag keeps child-tagged rows', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `const p = a.createTag(store, '업무'); const c = a.createTag(store, '회의', p); const h = a.createTag(store, '집');
    a.createTodo(store, { title: '회의록', tagIds: [c] }); a.createTodo(store, { title: '청소', tagIds: [h] });`);
  await expect(bar(page).getByRole('button')).toHaveText(['전체', '업무', '집', '회의']);
  await bar(page).getByRole('button', { name: '업무' }).click();
  await expect(page.getByText('회의록', { exact: true })).toBeVisible();
  await expect(page.getByText('청소', { exact: true })).toHaveCount(0);
});

test('a project tag filters every to-do in that project', async ({ page }) => {
  await freshApp(page, '/anytime');
  await seed(page, `const t = a.createTag(store, '업무'); const p = a.createProject(store, { title: '이사', tagIds: [t] });
    a.createTodo(store, { title: '상자 사기', location: { kind: 'project', projectId: p }, when: { kind: 'anytime' } });
    a.createTodo(store, { title: '산책', when: { kind: 'anytime' }, tagIds: [a.createTag(store, '집')] });`);
  await bar(page).getByRole('button', { name: '업무' }).click();
  await expect(page.getByText('상자 사기', { exact: true })).toBeVisible();
  await expect(page.getByText('산책', { exact: true })).toHaveCount(0);
});

test('tag page lists to-dos of child tags', async ({ page }) => {
  await freshApp(page, '/inbox');
  const id = await page.evaluate(`(async () => { const { store, actions: a } = window.__todo; const p = a.createTag(store, '업무'); const c = a.createTag(store, '회의', p);
    a.createTodo(store, { title: '회의록', tagIds: [c] }); a.createTodo(store, { title: '청소' }); store.flush(); return p; })()`);
  await page.goto(`/tag/${id}`);
  await expect(page.getByText('회의록', { exact: true })).toBeVisible();
  await expect(page.getByText('청소', { exact: true })).toHaveCount(0);
});

test('list without tags shows no bar', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTag(store, '업무'); a.createTodo(store, { title: '그냥' });`);
  await expect(page.getByText('그냥', { exact: true })).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});

test('Today: filter applies to to-dos', async ({ page }) => {
  await freshApp(page, '/today');
  await seed(page, `const t = a.createTag(store, '업무');
    a.createTodo(store, { title: '가', tagIds: [t], when: { kind: 'date', date: ${todayJs}, evening: false } });
    a.createTodo(store, { title: '나', when: { kind: 'date', date: ${todayJs}, evening: false } });`);
  await bar(page).getByRole('button', { name: '업무' }).click();
  await expect(page.getByText('가', { exact: true })).toBeVisible();
  await expect(page.getByText('나', { exact: true })).toHaveCount(0);
});
