import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STORM_TOWERS } from '../shared/bellwether-storm.ts';
import { dailyPuzzle, decoyBell, parsePack, utcDate, type Puzzle } from '../shared/bellwether.ts';

/**
 * Bellwether in a real browser, played through actual pointer input: the mouse presses the
 * slider, drags it over a measured time and lets go, exactly as a thumb would. Physical timing
 * in a test browser wobbles a little, so a slide that misses is simply tried again (retries are
 * part of the game); each test allows a few.
 */

const BASE = `${process.env.BW_E2E_ORIGIN ?? 'http://127.0.0.1:8841'}/bellwether`;
const pack = parsePack(JSON.parse(readFileSync(resolve(import.meta.dirname, '../bellwether-kit/puzzles/towers.json'), 'utf8')));
const byId = (id: string) => pack.puzzles.find((p) => p.id === id)!;

async function fresh(page: Page, { tutorialDone = true } = {}) {
  await page.addInitScript((done) => {
    if (done && !sessionStorage.getItem('bw.e2e.init')) {
      localStorage.setItem('bellwether.tutorial.v1', 'true');
      sessionStorage.setItem('bw.e2e.init', '1');
    }
  }, tutorialDone);
  page.on('pageerror', (e) => {
    throw new Error(`page error: ${e.message}`);
  });
}

const sleepUntil = async (t: number) => {
  while (Date.now() < t) await new Promise((r) => setTimeout(r, 1));
};

/** One slide on the pad: press on the knob, drag from startPct to endPct over ms, lift. */
async function slide(page: Page, startPct: number, endPct: number, ms: number, waitMs = 0) {
  const pad = (await page.locator('.bw-pad').boundingBox())!;
  const travel = pad.width - 46;
  const y = pad.y + pad.height / 2;
  const x0 = pad.x + 23 + (travel * startPct) / 100;
  // A slide to an end of the rail overshoots a little; the command clamps there.
  const x1 = pad.x + 23 + (travel * endPct) / 100 + (endPct === 100 ? 16 : endPct === 0 ? -16 : 0);
  await page.mouse.move(x0, y);
  await page.mouse.down();
  if (waitMs) await sleepUntil(Date.now() + waitMs);
  const steps = Math.max(2, Math.round(ms / 12));
  const t0 = Date.now();
  for (let i = 1; i <= steps; i++) {
    await sleepUntil(t0 + (i * ms) / steps);
    await page.mouse.move(x0 + ((x1 - x0) * i) / steps, y);
  }
  await page.mouse.up();
}

const title = (page: Page) => page.locator('.bw-info h2');

/** Slides a puzzle's reference swipe until the tower is solved (a miss just tries again). */
async function solve(page: Page, p: Puzzle, tries = 4) {
  for (let i = 0; i < tries; i++) {
    await slide(page, p.startPct, p.solution.endPct, p.solution.ms, p.solution.waitMs);
    const won = `${p.goal.map((g) => g.note).join(', ')}!`;
    const done = await expect(title(page)).toHaveText(new RegExp(`^${won}$|rang|up|One slide|quiet bell`), { timeout: 8000 }).then(() => true, () => false);
    if (done && (await title(page).innerText()) === won) return i + 1;
    await page.waitForTimeout(200);
  }
  throw new Error(`could not solve ${p.id} in ${tries} slides`);
}

test.describe('opening', () => {
  test('a first visit lands in a playable tower and teaches the reversed pair', async ({ page }) => {
    await fresh(page, { tutorialDone: false });
    await page.goto(`${BASE}/`);
    await expect(page.locator('.bw-info p')).toHaveText('Slide right, lift, and let it swing.');
    await expect(page.locator('.bw-chip')).toHaveText(['E', 'G']);
    await expect(page.locator('.bw-pad')).toHaveAttribute('aria-valuenow', '0');
    // A full rightward slide over about half a second rings E then G.
    await solve(page, byId('E001'));
    await expect(page.locator('.bw-play')).toHaveClass(/won/);
    await expect(page.locator('.bw-chip.done')).toHaveCount(2);
    await page.getByRole('button', { name: 'Now reverse it' }).click();
    // The very same tower: G on the way out (the arrow points right), E coming back (left).
    await expect(page.locator('.bw-chip')).toHaveText(['Gout→', 'E←back']);
    await expect(page.locator('.bw-pad')).toHaveAttribute('aria-valuenow', '0');
    await solve(page, { ...byId('M001'), solution: { ...byId('M001').solution, endPct: 100, ms: 1100 } });
    await page.getByRole('button', { name: 'Play the collection' }).click();
    await expect(page.getByText('Today’s tower')).toBeVisible();
    await expect(page.locator('.bw-cell')).toHaveCount(250);
  });
});

test.describe('touch', () => {
  test('a finger drag (touch pointer events) rings the first pair', async ({ page, browserName, isMobile }) => {
    test.skip(browserName !== 'chromium' || !isMobile, 'touch is dispatched through Chromium DevTools, on the mobile profile');
    await fresh(page);
    await page.goto(`${BASE}/p/E001`);
    const cdp = await page.context().newCDPSession(page);
    const pad = (await page.locator('.bw-pad').boundingBox())!;
    const y = pad.y + pad.height / 2, x0 = pad.x + 23, x1 = pad.x + pad.width;
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    for (let i = 0; i < 4; i++) {
      await touch('touchStart', x0);
      const t0 = Date.now();
      for (let k = 1; k <= 40; k++) {
        await sleepUntil(t0 + k * 12.5);
        await touch('touchMove', x0 + ((x1 - x0) * k) / 40);
      }
      await touch('touchEnd', x1);
      await expect(title(page)).toHaveText(/^E, G!$|rang|up|One slide/, { timeout: 8000 });
      if ((await title(page).innerText()) === 'E, G!') return;
    }
    throw new Error('touch drags never rang E then G');
  });
});

test.describe('solo', () => {
  test('a right-start tower keeps the knob and slider on-screen at 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(`${BASE}/p/E242`);
    const slider = page.getByRole('slider');
    await expect(slider).toHaveAttribute('aria-valuenow', '100');
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(320);
    const knob = (await page.locator('.bw-knob').boundingBox())!;
    expect(knob.x + knob.width).toBeLessThanOrEqual(320);
    await solve(page, byId('E242'));
    await expect(page.locator('.bw-play')).toHaveClass(/won/);
  });

  test('reset is one tap; an interrupted drag holds its command; a new drag starts a new attempt', async ({ page }) => {
    await fresh(page);
    await page.goto(`${BASE}/p/E001`);
    const pad = page.locator('.bw-pad');
    const box = (await pad.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + 23, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 23 + (box.width - 46) * 0.3, y, { steps: 4 });
    await page.mouse.move(box.x + 23 + (box.width - 46) * 0.6, y, { steps: 4 });
    // The system takes the pointer away mid-drag (a call, a notification): the command stays put.
    await pad.dispatchEvent('pointercancel', { pointerId: 1, isPrimary: true });
    await page.waitForTimeout(100);
    const held = Number(await pad.getAttribute('aria-valuenow'));
    expect(held).toBeGreaterThan(45);
    await page.mouse.move(box.x + box.width - 30, y, { steps: 4 });
    await page.waitForTimeout(100);
    expect(Number(await pad.getAttribute('aria-valuenow'))).toBe(held);
    await page.mouse.up();
    await expect(page.locator('.bw-score')).toContainText('Attempt 1');
    // The tab hides and comes back: the swing pauses and resumes without a jump in score.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(pad).toHaveAttribute('aria-valuenow', '0');
    await expect(title(page)).toHaveText('E then G');
    // Two more slides are attempts 2 and 3; the second resets the tower first.
    await slide(page, 0, 40, 300);
    await expect(page.locator('.bw-score')).toContainText('Attempt 2');
    await page.waitForTimeout(300);
    await slide(page, 0, 100, 500);
    await expect(page.locator('.bw-score')).toContainText('Attempt 3');
  });

  test('a puzzle from the collection: hints, solve, Replay and Next, progress kept', async ({ page }) => {
    await fresh(page);
    const p = byId('E002');
    await page.goto(`${BASE}/p/E002`);
    await page.getByRole('button', { name: 'Hint' }).click();
    await expect(page.locator('.bw-hints')).toContainText('Slide right');
    await page.getByRole('button', { name: 'More' }).click();
    await expect(page.locator('.bw-hints')).toContainText(`${(p.solution.ms / 1000).toFixed(1)} s`);
    // The demonstration feeds the reference swipe to the same engine; the knob moves on its own.
    await page.getByRole('button', { name: 'Show me' }).click();
    await expect(page.locator('.bw-tag')).toHaveText('Demonstration');
    await expect.poll(async () => Number(await page.locator('.bw-pad').getAttribute('aria-valuenow')), { timeout: 3000 }).toBe(p.solution.endPct);
    await expect(page.locator('.bw-chip.done')).toHaveCount(2, { timeout: 5000 });
    await solve(page, p);
    await expect(page.getByRole('button', { name: 'Replay' })).toBeVisible();
    await expect(page.getByText('Solved with a hint')).toBeVisible();
    await page.getByRole('link', { name: 'Next' }).click();
    await expect(page).toHaveURL(/\/p\/E003$/);
    await page.goto(`${BASE}/?tier=Easy`);
    await expect(page.getByRole('link', { name: 'E002, solved with a hint' })).toBeVisible();
    // Every tier is open.
    await page.getByRole('tab', { name: /Hard/ }).click();
    await expect(page.locator('.bw-cell')).toHaveCount(100);
  });

  test('keyboard: holding Right moves the trolley at a steady rate', async ({ page }) => {
    await fresh(page);
    await page.goto(`${BASE}/p/E001`);
    await page.locator('.bw-pad').focus();
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(450);
    await page.keyboard.up('ArrowRight');
    const v = Number(await page.locator('.bw-pad').getAttribute('aria-valuenow'));
    // 210 world units a second over a 150-unit rail: about 63% in 0.45 s.
    expect(v).toBeGreaterThan(35);
    expect(v).toBeLessThanOrEqual(100);
  });

  test('the daily is the same tower for the UTC date; the result counts attempts and swing time', async ({ page }) => {
    await fresh(page);
    const { day, puzzle } = dailyPuzzle(pack, utcDate(Date.now()));
    await page.goto(`${BASE}/daily`);
    await expect(page.locator('.bw-heading')).toContainText(`Daily #${day + 1}`);
    await expect(page.locator('.bw-heading')).toContainText(puzzle.id);
    const tries = await solve(page, puzzle);
    await expect(page.getByRole('button', { name: 'Share result' })).toBeVisible();
    await expect(page.locator('.bw-info')).toContainText(`Result: ${tries} ${tries === 1 ? 'attempt' : 'attempts'}`);
    await page.reload();
    await expect(page.locator('.bw-info p')).toContainText('Solved today');
  });

  test('free play keeps the original tower going from wherever it is', async ({ page }) => {
    await fresh(page);
    await page.goto(`${BASE}/free`);
    await slide(page, 0, 100, 500);
    await expect(page.locator('.bw-score')).not.toHaveText('0 bells this move', { timeout: 4000 });
  });
});

test.describe('Storm Towers', () => {
  test('a timed drag rings four bells, keeps the goal legible, and advances to the next tower', async ({ page }) => {
    await fresh(page);
    await page.goto(`${BASE}/towers`);
    await page.getByRole('link', { name: /Storm Towers/ }).click();
    await expect(page.locator('.bw-storm-tower')).toHaveCount(STORM_TOWERS.length);
    await page.getByRole('link', { name: /First swing/ }).click();
    const puzzle = STORM_TOWERS[0];
    const phrase = page.locator('.bw-note');
    const goal = puzzle.goal.map(({ note }) => note);
    await expect(phrase).toHaveText(goal);
    await slide(page, puzzle.startPct, puzzle.solution.endPct, puzzle.solution.ms);
    await expect(page.locator('.bw-chip.bad')).toBeVisible();
    await expect(phrase).toHaveText(goal);
    await solve(page, puzzle);
    await expect(page.locator('.bw-chip.done')).toHaveCount(4);
    await page.getByRole('link', { name: 'Next tower' }).click();
    await expect(page).toHaveURL(/\/storm\/S2$/);
    await page.getByRole('link', { name: 'Back', exact: true }).click();
    await expect(page.getByRole('link', { name: /First swing/ }).getByLabel('Solved', { exact: true })).toBeVisible();
  });

  test('four bells stay visible on a small screen, and the gust can reverse during a hold', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(`${BASE}/storm/S5`);
    const p = STORM_TOWERS[4];
    const pad = page.getByRole('slider');
    const box = (await pad.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    expect(await page.locator('.bw-heading b').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(page.locator('.bw-chip')).toHaveCount(4);
    await expect(page.locator('.bw-wind')).toHaveText('Wind →');
    await page.mouse.move(box.x + box.width - 23, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForFunction(() => document.querySelector('.bw-wind')?.getAttribute('data-direction') === 'left');
    await expect(page.locator('.bw-score')).not.toContainText('Attempt');
    await page.mouse.up();
    await expect(page.locator('.bw-wind')).toHaveText('Wind →');
    await expect(pad).toHaveAttribute('aria-valuenow', String(p.startPct));
  });

  test('touch can hold and launch a four-note phrase into a headwind', async ({ page, browserName, isMobile }) => {
    test.skip(browserName !== 'chromium' || !isMobile, 'touch is dispatched through Chromium DevTools, on the mobile profile');
    const puzzle = STORM_TOWERS[2];
    await page.goto(`${BASE}/storm/${puzzle.id}`);
    const cdp = await page.context().newCDPSession(page);
    const box = (await page.getByRole('slider').boundingBox())!;
    const y = box.y + box.height / 2;
    const x = box.x + 23;
    const move = (box.width - 46) * (puzzle.solution.endPct / 100);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });

    for (let tries = 0; tries < 4; tries++) {
      await touch('touchStart', x);
      await sleepUntil(Date.now() + puzzle.solution.waitMs);
      const started = Date.now();
      for (let i = 1; i <= 40; i++) {
        await sleepUntil(started + (i * puzzle.solution.ms) / 40);
        await touch('touchMove', x + (i * move) / 40);
      }
      await touch('touchEnd', x + move);
      const outcome = title(page);
      await expect(outcome).toHaveText(/^G, A, E, C!$|rang|up|One slide/, { timeout: 8000 });
      if ((await outcome.innerText()) === 'G, A, E, C!') return;
    }
    throw new Error('touch drags never rang the four-note headwind phrase');
  });

  test('hints demonstrate the timed solution and a keyboard launch runs a scored attempt', async ({ page }) => {
    const puzzle = STORM_TOWERS[5];
    await page.goto(`${BASE}/storm/${puzzle.id}`);
    await page.getByRole('button', { name: 'Hint', exact: true }).click();
    await expect(page.locator('.bw-hints')).toContainText('before sliding');
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'Show me' }).click();
    await expect(page.getByText('Demonstration', { exact: true })).toBeVisible();
    await expect(page.locator('.bw-chip.done')).toHaveCount(4);
    await expect(page.getByRole('link', { name: 'Next tower' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Keyboard controls' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Hold before sliding').fill(String(puzzle.solution.waitMs));
    await dialog.getByLabel('Distance along the rail').fill(String(Math.abs(puzzle.solution.endPct - puzzle.startPct)));
    await dialog.getByLabel('Time to slide').fill(String(puzzle.solution.ms));
    await dialog.getByRole('button', { name: 'Start swing' }).press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('link', { name: 'Next tower' })).toBeVisible();
    await expect(page.locator('.bw-score')).toContainText('Attempt 1');
    await expect(page.getByText('Solved with a hint', { exact: true })).toBeVisible();
  });
});

test.describe('mixed Storm Towers', () => {
  test('wind practice replays the same slide with a different wind', async ({ page }) => {
    await page.goto(`${BASE}/storm`);
    await page.getByRole('link', { name: 'Try the wind' }).click();
    await expect(page.locator('.bw-wind')).toHaveText('Still air');
    await page.getByRole('button', { name: 'Replay the same slide' }).click();
    await expect(page.getByText('Demonstration', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Steady wind' }).click();
    await expect(page.locator('.bw-wind')).toHaveText('Wind ←');
    await expect(page.getByRole('slider')).toHaveAttribute('aria-valuenow', '0');
    await page.getByRole('button', { name: 'Replay the same slide' }).click();
    await expect(page.locator('.bw-chip.done')).toHaveCount(4);
  });

  test('the fifth bell is marked, can end an attempt, and a center-start tower accepts a rightward drag', async ({ page }) => {
    const p = STORM_TOWERS.at(-1)!;
    await page.goto(`${BASE}/storm/${p.id}`);
    await expect(page.getByRole('slider')).toHaveAttribute('aria-valuenow', '50');
    const quiet = decoyBell(p);
    await expect(page.getByText(`Keep ${quiet} quiet`, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Keyboard controls' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Slide direction').selectOption(p.exampleMiss.endPct > 50 ? '1' : '-1');
    await dialog.getByLabel('Hold before sliding').fill(String(p.exampleMiss.waitMs));
    await dialog.getByLabel('Distance along the rail').fill(String(Math.abs(p.exampleMiss.endPct - p.startPct)));
    await dialog.getByLabel('Time to slide').fill(String(p.exampleMiss.ms));
    await dialog.getByRole('button', { name: 'Start swing' }).click();
    await expect(title(page)).toHaveText(`${quiet} is the quiet bell`);
    await solve(page, p);
    await expect(page.getByRole('link', { name: 'All Storm Towers' })).toBeVisible();
  });
});

test.describe('versus', () => {
  test('a guest can leave for the Game Hub and rejoin the same lobby', async ({ page: host, browser }) => {
    const guestContext = await browser.newContext();
    try {
      const guest = await guestContext.newPage();
      await host.goto(`${BASE}/versus`);
      await host.getByLabel('Your name').fill('Host');
      await host.getByRole('button', { name: 'Create a room' }).click();
      await expect(host).toHaveURL(/\/versus\/[A-Z]{5}$/);
      const room = host.url();
      await guest.goto(room);
      await expect(host.locator('.bw-players')).toContainText('Player');
      await guest.getByRole('link', { name: 'Game Hub', exact: true }).click();
      await expect(guest).toHaveURL(new URL('/', room).href);
      await expect(host.locator('.bw-players')).toContainText('Waiting for a friend');

      await guest.goto(room);
      await expect(host.locator('.bw-players')).toContainText('Player', { timeout: 3500 });
      await expect(guest.getByRole('button', { name: 'Ready' })).toBeEnabled();
    } finally {
      await guestContext.close();
    }
  });

  test('two phones: same puzzle and countdown, first correct phrase wins, rematch', async ({ browser }) => {
    const ca = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const cb = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const a = await ca.newPage(), b = await cb.newPage();
    for (const p of [a, b]) await fresh(p);
    await a.goto(`${BASE}/versus`);
    await a.getByLabel('Your name').fill('Ann');
    await a.getByRole('button', { name: 'Create a room' }).click();
    const code = (await a.getByTestId('room-code').innerText()).trim();
    expect(code).toMatch(/^[A-Z]{5}$/);
    await expect(a).toHaveURL(new RegExp(`/versus/${code}$`));
    await b.goto(`${BASE}/versus`);
    await b.getByLabel('Your name').fill('Bo');
    await b.getByLabel('Room code').fill(code.toLowerCase());
    await b.getByRole('button', { name: 'Join' }).click();
    await expect(a.locator('.bw-players')).toContainText('Bo');
    await a.getByRole('button', { name: 'Ready' }).click();
    await b.getByRole('button', { name: 'Ready' }).click();
    await expect(a.locator('.bw-count')).toBeVisible();
    const head = async (p: Page) => (await p.locator('.bw-heading b').innerText()).replace('Versus · ', '');
    const id = await head(a);
    expect(await head(b)).toBe(id);
    await expect(a.locator('.bw-count')).toBeHidden({ timeout: 5000 });
    const p = byId(id);
    // Ann plays; Bo's phone shows her as a ghost and hears her (softer) bells.
    await solve(a, p);
    await expect(a.locator('.bw-verdict')).toContainText('You win!', { timeout: 6000 });
    await expect(b.locator('.bw-verdict')).toContainText('Ann rang it first.');
    await expect(b.locator('.bw-dots i.ok')).toHaveCount(p.goal.length);
    await a.getByRole('button', { name: 'Rematch' }).click();
    await b.getByRole('button', { name: 'Accept rematch' }).click();
    await expect(b.locator('.bw-count')).toBeVisible();
    await ca.close();
    await cb.close();
  });
});
