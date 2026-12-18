import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { startOf, step, utcToday, type Tap } from '../shared/pocket.ts';
import { dailyBoard, dailyRoute, example, lex, pack, packPresent, SKIP_REASON } from './pack.ts';

const BASE = 'http://127.0.0.1:8841/pocket';

test.skip(!packPresent, SKIP_REASON);

/** Fresh context state: tutorial marked as seen (except where a test wants it), no service worker. */
async function fresh(page: Page, { tutorialSeen = true } = {}) {
  await page.addInitScript((seen) => {
    if (seen && !sessionStorage.getItem('pl.e2e.init')) {
      localStorage.setItem('pocket.tutorialSeen', '1');
      sessionStorage.setItem('pl.e2e.init', '1');
    }
  }, tutorialSeen);
  page.on('pageerror', (e) => {
    throw new Error(`page error: ${e.message}`);
  });
}

const tile = (page: Page, t: Tap) => page.locator('.pl-tile').nth(t.row * 4 + t.col);
const faces = (page: Page) => page.locator('.pl-face').allInnerTexts().then((a) => a.join(''));
const swaps = (page: Page) => page.locator('.pl-count b').innerText();
async function play(page: Page, route: Tap[]) {
  for (const t of route) await tile(page, t).click();
}
const rowsOf = (words: string[]) => words.join('');

async function seasonDay(page: Page, base = BASE) {
  return (await (await page.request.get(`${base}/api/season`)).json()) as { day: number; today: string; start: string };
}

test.describe('tutorial and example', () => {
  test('the bakery tutorial, tapped through to the win', async ({ page }) => {
    await fresh(page, { tutorialSeen: false });
    await page.goto(`${BASE}/`); // not seen yet: Today sends a new player to the tutorial
    await expect(page).toHaveURL(/\/pocket\/learn$/);
    await expect(page.locator('.pl-theme-name')).toBeVisible();
    const solution = example('tutorial').solution;
    // Only the coached tile answers at first.
    const first = solution[0];
    const other = solution[0].row === 0 && solution[0].col === 1 ? { row: 1, col: 1 } : { row: 0, col: 1 };
    await expect(tile(page, first)).toHaveClass(/coach/);
    await tile(page, other).click({ force: true });
    await expect(page.locator('.pl-count b')).toHaveText('0');
    for (const t of solution) await tile(page, t).click();
    await expect(page.locator('.pl-win-line')).toHaveText(`You made all three fit in ${solution.length} swaps.`);
    await expect(page.locator('.pl-row.fits')).toHaveCount(3);
    // Winning marks the tutorial as seen: Today now opens the daily.
    await page.goto(`${BASE}/`);
    await expect(page.locator('.pl-chip.day')).toContainText('Day');
  });

  test('the animals example takes four swaps and refuses CAFL', async ({ page }) => {
    await fresh(page);
    await page.goto(`${BASE}/example/animals`);
    const ex = example('animals-demo');
    expect(ex.solution).toHaveLength(4);
    // Find, along the stored solution, a tap that would make CAFL, and try it where it is possible.
    let state = startOf(ex);
    let tried = false;
    for (const m of ex.solution) {
      for (let r = 0; r < 3 && !tried; r++) for (let c = 0; c < 4 && !tried; c++) {
        const x = step(state, r, c, lex);
        if (!x.ok && x.reason === 'not-a-word' && x.candidate === 'CAFL') {
          const before = await faces(page);
          await tile(page, { row: r, col: c }).click();
          await expect(page.locator('.pl-reason')).toHaveText('CAFL isn\'t in the play dictionary');
          await expect(tile(page, { row: r, col: c }).locator('.pl-face')).toHaveClass(/shake/);
          expect(await faces(page)).toBe(before);
          tried = true;
        }
      }
      await tile(page, m).click();
      const x = step(state, m.row, m.col, lex);
      if (x.ok) state = x.state;
    }
    expect(tried, 'the animals board never offers a tap that makes CAFL').toBe(true);
    await expect(page.locator('.pl-win-line')).toContainText('Solved in 4');
  });

  test('keyboard only: the tutorial is playable without a pointer', async ({ page }) => {
    await fresh(page, { tutorialSeen: false });
    await page.goto(`${BASE}/learn`);
    await expect(page.locator('.pl-tile').first()).toBeVisible();
    const solution = example('tutorial').solution;
    // Tab until a tile has focus (the coached tile is the one tab stop on the board).
    for (let i = 0; i < 20 && !(await page.evaluate(() => document.activeElement?.classList.contains('pl-tile'))); i++) await page.keyboard.press('Tab');
    const at = async () => {
      const label = (await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) ?? '';
      const m = /Row (\d+), letter (\d+)/.exec(label);
      expect(m, `a tile has focus (${label})`).not.toBeNull();
      return { row: Number(m![1]) - 1, col: Number(m![2]) - 1 };
    };
    for (const t of solution) {
      let cur = await at();
      while (cur.row !== t.row) await page.keyboard.press(cur.row < t.row ? 'ArrowDown' : 'ArrowUp'), (cur = await at());
      while (cur.col !== t.col) await page.keyboard.press(cur.col < t.col ? 'ArrowRight' : 'ArrowLeft'), (cur = await at());
      await page.keyboard.press('Enter');
    }
    await expect(page.locator('.pl-win-line')).toContainText('You made all three fit');
  });
});

test.describe('the daily', () => {
  test('a reload after move two restores the board', async ({ page }) => {
    await fresh(page);
    await page.goto(`${BASE}/`);
    await page.waitForSelector('.pl-tile');
    const { day } = await seasonDay(page);
    const route = dailyRoute(day);
    expect(await faces(page)).toBe(rowsOf(dailyBoard(day).words));
    await tile(page, route[0]).click();
    await tile(page, route[1]).click();
    await expect(page.locator('.pl-count b')).toHaveText('2');
    const before = await faces(page);
    const pocket = await page.locator('.pl-pocket-letter').innerText();
    await page.reload();
    await page.waitForSelector('.pl-tile');
    expect(await faces(page)).toBe(before);
    await expect(page.locator('.pl-pocket-letter')).toHaveText(pocket);
    await expect(page.locator('.pl-count b')).toHaveText('2');
    // ...and it plays on to the end from there.
    await play(page, route.slice(2));
    await expect(page.locator('.pl-result')).toBeVisible();
  });

  test('a replay after the finish does not count a second completion', async ({ page }) => {
    await fresh(page);
    await page.goto(`${BASE}/`);
    await page.waitForSelector('.pl-tile');
    const { day } = await seasonDay(page);
    const route = dailyRoute(day);
    await play(page, route);
    await expect(page.locator('.pl-result')).toBeVisible();
    const stats = () => page.evaluate(() => JSON.parse(localStorage.getItem('pocket.stats.v1') ?? '{}'));
    const first = await stats();
    expect(Object.keys(first.completed)).toHaveLength(1);
    expect(first.streak.current).toBe(1);
    await page.getByRole('button', { name: 'Play again' }).click();
    await expect(page.locator('.pl-chip.practice')).toBeVisible();
    await play(page, route);
    await expect(page.locator('.pl-result .pl-badge', { hasText: 'Practice' })).toBeVisible();
    expect(await stats()).toEqual(first);
    // A reload after the finish still shows one completion.
    await page.reload();
    expect(Object.keys((await stats()).completed)).toHaveLength(1);
  });

  test('solo assistance: undo marks the result "Used help"', async ({ page }) => {
    await fresh(page);
    await page.goto(`${BASE}/`);
    await page.waitForSelector('.pl-tile');
    const { day } = await seasonDay(page);
    const route = dailyRoute(day);
    await tile(page, route[0]).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.pl-count b')).toHaveText('0');
    await play(page, route);
    await expect(page.locator('.pl-result .pl-badge', { hasText: 'Used help' })).toBeVisible();
  });
});

for (const width of [320, 390, 430]) {
  test(`${width}px portrait: tiles are at least 44px and the page does not scroll sideways`, async ({ page }) => {
    await fresh(page);
    await page.setViewportSize({ width, height: 844 });
    for (const path of ['/', '/learn', '/duel', '/help']) {
      await page.goto(`${BASE}${path}`);
      await page.waitForSelector('.pl main');
      await page.waitForTimeout(300);
      const m = await page.evaluate(() => ({
        over: document.documentElement.scrollWidth - innerWidth,
        small: [...document.querySelectorAll<HTMLElement>('.pl-tile, .pl main button')]
          .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 43.5 || (e.classList.contains('pl-tile') && r.width < 43.5)); })
          .map((e) => `${e.className}:${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`),
      }));
      expect(m.over, `${path} overflows sideways`).toBeLessThanOrEqual(0);
      expect(m.small, `${path} has controls under 44px`).toEqual([]);
    }
  });
}

test.describe('UTC rollover', () => {
  let proc: ChildProcess | null = null;
  let dir = '';
  test.afterEach(() => {
    proc?.kill();
    proc = null;
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  test('an attempt started before midnight stays bound to its day, and the next day shows the new board', async ({ page }) => {
    test.setTimeout(120_000);
    const PORT = 8843;
    const base = `http://127.0.0.1:${PORT}/pocket`;
    // The server believes it is 14 s before midnight UTC and the clock runs on from there; the page clock matches.
    const midnight = (Math.floor(Date.now() / 86_400_000) + 1) * 86_400_000;
    const fakeStart = midnight - 14_000;
    dir = mkdtempSync(join(tmpdir(), 'pocket-e2e-roll-'));
    const { LOG_LEVEL: _l, ...env } = process.env;
    proc = spawn('node', ['--disable-warning=ExperimentalWarning', 'server/index.ts'], {
      env: { ...env, NODE_ENV: 'test', PORT: String(PORT), HOST: '127.0.0.1', DB_FILE: join(dir, 'roll.db'), PL_SEASON_START: utcToday(fakeStart), PL_FAKE_NOW: String(fakeStart) },
      stdio: 'ignore',
    });
    const bootedAt = Date.now();
    await expect.poll(async () => (await page.request.get(`${base}/api/season`).catch(() => null))?.ok() ?? false, { timeout: 20_000 }).toBe(true);
    const fakeNow = fakeStart + (Date.now() - bootedAt);
    expect(utcToday(fakeNow)).toBe(utcToday(fakeStart)); // still before midnight when the page opens

    await fresh(page);
    await page.clock.install({ time: new Date(fakeNow) });
    await page.goto(`${base}/`);
    await page.waitForSelector('.pl-tile');
    await expect(page.locator('.pl-chip.day')).toHaveText('Day 1');
    const route = dailyRoute(1);
    expect(await faces(page)).toBe(rowsOf(dailyBoard(1).words));
    await tile(page, route[0]).click();
    await tile(page, route[1]).click();
    await expect(page.locator('.pl-count b')).toHaveText('2');

    // Cross midnight on the server without a restart.
    await expect.poll(async () => (await seasonDay(page, base)).day, { timeout: 40_000, intervals: [500] }).toBe(2);

    // The attempt that began on day 1 is still day 1's board, with its two swaps.
    await page.reload();
    await expect(page.locator('.pl-banner')).toContainText("You're finishing");
    await expect(page.locator('.pl-chip.day')).toHaveText('Day 1');
    await expect(page.locator('.pl-count b')).toHaveText('2');
    expect(await faces(page)).not.toBe(rowsOf(dailyBoard(1).words)); // two swaps in, not a fresh board

    // Choosing today's board shows the new day, untouched.
    await page.getByRole('button', { name: "Go to today's board" }).click();
    await expect(page.locator('.pl-chip.day')).toHaveText('Day 2');
    await expect(page.locator('.pl-count b')).toHaveText('0');
    expect(await faces(page)).toBe(rowsOf(dailyBoard(2).words));
    expect(pack).not.toBeNull();
  });
});
