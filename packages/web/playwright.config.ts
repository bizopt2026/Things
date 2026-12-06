import { defineConfig, devices } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** e2e runs against: Vite dev (5173, proxies /api to the sync server on 8799) and the production build served by the sync server (4173). */
export const E2E_ADMIN_SECRET = 'e2e-admin-secret-0123456789';
const desktop = { viewport: { width: 1280, height: 800 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' };

export default defineConfig({
  testDir: 'e2e',
  timeout: 20_000,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5173', trace: 'off', launchOptions: { executablePath: '/opt/pw-browsers/chromium' } },
  webServer: [
    { command: 'npx vite --port 5173 --strictPort --bypass-lock', port: 5173, reuseExistingServer: true },
    {
      command: 'npm start -w @todo/server', cwd: '../..', port: 8799, reuseExistingServer: true,
      env: { ADMIN_SECRET: E2E_ADMIN_SECRET, PORT: '8799', DATA_DIR: join(tmpdir(), `todo-e2e-${Date.now()}`) },
    },
    {
      // Production shape: the sync server serves the built web app (WEB_DIR) — PWA, offline and two-device tests run here.
      command: 'npx vite build --logLevel warn && cd ../.. && npm start -w @todo/server', port: 4173, reuseExistingServer: true, timeout: 180_000,
      env: { ADMIN_SECRET: E2E_ADMIN_SECRET, PORT: '4173', WEB_DIR: join(process.cwd(), 'dist'), DATA_DIR: join(tmpdir(), `todo-e2e-prod-${Date.now()}`) },
    },
  ],
  projects: [
    { name: 'desktop', use: desktop, testIgnore: /mobile|preview/ },
    { name: 'mobile', use: { ...devices['iPhone 13'], browserName: 'chromium', locale: 'ko-KR', timezoneId: 'Asia/Seoul' }, testMatch: /mobile/ },
    { name: 'preview', use: { ...desktop, baseURL: 'http://localhost:4173' }, testMatch: /preview/ },
  ],
});
