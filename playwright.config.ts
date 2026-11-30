import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/e2e', fullyParallel: false, workers: 1, timeout: 60000,
  use: { baseURL: 'http://127.0.0.1:3000', channel: 'msedge', headless: true, viewport: { width: 1440, height: 1000 } },
  webServer: process.env.BROWSER_TEST_SERVER_EXTERNAL ? undefined : { command: 'node node_modules/next/dist/bin/next start --hostname 127.0.0.1', url: 'http://127.0.0.1:3000/demo', reuseExistingServer: !process.env.CI, timeout: 180000 },
});
