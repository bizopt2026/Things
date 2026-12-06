import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

test('card When picker offers the same choices as the phone sheet, plus 시간 잡기', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '고를 일' });`);
  await page.getByText('고를 일').dblclick();
  await page.getByRole('button', { name: '언제' }).click();
  const pop = page.getByRole('dialog', { name: '언제' });
  for (const name of ['오늘', '오늘 저녁', '내일', '이번 주말', '다음 주', '언젠가', '시간 잡기']) await expect(pop.getByRole('button', { name, exact: true })).toBeVisible();
  await pop.getByRole('button', { name: '시간 잡기', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '시간 잡기' })).toBeVisible();
});

test('past days cannot be picked for When', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-16T10:00:00+09:00'));
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '지난 날' });`);
  await page.getByText('지난 날').dblclick();
  await page.getByRole('button', { name: '언제' }).click();
  await expect(page.getByRole('button', { name: '12월 15일' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '12월 17일' })).toBeEnabled();
});

test('a deadline time with no date set means today at that time', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '시각만' });`);
  await page.getByText('시각만').dblclick();
  await page.getByRole('button', { name: '마감' }).click();
  await page.getByLabel('마감 시각').fill('15:00');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listitem').filter({ hasText: '시각만' }).getByLabel(/마감 오늘 15:00/)).toBeVisible();
});

test('the card toolbar has a visible 시간 잡기 button', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '블록' });`);
  await page.getByText('블록').dblclick();
  await page.getByRole('toolbar', { name: '속성' }).getByRole('button', { name: '시간 잡기' }).click();
  await expect(page.getByRole('dialog', { name: '시간 잡기' })).toBeVisible();
});

test('T works while the keyboard is in Korean mode (key ㅅ, physical T)', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '한글 모드' });`);
  await page.getByText('한글 모드').click();
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ㅅ', code: 'KeyT', bubbles: true, cancelable: true })));
  await expect(page.getByText('한글 모드')).toBeHidden();
  await expect(page.getByText('오늘로 옮겼습니다')).toBeVisible();
});

test('Alt+digits follow the sidebar order (Alt+4 is 주간)', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.keyboard.press('Alt+4');
  await expect(page).toHaveURL(/\/week$/);
  await page.keyboard.press('Alt+7');
  await expect(page).toHaveURL(/\/logbook$/);
});

test('? opens the shortcut list', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.keyboard.press('Shift+Slash');
  const sheet = page.getByRole('dialog', { name: '단축키' });
  await expect(sheet).toContainText('시간 잡기');
  await expect(sheet).toContainText('Alt+N');
});
