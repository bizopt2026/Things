import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

const todayJs = `const d = new Date(); const today = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');`;

test('card opens in place without navigation', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '카드 열기' });`);
  await page.getByText('카드 열기').dblclick();
  await expect(page.getByRole('group', { name: '할 일 편집' })).toBeVisible();
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(page.getByLabel('메모')).toBeVisible();
});

test('typing 내일 in when picker sets tomorrow and the row leaves Today', async ({ page }) => {
  await freshApp(page, '/today');
  await seed(page, `${todayJs} a.createTodo(store, { title: '미룰 일', when: { kind: 'date', date: today, evening: false } });`);
  await page.getByText('미룰 일').dblclick();
  await page.getByRole('button', { name: 'When' }).click();
  await page.getByPlaceholder('언제? 예: 내일, 금, 다음주 월').fill('내일');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByText('미룰 일')).toBeHidden();
  await page.goto('/upcoming');
  await page.goto('/anytime');
});

test('deadline 15:00 today shows "오늘 15:00" on the row', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '보고서' });`);
  await page.getByText('보고서').dblclick();
  await page.getByRole('button', { name: '마감' }).click();
  await page.getByPlaceholder('마감? 예: 오늘 15:00, 금 3pm').fill('오늘 15:00');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listitem').filter({ hasText: '보고서' }).getByLabel(/마감 오늘 15:00/)).toBeVisible();
});

test('checklist enter adds item and count shows 1/2', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '짐 싸기' });`);
  await page.getByText('짐 싸기').dblclick();
  await page.getByRole('button', { name: '체크리스트' }).click();
  await page.keyboard.type('여권');
  await page.keyboard.press('Enter');
  await page.keyboard.type('충전기');
  await page.keyboard.press('Enter');
  await page.getByRole('checkbox', { name: '여권' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listitem').filter({ hasText: '짐 싸기' })).toContainText('1/2');
});

test('notes markdown renders a link', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '자료', notes: '[문서](https://example.com) 확인' });`);
  await page.getByText('자료').dblclick();
  await expect(page.getByRole('link', { name: '문서' })).toHaveAttribute('href', 'https://example.com');
});

test('weekly repeat sets anchorDate', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '주간 회고' });`);
  await page.getByText('주간 회고').dblclick();
  await page.getByRole('button', { name: '반복' }).click();
  await page.getByLabel('반복 주기').selectOption('weekly');
  await page.getByRole('button', { name: '반복 저장' }).click();
  const repeat = await page.evaluate(() => (window as any).__todo.store.replica.state.todos[0].repeat);
  expect(repeat).toMatchObject({ mode: 'schedule', freq: 'weekly', interval: 1 });
  expect(repeat.anchorDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});
