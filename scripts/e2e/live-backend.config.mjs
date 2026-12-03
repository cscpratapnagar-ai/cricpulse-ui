import { defineConfig } from '@playwright/test';

if (!process.env.CRICPULSE_BASE_URL) {
  throw new Error('CRICPULSE_BASE_URL is required for live backend certification');
}

export default defineConfig({
  testDir: '.',
  testMatch: 'live-backend.spec.mjs',
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  timeout: 12 * 60 * 1000,
  reporter: 'list',
  use: {
    baseURL: process.env.CRICPULSE_BASE_URL,
    browserName: 'chromium',
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
