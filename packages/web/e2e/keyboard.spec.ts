import { test, expect } from '@playwright/test';
import { freshApp, seed } from './helpers';

test('arrow keys move selection and Enter opens card', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '하나' }); a.createTodo(store, { title: '둘' }); a.createTodo(store, { title: '셋' });`);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.row.selected')).toContainText('하나');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.row.selected')).toContainText('둘');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: '할 일 편집' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '할 일 제목' })).toHaveValue('둘');
});

test('shift+arrow selects a range and Ctrl+. completes all of it', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '하나' }); a.createTodo(store, { title: '둘' }); a.createTodo(store, { title: '셋' });`);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(page.locator('.row.selected')).toHaveCount(2);
  await page.keyboard.press('Control+.');
  await expect(page.locator('li[data-todo-id]')).toHaveCount(1, { timeout: 4000 });
  await expect(page.locator('li[data-todo-id]')).toContainText('셋');
});

test('T on a selected Inbox todo moves it to Today', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '오늘로' });`);
  await page.getByText('오늘로').click();
  await page.keyboard.press('t');
  await expect(page.getByText('오늘로')).toBeHidden();
  await page.keyboard.press('Alt+2');
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByText('오늘로')).toBeVisible();
});

test('typing "proj" with nothing selected opens type travel and Enter navigates', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createProject(store, { title: 'project alpha' });`);
  await page.keyboard.type('proj');
  const box = page.getByRole('combobox', { name: 'Type Travel' });
  await expect(box).toHaveValue('proj');
  await expect(page.getByRole('option', { name: /project alpha/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/project\//);
  await expect(page.getByRole('heading', { name: 'project alpha' })).toBeVisible();
});

test('Ctrl+K finds a todo by title and selects it in its list', async ({ page }) => {
  await freshApp(page, '/today');
  await seed(page, `a.createTodo(store, { title: '숨은 할 일' });`);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('숨은');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(page.locator('.row.selected')).toContainText('숨은 할 일');
});

test('Ctrl+Z undoes the last change', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '되돌릴 일' });`);
  await page.getByText('되돌릴 일').click();
  await page.keyboard.press('Delete');
  await expect(page.getByText('되돌릴 일')).toBeHidden();
  await page.keyboard.press('Control+z');
  await expect(page.getByText('되돌릴 일')).toBeVisible();
});

test('Delete moves to Trash, where it can be restored', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '버린 일' });`);
  await page.getByText('버린 일').click();
  await page.keyboard.press('Delete');
  await page.getByRole('link', { name: '휴지통' }).click();
  await page.getByRole('button', { name: '되살리기' }).click();
  await expect(page.getByText('버린 일')).toBeHidden();
  await page.getByRole('link', { name: /Inbox/ }).first().click();
  await expect(page.getByText('버린 일')).toBeVisible();
});

test('Alt+3 opens Upcoming', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.keyboard.press('Alt+3');
  await expect(page).toHaveURL(/\/upcoming$/);
});

test('Ctrl+Shift+M moves the selected todo to a project', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createProject(store, { title: '이사' }); a.createTodo(store, { title: '짐 싸기' });`);
  await page.getByText('짐 싸기').click();
  await page.keyboard.press('Control+Shift+M');
  await page.keyboard.type('이사');
  await page.keyboard.press('Enter');
  await expect(page.getByText('짐 싸기')).toBeHidden();
  await page.getByRole('link', { name: /이사/ }).first().click();
  await expect(page.getByText('짐 싸기')).toBeVisible();
});

test('S opens the When picker and D the deadline picker on the selected todo', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '정할 일' });`);
  await page.getByText('정할 일').click();
  await page.keyboard.press('s');
  await expect(page.getByPlaceholder('언제? 예: 내일, 금, 다음주 월')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByText('정할 일').click();
  await page.keyboard.press('d');
  await expect(page.getByPlaceholder('마감? 예: 오늘 15:00, 금 3pm')).toBeVisible();
});
