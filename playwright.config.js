import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3100',
    headless: true,
    acceptDownloads: true,
    browserName: 'chromium'
  },
  webServer: {
    command: 'node server/index.js',
    url: 'http://127.0.0.1:3100/api/health',
    reuseExistingServer: false,
    timeout: 30000,
    env: {
      PORT: '3100',
      JWT_SECRET: 'e2e-secret',
      ROOM_CREATE_LIMIT: '1000',
      TURN_CREDENTIAL_LIMIT: '1000'
    }
  }
});
