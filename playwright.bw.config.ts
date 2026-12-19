import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Bellwether's browser tests on their own port, so they can run beside another worktree's e2e.
// `npm run e2e` runs the same spec through playwright.config.ts as part of the full suite.
const PORT = 8851;
const db = join(tmpdir(), 'bellwether-e2e.db');
process.env.BW_E2E_ORIGIN = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: 'e2e',
  testMatch: 'bellwether.spec.ts',
  timeout: 90_000,
  expect: { timeout: 8_000 },
  workers: 2,
  reporter: [['list']],
  use: { viewport: { width: 390, height: 844 }, serviceWorkers: 'block', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 390, height: 844 } } },
    { name: 'android-chrome', use: { ...devices['Pixel 7'] } },
    { name: 'iphone-safari', use: { ...devices['iPhone 14'] } },
  ],
  webServer: {
    command: `rm -f ${db}* && env -u LOG_LEVEL NODE_ENV=test PORT=${PORT} HOST=127.0.0.1 DB_FILE=${db} node --disable-warning=ExperimentalWarning server/index.ts`,
    url: `http://127.0.0.1:${PORT}/bellwether/api/health`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
