import { defineConfig } from '@playwright/test';

const baseURL = process.env.GOULASH_BASE_URL || 'http://127.0.0.1:18084';

export default defineConfig({
  testDir: './tests',
  use: {
    baseURL,
    browserName: 'chromium',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
    locale: 'ru-RU',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
});
