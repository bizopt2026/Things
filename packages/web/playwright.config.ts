import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 20_000,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5173', trace: 'off', launchOptions: { executablePath: '/opt/pw-browsers/chromium' } },
  webServer: { command: 'npx vite --port 5173 --strictPort --bypass-lock', port: 5173, reuseExistingServer: true },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' }, testIgnore: /mobile/ },
    { name: 'mobile', use: { ...devices['iPhone 13'], browserName: 'chromium', locale: 'ko-KR', timezoneId: 'Asia/Seoul' }, testMatch: /mobile/ },
  ],
});
