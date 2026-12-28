import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// `npm run e2e` builds first (see package.json), then Playwright starts two servers from that build.
// They run `node server/index.ts` rather than `npm start`: `npm start` forces NODE_ENV=production, which
// switches off the test-only overrides (PL_DUEL_* timers, PL_FAKE_NOW). LOG_LEVEL is unset because an
// ambient non-pino value (e.g. "debug" from another tool) stops the server booting.
const utcToday = new Date().toISOString().slice(0, 10);
const db = (name: string) => join(tmpdir(), `pocket-e2e-${name}.db`);
const server = (name: string, port: number, env: Record<string, string>, ready = '/pocket/api/season') => ({
  command: `rm -f ${db(name)}* && env -u LOG_LEVEL NODE_ENV=test PORT=${port} HOST=127.0.0.1 DB_FILE=${db(name)} PL_SEASON_START=${utcToday} ${Object.entries(env).map(([k, v]) => `${k}=${v}`).join(' ')} node --disable-warning=ExperimentalWarning server/index.ts`,
  url: `http://127.0.0.1:${port}${ready}`,
  reuseExistingServer: false,
  timeout: 30_000,
});

// Headless Chromium has no WebGL unless asked for the real GPU, and Love All turns down software rendering.
const webgl = process.platform === 'darwin' ? ['--use-angle=metal', '--ignore-gpu-blocklist'] : ['--use-gl=egl', '--ignore-gpu-blocklist'];

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 8_000 },
  workers: 2,
  retries: 0,
  reporter: [['list']],
  use: { viewport: { width: 390, height: 844 }, serviceWorkers: 'block', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, launchOptions: { args: webgl } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 390, height: 844 } } },
  ],
  webServer: [
    // Daily and duel tests: the real phase lengths, except a shorter reveal so a round does not drag.
    server('main', 8841, {
      PL_DUEL_REVEAL_MS: '1500', PL_DUEL_BREAK_MS: '1500',
      SEED_USER: 'Host', SEED_RECOVERY_CODE: 'host-code-1234',
    }),
    // The timeout test: short bid and prove phases, honoured only outside production.
    server('short', 8842, { PL_DUEL_BID_MS: '6000', PL_DUEL_PROVE_MS: '4000', PL_DUEL_BREAK_MS: '1500', PL_DUEL_REVEAL_MS: '1500' }),
    // Last Call: production timing (4 s letters, 250 ms grace); there is no knob to shorten it.
    server('lastcall', 8843, {}, '/lastcall/api/health'),
  ],
});
