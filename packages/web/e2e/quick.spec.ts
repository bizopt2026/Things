import { test, expect, type Page } from '@playwright/test';
import { freshApp, seed } from './helpers';

type S = { todos: { title: string; when: unknown; deadline?: unknown; links: { url: string }[] }[]; events: { title: string; start: string; allDay: boolean }[] };
const state = (page: Page) => page.evaluate(() => (window as unknown as { __todo: { store: { replica: { state: S } } } }).__todo.store.replica.state);
/** Next date (after today) with the given weekday, 0=Sun..6=Sat, as YYYY-MM-DD in the page's zone. */
const nextDow = (page: Page, dow: number) => page.evaluate((dow) => {
  const d = new Date(); const add = ((dow - d.getDay() + 7) % 7) || 7; d.setDate(d.getDate() + add);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}, dow);
const open = async (page: Page) => { await page.keyboard.press('Alt+n'); await expect(page.getByRole('dialog', { name: '빠른 입력' })).toBeVisible(); };

test('"보고서 금 3pm까지" creates a todo with Friday 15:00 deadline', async ({ page }) => {
  await freshApp(page, '/inbox');
  await open(page);
  await page.keyboard.type('보고서 금 3pm까지');
  await expect(page.getByRole('dialog', { name: '빠른 입력' }).getByText(/마감/)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: '빠른 입력' })).toBeHidden();
  const fri = await nextDow(page, 5);
  const s = await state(page);
  const t = s.todos.find((x) => x.title === '보고서')!;
  expect(t.deadline).toEqual({ kind: 'at', at: `${fri}T15:00:00+09:00[Asia/Seoul]` });
  await expect(page.getByText('보고서')).toBeVisible();
});

test('"토 2pm 치과" stays a todo on Saturday with a 14:00 time block, never an event on its own', async ({ page }) => {
  await freshApp(page, '/inbox');
  await open(page);
  await page.keyboard.type('토 2pm 치과');
  await expect(page.getByRole('radio', { name: '할 일' })).toBeChecked();
  await expect(page.getByRole('button', { name: /14:00–15:00 시간 잡기/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: '일정으로' })).toBeVisible();
  await page.keyboard.press('Enter');
  const sat = await nextDow(page, 6);
  const s = await state(page) as S & { blocks: { todoId: string; start: string }[]; todos: { id: string }[] };
  expect(s.events).toHaveLength(0);
  expect(s.todos[0]).toMatchObject({ title: '치과', when: { kind: 'date', date: sat } });
  expect(s.blocks).toHaveLength(1);
  expect(s.blocks[0]).toMatchObject({ todoId: s.todos[0]!.id, start: `${sat}T14:00:00+09:00[Asia/Seoul]` });
  await expect(page.locator('.toast')).toContainText('예정에 추가하고 14:00에 시간을 잡았습니다');
});

test('turning the time block off keeps the typed time in the title', async ({ page }) => {
  await freshApp(page, '/inbox');
  await open(page);
  await page.keyboard.type('회의 자료 준비 오후 3시');
  await page.getByRole('button', { name: /시간 잡기/ }).click();
  await expect(page.getByRole('button', { name: /시간 잡기/ })).toHaveCount(0);
  await page.getByRole('textbox', { name: '빠른 입력' }).press('Enter');
  const s = await state(page) as S & { blocks: unknown[] };
  expect(s.todos[0]!.title).toBe('회의 자료 준비 오후 3시');
  expect(s.blocks).toHaveLength(0);
});

test('on Today, quick entry says the item goes to 오늘 (not 수신함)', async ({ page }) => {
  await freshApp(page, '/today');
  await open(page);
  await page.keyboard.type('전화하기');
  const dlg = page.getByRole('dialog', { name: '빠른 입력' });
  await expect(dlg.locator('.chip').first()).toHaveText('오늘');
  await expect(dlg).not.toContainText('수신함');
  await page.keyboard.press('Enter');
  await expect(page.locator('.toast')).toContainText('오늘에 추가했습니다');
});

test('/add lands on the list that holds the new item and selects it', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.goto('/add?title=' + encodeURIComponent('오늘 장보기'));
  await page.getByRole('textbox', { name: '빠른 입력' }).press('Enter');
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole('option', { name: '장보기', exact: true })).toHaveAttribute('aria-selected', 'true');
});

test('clicking the highlighted 내일 keeps "내일" in the title and no date', async ({ page }) => {
  await freshApp(page, '/inbox');
  await open(page);
  await page.keyboard.type('내일 전화');
  await page.getByRole('button', { name: '내일 해석 무시' }).click();
  await page.getByRole('textbox', { name: '빠른 입력' }).press('Enter');
  const s = await state(page);
  expect(s.todos[0]).toMatchObject({ title: '내일 전화', when: { kind: 'none' } });
});

test('the 일정으로 chip makes "토 2pm 치과" a Saturday 14:00 event', async ({ page }) => {
  await freshApp(page, '/inbox');
  await open(page);
  await page.keyboard.type('토 2pm 치과');
  await page.getByRole('button', { name: '일정으로' }).click();
  await expect(page.getByRole('radio', { name: '일정' })).toBeChecked();
  await page.getByRole('textbox', { name: '빠른 입력' }).press('Enter');
  const sat = await nextDow(page, 6);
  const s = await state(page);
  expect(s.events.find((e) => e.title === '치과')?.start).toBe(`${sat}T14:00:00+09:00[Asia/Seoul]`);
  expect(s.todos).toHaveLength(0);
  await page.evaluate(() => (window as unknown as { __todo: { store: { flush(): Promise<void> } } }).__todo.store.flush());
  await page.goto('/upcoming');
  await expect(page.locator(`section.up-day[data-date="${sat}"]`)).toContainText('치과');
});

test('/add?title=x&url=https://a.b opens prefilled and saves the link', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.goto('/add?title=x&url=https%3A%2F%2Fa.b');
  const box = page.getByRole('textbox', { name: '빠른 입력' });
  await expect(box).toHaveValue('x');
  await box.press('Enter');
  await expect(page).not.toHaveURL(/\/add/);
  const s = await state(page);
  expect(s.todos[0]).toMatchObject({ title: 'x', links: [{ url: 'https://a.b' }] });
});

test('quick entry on Today defaults When to today; Escape closes without saving', async ({ page }) => {
  await freshApp(page, '/today');
  await open(page);
  await page.keyboard.type('버릴 일');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '빠른 입력' })).toBeHidden();
  expect((await state(page)).todos).toHaveLength(0);
  await open(page);
  await page.keyboard.type('장보기');
  await page.keyboard.press('Enter');
  await expect(page.getByText('장보기')).toBeVisible();
});

test('"#업무" files the to-do in the 업무 area from any list; Tab completes the name', async ({ page }) => {
  await freshApp(page, '/today');
  await seed(page, `a.createArea(store, '업무');`);
  await open(page);
  const dlg = page.getByRole('dialog', { name: '빠른 입력' });
  await page.keyboard.type('주간 보고서 #업');
  await expect(dlg.getByRole('option', { name: /#업무/ })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: '빠른 입력' })).toHaveValue('주간 보고서 #업무 ');
  await page.keyboard.type('내일');
  await expect(page.getByRole('textbox', { name: '빠른 입력' })).toHaveValue('주간 보고서 #업무 내일');
  await expect(dlg.locator('.qe-chips')).toContainText('업무');
  await page.keyboard.press('Enter');
  await expect(dlg).toBeHidden();
  const s = await page.evaluate(() => (window as unknown as { __todo: { store: { replica: { state: { areas: { id: string }[]; todos: { title: string; location: unknown }[] } } } } }).__todo.store.replica.state);
  expect(s.todos[0]).toMatchObject({ title: '주간 보고서', location: { kind: 'area', areaId: s.areas[0]!.id } });
});

const MAIL = 'outlook-mail:00000000ABCD';
const addMail = async (page: Page) => {
  await freshApp(page, '/inbox');
  await page.goto('/add?title=' + encodeURIComponent('안건 정리') + '&url=' + encodeURIComponent(MAIL) + '&linkTitle=' + encodeURIComponent('메일: 회의 안건'));
  await page.getByRole('textbox', { name: '빠른 입력' }).press('Enter');
  await expect(page).not.toHaveURL(/\/add/);
};

test('/add with an outlook-mail url and linkTitle saves a link titled 메일: …', async ({ page }) => {
  await page.addInitScript(() => { (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = { invoke: async () => null }; });
  await addMail(page);
  expect((await state(page)).todos[0]).toMatchObject({ links: [{ url: MAIL, title: '메일: 회의 안건' }] });
  await page.getByText('안건 정리').dblclick();
  const link = page.getByRole('link', { name: '메일: 회의 안건' });
  await expect(link).toHaveAttribute('href', MAIL);
  await expect(link).not.toHaveAttribute('target', /.+/);
});

test('outside the Windows app a mail link is plain text with a hint', async ({ page }) => {
  await addMail(page);
  await page.getByText('안건 정리').dblclick();
  const mail = page.getByText('메일: 회의 안건');
  await expect(mail).toHaveAttribute('title', 'Windows 앱에서만 열립니다');
  await expect(page.getByRole('link', { name: '메일: 회의 안건' })).toHaveCount(0);
});
