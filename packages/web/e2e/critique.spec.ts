import { Temporal } from '@js-temporal/polyfill';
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
  await expect(page.getByRole('option').filter({ hasText: '시각만' }).getByLabel(/마감 오늘 15:00/)).toBeVisible();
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

test.describe('Today page', () => {
  test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date('2026-12-16T10:20:00+09:00')); });

  test('the header shows the date, and + 일정 opens the event editor', async ({ page }) => {
    await freshApp(page, '/today');
    await expect(page.locator('.page-head')).toContainText('12월 16일 수요일');
    await page.getByRole('button', { name: '새 일정' }).click();
    await expect(page.getByRole('dialog', { name: /일정/ })).toBeVisible();
  });

  test('overdue to-dos are grouped first under 기한 지남, marked 지남', async ({ page }) => {
    await freshApp(page, '/today');
    await seed(page, `a.createTodo(store, { title: '먼저 할 일', when: { kind: 'date', date: '2026-12-16', evening: false } });
      a.createTodo(store, { title: '늦은 일', when: { kind: 'date', date: '2026-12-16', evening: false }, deadline: { kind: 'date', date: '2026-12-14' } });`);
    const first = page.locator('main section[data-section]').first();
    await expect(first).toContainText('기한 지남');
    await expect(first).toContainText('늦은 일');
    await expect(first).not.toContainText('먼저 할 일');
    await expect(page.getByRole('option').filter({ hasText: '늦은 일' }).getByLabel(/마감 .*지남/)).toBeVisible();
  });

  test('a to-do with a time block shows its start time on the row', async ({ page }) => {
    await freshApp(page, '/today');
    await seed(page, `const id = a.createTodo(store, { title: '집중 작업', when: { kind: 'date', date: '2026-12-16', evening: false } });
      a.addBlock(store, id, '2026-12-16T14:00:00+09:00[Asia/Seoul]');`);
    await expect(page.getByRole('option').filter({ hasText: '집중 작업' }).getByLabel('시간 블록 14:00')).toBeVisible();
  });

  test('an empty Today says how to add something', async ({ page }) => {
    await freshApp(page, '/today');
    await expect(page.locator('main .empty')).toContainText('Alt+N');
  });
});

test.describe('Upcoming', () => {
  test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date('2026-12-16T10:20:00+09:00')); });

  test('empty days stay left-aligned in the day column (not the centred empty-state style)', async ({ page }) => {
    await freshApp(page, '/upcoming');
    const day = page.locator('section.up-day').first();
    await expect(day).toBeVisible();
    expect(await day.evaluate((el) => getComputedStyle(el).textAlign)).not.toBe('center');
    expect(parseFloat(await day.evaluate((el) => getComputedStyle(el).marginTop))).toBeLessThan(40);
  });

  test('a time block row opens its to-do', async ({ page }) => {
    await freshApp(page, '/upcoming');
    await seed(page, `const id = a.createTodo(store, { title: '내일 집중', when: { kind: 'date', date: '2026-12-17', evening: false } });
      a.addBlock(store, id, '2026-12-17T09:00:00+09:00[Asia/Seoul]');`);
    await page.locator('.up-item.block').click();
    await expect(page.getByRole('group', { name: '할 일 편집' })).toBeVisible();
    await expect(page.getByLabel('할 일 제목')).toHaveValue('내일 집중');
  });

  test('a deadline under its own day says 마감 instead of repeating the day', async ({ page }) => {
    await freshApp(page, '/upcoming');
    await seed(page, `a.createTodo(store, { title: '금 제출', deadline: { kind: 'date', date: '2026-12-18' } });`);
    const row = page.getByRole('option').filter({ hasText: '금 제출' });
    await expect(row.getByLabel('마감 이날')).toBeVisible();
  });
});

test('week: the to-dos to drag sit beside the grid, visible without scrolling', async ({ page }) => {
  await freshApp(page, '/week');
  await seed(page, `const d = new Date(); const today = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
    a.createTodo(store, { title: '끌어다 놓을 일', when: { kind: 'date', date: today, evening: false } });`);
  const box = (await page.getByRole('option').filter({ hasText: '끌어다 놓을 일' }).boundingBox())!;
  expect(box.y + box.height).toBeLessThan(800);
});

test('an info toast offers no undo, even with earlier history', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '하나' });`);
  await page.waitForTimeout(400);
  await seed(page, `a.createTodo(store, { title: '둘' });`);
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => (window as any).__todo.store.canUndo)).toBe(true);
  await page.keyboard.press('Control+z');
  const toast = page.locator('.toast');
  await expect(toast).toContainText('되돌렸습니다');
  await page.waitForTimeout(300);
  expect(await toast.locator('button', { hasText: '실행 취소' }).count()).toBe(0); // checked now: the toast itself goes away after 4s
});

test('the action that just ran offers its own undo', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '지울 일' });`);
  await page.getByText('지울 일').click();
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: '실행 취소' }).click();
  await expect(page.getByText('지울 일')).toBeVisible();
});

test('blank new to-dos left behind (e.g. the app was closed) are cleared on the next start', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '' }); a.createTodo(store, { title: '진짜 할 일' }); await store.flush();`);
  await page.reload();
  await page.waitForFunction(() => (window as any).__todo);
  await expect(page.getByText('진짜 할 일')).toBeVisible();
  await expect(page.locator('li[data-todo-id]')).toHaveCount(1);
});

test('새 프로젝트 opens with its name field focused; an untitled empty project is discarded on leaving', async ({ page }) => {
  await freshApp(page, '/inbox');
  await page.getByRole('button', { name: '새 프로젝트' }).click();
  await expect(page.getByLabel('프로젝트 이름')).toBeFocused();
  await page.getByRole('link', { name: /수신함/ }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__todo.store.replica.state.projects.filter((p: any) => !p.trashedAt && p.status === 'open').length)).toBe(0);
});

test.describe('scheduling sheets', () => {
  test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date('2026-12-16T09:50:00+09:00')); });
  const z = (hm: string) => `2026-12-16T${hm}:00+09:00[Asia/Seoul]`;

  test('시간 잡기 proposes the first free slot and lists the day; an overlapping time is called out', async ({ page }) => {
    await freshApp(page, '/today');
    await seed(page, `a.createEvent(store, { title: '회의', start: '${z('10:00')}', end: '${z('11:00')}', allDay: false, notes: '', alertMinutes: null, outlookBusy: 'auto' });
      a.createTodo(store, { title: '보고서', when: { kind: 'date', date: '2026-12-16', evening: false } });`);
    await page.getByText('보고서').click();
    await page.keyboard.press('b');
    const sheet = page.getByRole('dialog', { name: '시간 잡기' });
    await expect(sheet.getByLabel('시작')).toHaveValue('11:00');
    await expect(sheet).toContainText('10:00–11:00 회의');
    await sheet.getByLabel('시작').fill('10:30');
    await expect(sheet.getByRole('note')).toContainText('회의');
  });

  test('the event editor shows the essentials; the rest is under 더 보기', async ({ page }) => {
    await freshApp(page, '/today');
    await page.getByRole('button', { name: '새 일정' }).click();
    const sheet = page.getByRole('dialog', { name: '일정 편집' });
    await expect(sheet.getByLabel('장소')).toHaveCount(0);
    await sheet.getByRole('button', { name: '더 보기' }).click();
    await expect(sheet.getByLabel('장소')).toBeVisible();
    await expect(sheet.getByLabel('Outlook에 바쁨 표시')).toContainText('업무 시간에만');
  });

  test('a focused time block moves by 15 minutes with the arrow keys', async ({ page }) => {
    await freshApp(page, '/today');
    await seed(page, `const id = a.createTodo(store, { title: '집중', when: { kind: 'date', date: '2026-12-16', evening: false } }); a.addBlock(store, id, '${z('14:00')}');`);
    await page.locator('.tl-item.block').focus();
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => page.evaluate(() => (window as any).__todo.store.replica.state.blocks[0].start)).toBe(z('14:15'));
    await page.keyboard.press('Shift+ArrowDown');
    await expect.poll(() => page.evaluate(() => (window as any).__todo.store.replica.state.blocks[0].end)).toBe(z('15:30'));
  });
});

test.describe('settings', () => {
  test('before sync is set up, 알림 and Outlook are shown with what to do first', async ({ page }) => {
    await freshApp(page, '/settings');
    await expect(page.getByRole('region', { name: '알림' })).toContainText('동기화를 먼저 연결');
    await expect(page.getByRole('region', { name: 'Outlook' })).toContainText('동기화를 먼저 연결');
  });

  test('the sidebar sync mark speaks Korean', async ({ page }) => {
    await freshApp(page, '/inbox');
    await expect(page.getByRole('link', { name: /설정/ }).locator('.sync-dot')).toHaveAttribute('aria-label', '동기화: 이 기기에만 저장됨');
  });

  test('settings offers the shortcut list on a computer', async ({ page }) => {
    await freshApp(page, '/settings');
    await page.getByRole('button', { name: '단축키 보기' }).click();
    await expect(page.getByRole('dialog', { name: '단축키' })).toBeVisible();
  });
});

test.describe('quick entry', () => {
  test('has 취소 and 추가 buttons; 추가 saves', async ({ page }) => {
    await freshApp(page, '/inbox');
    await page.keyboard.press('Alt+N');
    const qe = page.getByRole('dialog', { name: '빠른 입력' });
    await qe.getByRole('textbox', { name: '빠른 입력' }).fill('버튼으로 저장');
    await expect(qe.getByRole('textbox', { name: '빠른 입력' })).toHaveAttribute('enterkeyhint', 'done');
    await qe.getByRole('button', { name: '추가' }).click();
    await expect(qe).toBeHidden();
    await expect(page.getByText('버튼으로 저장')).toBeVisible();
    await page.keyboard.press('Alt+N');
    await page.getByRole('textbox', { name: '빠른 입력' }).fill('취소할 것');
    await page.getByRole('dialog', { name: '빠른 입력' }).getByRole('button', { name: '취소' }).click();
    await expect(page.getByRole('dialog', { name: '빠른 입력' })).toBeHidden();
    await expect(page.getByText('취소할 것')).toHaveCount(0);
  });

  test('매주 금 shows and saves a weekly repeat', async ({ page }) => {
    await freshApp(page, '/inbox');
    await page.keyboard.press('Alt+N');
    const qe = page.getByRole('dialog', { name: '빠른 입력' });
    await qe.getByRole('textbox', { name: '빠른 입력' }).fill('주간 보고 매주 금');
    await expect(qe.locator('.qe-chips')).toContainText('매주 금');
    await page.keyboard.press('Enter');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const repeat = await page.evaluate(() => (window as any).__todo.store.replica.state.todos.find((t: { title: string }) => t.title === '주간 보고')?.repeat);
    expect(repeat).toMatchObject({ freq: 'weekly', weekdays: [5] });
  });
});

test('the logbook is grouped by completion day, with counts', async ({ page }) => {
  await freshApp(page, '/inbox');
  const day = (n: number) => Temporal.Now.plainDateISO('Asia/Seoul').subtract({ days: n }).toString();
  await seed(page, `
    const mk = (title, d) => { const id = a.createTodo(store, { title }); a.updateTodo(store, id, { status: 'done', completedAt: d + 'T09:00:00+09:00[Asia/Seoul]' }); };
    mk('오늘 한 일 1', '${day(0)}'); mk('오늘 한 일 2', '${day(0)}'); mk('어제 한 일', '${day(1)}'); mk('예전 일', '${day(5)}');`);
  await page.locator('.sidebar').getByRole('link', { name: '완료 기록' }).click();
  const titles = page.locator('main .section-title');
  await expect(titles.nth(0)).toHaveText(/오늘\s*2/);
  await expect(titles.nth(1)).toHaveText(/어제\s*1/);
  await expect(titles.nth(2)).toHaveText(/\d+월 \d+일 .요일\s*1/);
});

test('rows are a listbox: selection is announced and follows focus', async ({ page }) => {
  await freshApp(page, '/inbox');
  await seed(page, `a.createTodo(store, { title: '첫째' }); a.createTodo(store, { title: '둘째' });`);
  const list = page.getByRole('listbox').first();
  await expect(list).toBeVisible();
  const first = list.getByRole('option').first();
  await first.focus();
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  const second = list.getByRole('option').nth(1);
  await expect(second).toHaveAttribute('aria-selected', 'true');
  await expect(second).toBeFocused();
  await expect(first).toHaveAttribute('aria-selected', 'false');
});
