import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir:'./tests/security',workers:1,fullyParallel:false,timeout:60000,
  use:{baseURL:'http://127.0.0.1:3101',channel:'msedge',headless:true},
  webServer:process.env.BROWSER_TEST_SERVER_EXTERNAL?undefined:{command:'node tests/fixtures/security-server.mjs',url:'http://127.0.0.1:3101/api/public/quotes/b46ffadc-f332-4f50-a28f-003000000001',timeout:180000,reuseExistingServer:!process.env.CI},
});
