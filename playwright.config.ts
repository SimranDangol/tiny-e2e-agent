import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

const windowsChrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const launchOptions = existsSync(windowsChrome)
  ? { executablePath: windowsChrome }
  : undefined;

export default defineConfig({
  testDir: './tests',
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    browserName: 'chromium',
    headless: true,
    launchOptions,
    trace: 'retain-on-failure'
  },
  webServer: {
    command: 'npm run demo',
    url: 'http://127.0.0.1:4173',
    timeout: 120_000,
    reuseExistingServer: !process.env.CI
  }
});
