import { test, expect, type Page } from '@playwright/test';
import { freshApp } from './helpers';

async function pair(page: Page) {
  await freshApp(page, '/settings');
  await page.getByLabel('관리자 비밀번호').fill('e2e-admin-secret-0123456789');
  await page.getByRole('button', { name: '연결', exact: true }).click();
  await expect(page.getByRole('status', { name: '동기화 상태' })).not.toContainText('이 기기에만');
}
const kakao = (page: Page) => page.getByRole('region', { name: '카카오 톡캘린더' });

test('settings shows kakao as not connected and not configured', async ({ page }) => {
  await pair(page);
  await expect(kakao(page)).toContainText('연결 안 됨');
  await expect(kakao(page).getByRole('button', { name: '카카오 계정 연결' })).toBeDisabled();
  await expect(kakao(page)).toContainText('서버에 KAKAO_CLIENT_ID를 설정하면 연결할 수 있습니다');
});

test('an iCal address that is not https or webcal is refused with a message', async ({ page }) => {
  await pair(page);
  await kakao(page).getByLabel('iCal 주소').fill('http://example.com/cal.ics');
  await kakao(page).getByRole('button', { name: 'iCal 주소로 연결' }).click();
  await expect(kakao(page).getByRole('alert')).toContainText('iCal 주소');
  await expect(kakao(page)).toContainText('연결 안 됨');
});
