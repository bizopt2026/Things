import { test, expect, type Page } from '@playwright/test';
import { freshApp, openSetting } from './helpers';

/** Saves the in-page store before a full page load, so seeded data survives it. */
const goto = async (page: Page, path: string) => { await page.evaluate(() => (window as any).__todo.store.flush()); await page.goto(path); };
const textOf = (href: string | null) => new URL(href!).searchParams.get('text');

test('finishing a 업무 to-do offers 솔박스에 기록 with the text filled in; personal to-dos do not', async ({ page }) => {
  await freshApp(page, '/settings');
  const ids = await page.evaluate(() => {
    const { store, actions: A } = (window as any).__todo;
    const work = A.createArea(store, '업무'); const home = A.createArea(store, '개인');
    const pid = A.createProject(store, { title: '한빛병원 제안', areaId: work });
    A.createTodo(store, { title: '견적서 보내기', notes: '김과장 메일로', location: { kind: 'project', projectId: pid } });
    A.createTodo(store, { title: '장보기', location: { kind: 'area', areaId: home } });
    return { work, home, pid };
  });
  const section = page.getByRole('region', { name: '솔박스' });
  await openSetting(page, '솔박스');
  await section.getByLabel('솔박스 주소').fill('https://solbox.corp:8443/');
  await expect(section.getByText('“업무” 영역과 그 안 프로젝트의 할 일이 대상입니다.')).toBeVisible();
  await section.getByRole('button', { name: '저장' }).click();
  await expect(section.getByLabel('솔박스 주소')).toHaveValue('https://solbox.corp:8443');

  await goto(page, `/project/${ids.pid}`);
  await page.getByRole('checkbox', { name: '견적서 보내기 완료' }).click();
  const link = page.locator('.toast').getByRole('link', { name: '솔박스에 기록' });
  await expect(link).toBeVisible();
  const href = await link.getAttribute('href');
  expect(href).toMatch(/^https:\/\/solbox\.corp:8443\/activities\/new\?text=/);
  expect(textOf(href)).toMatch(/^견적서 보내기\n프로젝트: 한빛병원 제안\n완료: \d{4}-\d{2}-\d{2}\n\n김과장 메일로$/);
  await expect(link).toHaveAttribute('target', '_blank');

  // The finished to-do's card in 완료 기록 keeps the link for later.
  await goto(page, '/logbook');
  await page.getByText('견적서 보내기').dblclick();
  await expect(page.getByRole('group', { name: '할 일 편집' }).getByRole('link', { name: '솔박스에 기록' })).toHaveAttribute('href', href!);
  await page.keyboard.press('Escape');

  await goto(page, `/area/${ids.home}`);
  await page.getByRole('checkbox', { name: '장보기 완료' }).click();
  await expect(page.locator('.toast')).toContainText('완료했습니다');
  await expect(page.locator('.toast').getByRole('link')).toHaveCount(0);
});

test('without a SolBox address nothing is offered', async ({ page }) => {
  await freshApp(page, '/inbox');
  const area = await page.evaluate(() => {
    const { store, actions: A } = (window as any).__todo;
    const work = A.createArea(store, '업무'); A.createTodo(store, { title: '회의록 정리', location: { kind: 'area', areaId: work } }); return work;
  });
  await goto(page, `/area/${area}`);
  await page.getByRole('checkbox', { name: '회의록 정리 완료' }).click();
  await expect(page.locator('.toast')).toContainText('완료했습니다');
  await expect(page.locator('.toast').getByRole('link')).toHaveCount(0);
});
