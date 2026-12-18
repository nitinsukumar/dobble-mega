import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import type { Tap } from '../shared/pocket.ts';
import { duelBoard, packPresent, routeOf, SKIP_REASON } from './pack.ts';

test.skip(!packPresent, SKIP_REASON);
test.describe.configure({ mode: 'serial' });

const MAIN = 'http://127.0.0.1:8841/pocket';
const SHORT = 'http://127.0.0.1:8842/pocket'; // PL_DUEL_BID_MS=6000, PL_DUEL_PROVE_MS=4000, PL_DUEL_BREAK_MS=1500

interface Pair { a: Page; b: Page; ctxs: BrowserContext[]; code: string }

/** Two isolated browser contexts (own storage, own seat), one creates a duel and the other joins it. */
async function pair(browser: Browser, base = MAIN): Promise<Pair> {
  const viewport = { width: 390, height: 844 };
  const ctxs = [await browser.newContext({ viewport, serviceWorkers: 'block' }), await browser.newContext({ viewport, serviceWorkers: 'block' })];
  const [a, b] = await Promise.all(ctxs.map((c) => c.newPage()));
  for (const p of [a, b]) p.on('pageerror', (e) => { throw new Error(`page error: ${e.message}`); });
  await a.goto(`${base}/duel?e2e`);
  await a.getByPlaceholder('Pick a name').fill('Ana');
  await a.getByRole('button', { name: 'Create a duel' }).click();
  await a.waitForSelector('.pl-code');
  const code = (await a.locator('.pl-code').innerText()).toLowerCase();
  await b.goto(`${base}/duel/${code}?e2e`);
  await b.getByPlaceholder('Pick a name').fill('Bo');
  await b.getByRole('button', { name: 'Join duel' }).click();
  await Promise.all([a.waitForSelector('.pl-stepper'), b.waitForSelector('.pl-stepper')]);
  return { a, b, ctxs, code };
}
const close = (p: Pair) => Promise.all(p.ctxs.map((c) => c.close()));

/** The round's board as the page shows it, matched to the pack, and a shortest route for it. */
async function round(page: Page) {
  const shown = await page.evaluate(() => {
    const f = [...document.querySelectorAll('.pl-tile .pl-face')].map((e) => e.textContent ?? '');
    return { words: [0, 1, 2].map((i) => f.slice(i * 4, i * 4 + 4).join('')), pocket: document.querySelector('.pl-pocket-letter')?.textContent ?? '' };
  });
  const puzzle = duelBoard(shown.words, shown.pocket);
  return { ...shown, route: routeOf(puzzle) };
}
const faces = (p: Page) => p.locator('.pl-face').allInnerTexts().then((x) => x.join(''));

async function bid(page: Page, n: number) {
  for (let i = 0; i < 14; i++) {
    const cur = Number(await page.locator('.pl-step-num').innerText());
    if (cur === n) break;
    await page.getByRole('button', { name: cur < n ? 'One more swap' : 'One fewer swap' }).click();
  }
  await page.getByRole('button', { name: 'Lock bid' }).click();
}

/** Waits until the board takes taps (reveal over, "Prove it!" on). */
async function ready(page: Page) {
  await page.waitForSelector('.pl-ring', { timeout: 10_000 });
  await expect(page.locator('.pl-tile[aria-disabled=true]')).toHaveCount(0);
  await page.waitForTimeout(250);
}
const tapTile = (page: Page, t: Tap) => page.locator('.pl-tile').nth(t.row * 4 + t.col).click();
const used = (p: Page) => p.locator('.pl-pip.gone').count();
const score = (p: Page) => p.locator('.pl-score').getAttribute('aria-label');
const both = <T,>(...p: Promise<T>[]) => Promise.all(p);

async function nextRound(p: Pair) {
  await both(p.a.waitForSelector('.pl-stepper', { timeout: 15_000 }), p.b.waitForSelector('.pl-stepper', { timeout: 15_000 }));
}

test('unequal bids: the lower bid proves it, the other watches, and the round scores once', async ({ browser }) => {
  const p = await pair(browser);
  const { a, b } = p;
  const r = await round(a);
  expect((await round(b)).words).toEqual(r.words); // the same board for both
  const n = r.route.length;
  await expect(a.locator('.pl-row.fits')).toHaveCount(0); // no fit marks while bidding
  await bid(a, n + 1);
  await b.waitForFunction(() => document.querySelector('.pl-opp')?.textContent?.includes('locked'));
  await bid(b, Math.min(12, n + 3));
  await both(a.waitForSelector('.pl-bidcard.flipped'), b.waitForSelector('.pl-bidcard.flipped'));
  await ready(a);
  await expect(a.locator('.pl-pip')).toHaveCount(n + 1);
  await b.waitForSelector('.pl-kicker:has-text("Watching")');
  await expect(b.locator('.pl-tile[aria-disabled=true]')).toHaveCount(12);
  for (const t of r.route) await tapTile(a, t);
  await both(a.waitForSelector('.pl-roundend'), b.waitForSelector('.pl-roundend'));
  await expect(a.locator('.pl-result-line')).toContainText('You score');
  await expect(b.locator('.pl-result-line')).toContainText('Ana scores');
  await expect(a.locator('.pl-reason-line')).toHaveText(`You proved it in ${n}`);
  expect(await score(a)).toContain('you 1');
  expect(await score(b)).toContain('you 0');
  await close(p);
});

test('a bid equal to the shortest route solves on the very last swap', async ({ browser }) => {
  const p = await pair(browser);
  const { a, b } = p;
  const r = await round(a);
  const n = r.route.length;
  await bid(a, n);
  await bid(b, Math.min(12, n + 1));
  await ready(a);
  for (const t of r.route.slice(0, -1)) await tapTile(a, t);
  await expect(a.locator('.pl-pip.gone')).toHaveCount(n - 1);
  await expect(a.locator('.pl-roundend')).toHaveCount(0); // one swap left, still proving
  await tapTile(a, r.route.at(-1)!);
  await both(a.waitForSelector('.pl-roundend'), b.waitForSelector('.pl-roundend'));
  await expect(a.locator('.pl-reason-line')).toHaveText(`You proved it in ${n}`);
  expect(await score(a)).toContain('you 1');
  await close(p);
});

test('equal bids: each plays an independent board and neither sees the other\'s swaps', async ({ browser }) => {
  const p = await pair(browser);
  const { a, b } = p;
  const r = await round(a);
  const n = Math.min(12, r.route.length + 1);
  await bid(a, n);
  await bid(b, n);
  await expect(a.locator('.pl-reveal-line')).toContainText('Same bid');
  await ready(a);
  await ready(b);
  await expect(a.locator('.pl-kicker')).toContainText('Race');
  await expect(b.locator('.pl-kicker')).toContainText('Race');
  const start = await faces(b);
  expect(start).toBe(await faces(a));
  for (const t of r.route) await tapTile(a, t);
  await expect(b.locator('.pl-opp')).toContainText('Ana finished');
  await expect(a.locator('.pl-opp')).toContainText('still playing');
  expect(await faces(b)).toBe(start); // A's swaps never reached B's board
  expect(await faces(a)).not.toBe(start);
  expect(await used(b)).toBe(0);
  // B gives up: A's solve scores, once.
  await b.getByRole('button', { name: 'Concede' }).click();
  await b.locator('[role=alertdialog]').getByRole('button', { name: 'Concede' }).click();
  await both(a.waitForSelector('.pl-roundend'), b.waitForSelector('.pl-roundend'));
  await expect(a.locator('.pl-reason-line')).toContainText('You solved it');
  expect(await score(a)).toContain('you 1');
  expect(await score(b)).toContain('you 0');
  await close(p);
});

test('a duplicate action id changes the state once', async ({ browser }) => {
  const p = await pair(browser);
  const { a, b } = p;
  const r = await round(a);
  const n = r.route.length;
  await bid(a, n + 1);
  await bid(b, n + 3);
  await ready(a);
  await tapTile(a, r.route[0]);
  await expect(a.locator('.pl-pip.gone')).toHaveCount(1);
  await expect(b.locator('.pl-status')).toContainText(`${n} swap`);
  const swapsLeft = await b.locator('.pl-status').innerText();
  const afterOne = await faces(a);
  // The same message, with the same action id, three more times.
  for (let i = 0; i < 3; i++) await a.evaluate(() => window.__plSocket!.raw(window.__plSocket!.lastSent!));
  await a.waitForTimeout(500);
  expect(await used(a)).toBe(1);
  expect(await faces(a)).toBe(afterOne);
  await expect(b.locator('.pl-status')).toHaveText(swapsLeft);
  for (const t of r.route.slice(1)) await tapTile(a, t);
  await a.waitForSelector('.pl-roundend');
  await expect(a.locator('.pl-reason-line')).toHaveText(`You proved it in ${n}`); // n taps counted as n swaps, no extras
  await close(p);
});

test('a socket dropped right after a tap counts that swap exactly once', async ({ browser }) => {
  const p = await pair(browser);
  const { a, b } = p;
  const r = await round(a);
  const n = r.route.length;
  await bid(a, n + 1);
  await bid(b, n + 3);
  await ready(a);
  await tapTile(a, r.route[0]);
  await a.evaluate(() => window.__plSocket!.drop()); // the tap is on the wire; the socket goes
  await a.waitForSelector('.pl-reconnect', { timeout: 5_000 }).catch(() => {}); // a fast reconnect can beat the badge
  await a.waitForSelector('.pl-reconnect', { state: 'detached', timeout: 15_000 });
  await expect(a.locator('.pl-pip.gone')).toHaveCount(1);
  await a.waitForTimeout(600);
  expect(await used(a)).toBe(1);
  await expect(b.locator('.pl-status')).toContainText(`${n} swap`);
  for (const t of r.route.slice(1)) await tapTile(a, t);
  await a.waitForSelector('.pl-roundend');
  await expect(a.locator('.pl-reason-line')).toHaveText(`You proved it in ${n}`);
  await close(p);
});

test('a reload mid-prove comes back to the same round with the clock still falling', async ({ browser }) => {
  const p = await pair(browser);
  const { a, b } = p;
  const r = await round(a);
  const n = r.route.length;
  await bid(a, n + 1);
  await bid(b, n + 3);
  await ready(a);
  await tapTile(a, r.route[0]);
  await expect(a.locator('.pl-pip.gone')).toHaveCount(1);
  await a.waitForTimeout(2000);
  await a.reload();
  await a.waitForSelector('.pl-ring');
  await expect(a.locator('.pl-go')).toHaveCount(0); // no second "Prove it!" flash
  await expect(a.locator('.pl-pip.gone')).toHaveCount(1);
  const secs = async () => Number(/(\d+) seconds left/.exec((await a.locator('.pl-ring').getAttribute('aria-label')) ?? '')?.[1]);
  const before = await secs();
  expect(before).toBeLessThan(30); // it did not restart from the full 30 s
  await a.waitForTimeout(2500);
  expect(await secs()).toBeLessThan(before);
  for (const t of r.route.slice(1)) await tapTile(a, t);
  await a.waitForSelector('.pl-roundend');
  await expect(a.locator('.pl-reason-line')).toHaveText(`You proved it in ${n}`);
  await close(p);
});

test('three rounds score exactly once each and the match ends with the right winner', async ({ browser }) => {
  test.setTimeout(150_000);
  const p = await pair(browser);
  const { a, b } = p;
  // Round 1: Ana proves. Round 2: Bo proves. Round 3: Ana proves.
  const prove = async (prover: Page, other: Page, expectYou: string, expectThem: string) => {
    const r = await round(prover);
    const n = r.route.length;
    await bid(prover, n);
    await bid(other, Math.min(12, n + 2));
    await ready(prover);
    for (const t of r.route) await tapTile(prover, t);
    await both(prover.waitForSelector('.pl-roundend'), other.waitForSelector('.pl-roundend'));
    await expect(prover.locator('.pl-result-line')).toContainText('You score');
    await expect(other.locator('.pl-result-line')).toContainText(/ scores/);
    await expect(prover.locator('.pl-result-line .pl-plus')).toHaveCount(1); // one +1 per round, on the player who scored
    expect(await score(prover)).toContain(expectYou);
    expect(await score(other)).toContain(expectThem);
  };
  await prove(a, b, 'you 1', 'you 0');
  await nextRound(p);
  await prove(b, a, 'you 1', 'you 1'); // Bo scores: Bo "you 1", Ana "you 1"
  await nextRound(p);
  await prove(a, b, 'you 2', 'you 1');
  await both(a.waitForSelector('.pl-final', { timeout: 15_000 }), b.waitForSelector('.pl-final', { timeout: 15_000 }));
  await expect(a.locator('.pl-final')).toHaveText('You win!');
  await expect(b.locator('.pl-final')).toHaveText('You lose');
  await expect(a.locator('.pl-recap li')).toHaveCount(3);
  await close(p);
});

test('a prover who runs out the clock loses the round to the other player', async ({ browser }) => {
  const p = await pair(browser, SHORT);
  const { a, b } = p;
  const r = await round(a);
  const n = r.route.length;
  await bid(a, n);
  await bid(b, Math.min(12, n + 2));
  await ready(a);
  // Ana does nothing for the whole 4 s.
  await both(a.waitForSelector('.pl-roundend', { timeout: 12_000 }), b.waitForSelector('.pl-roundend', { timeout: 12_000 }));
  await expect(a.locator('.pl-reason-line')).toHaveText('Out of time');
  await expect(b.locator('.pl-result-line')).toContainText('You score');
  expect(await score(b)).toContain('you 1');
  expect(await score(a)).toContain('you 0');
  await close(p);
});
