// @ts-check
const { defineConfig, devices } = require('@playwright/test');

/* The app is one HTML file, opened straight from disk (no web server needed).
   "chrome" runs everywhere; the two Safari projects use WebKit, the engine Safari uses on iPhone and iPad. */
module.exports = defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['list'], ['html', { open: 'never' }]] : [['list']],
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure', locale: 'en-GB', timezoneId: 'Europe/London' },
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], viewport: { width: 1180, height: 820 } } },
    { name: 'ipad-safari', use: { ...devices['iPad (gen 7)'] } },
    { name: 'iphone-safari', use: { ...devices['iPhone 13'] }, testIgnore: /unit|ink|liveupdate/ },
  ],
});
