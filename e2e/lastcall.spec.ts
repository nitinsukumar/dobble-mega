import { devices, expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { BEATS, BEAT_MS, GRACE_MS, MATCH_MS } from '../shared/lastcall.ts';

// Live Versus uses production timing. Solo tests advance the browser clock between boards.
test.setTimeout(MATCH_MS + 80_000);
test.describe.configure({ mode: 'parallel' });

const BASE = `${process.env.LC_E2E_ORIGIN ?? 'http://127.0.0.1:8843'}/lastcall`;
const WORDS = readFileSync(new URL('../lastcall-kit/content/words.txt', import.meta.url), 'utf8').split('\n').filter(Boolean);
const fits = (board: string, w: string) => {
  const a = [...board];
  for (const c of w) {
    const i = a.indexOf(c);
    if (i < 0) return false;
    a.splice(i, 1);
  }
  return true;
};
const legal = (board: string, used: Set<string>) => WORDS.filter((w) => fits(board, w) && !used.has(w));
const points = (board: string, w: string) => w.length + (w.includes(board[0]) ? 2 : 0);

async function board(page: Page): Promise<string> {
  const t = (await page.locator('.lc-sr').first().textContent()) ?? '';
  return t.match(/Letters ([A-Z ]+)\./)![1].replace(/ /g, '');
}
/** Waits for the rail to move past `prev`, then returns the new board. */
async function nextBoard(page: Page, prev: string): Promise<string> {
  await page.waitForFunction((p) => !document.querySelector('.lc-sr')?.textContent?.includes(`Letters ${p.split('').join(' ')}.`), prev, { timeout: BEAT_MS + 3_000 });
  return board(page);
}
const watch = (page: Page) => page.on('pageerror', (e) => { throw new Error(`page error: ${e.message}`); });

async function context(browser: Browser): Promise<[BrowserContext, Page]> {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  watch(page);
  return [ctx, page];
}

test('a full Solo practice run scores exactly what was played', async ({ browser }) => {
  const [ctx, page] = await context(browser);
  await page.clock.install();
  await page.goto(`${BASE}/practice/easy`);
  await page.getByRole('textbox', { name: 'Your word' }).click();
  await expect(page.locator('.lc-input')).toBeFocused();
  const used = new Set<string>();
  let expected = 0;
  let b = await board(page);
  for (let beat = 0; beat < BEATS; beat++) {
    if (beat !== 4) {
      // a wrong word first: it costs nothing and keeps the draft
      if (beat === 1) {
        await page.keyboard.type('zzz');
        await page.keyboard.press('Enter');
        await expect(page.locator('.lc-status')).toContainText('No Z');
        await expect(page.locator('.lc-input')).toHaveValue('zzz');
        await page.locator('.lc-input').fill('');
      }
      const candidates = legal(b, used).sort((x, y) => x.length - y.length).slice(0, beat === 0 ? 2 : 1);
      expect(candidates.length).toBeGreaterThan(0);
      for (const w of candidates) {
        await page.keyboard.type(w.toLowerCase());
        await page.keyboard.press('Enter');
        await expect(page.locator('.lc-status')).toContainText(`${w} +${points(b, w)}`);
        await expect(page.locator('.lc-input')).toHaveValue('');
        await expect(page.locator('.lc-input')).toBeFocused();
        used.add(w);
        expected += points(b, w);
      }
    }
    if (beat < BEATS - 1) {
      await page.clock.fastForward(BEAT_MS);
      b = await nextBoard(page, b);
    }
  }
  await page.clock.fastForward(BEAT_MS + GRACE_MS + 100);
  await expect(page.locator('.lc-results')).toBeVisible({ timeout: 6_000 });
  await expect(page.locator('.lc-res-score b')).toHaveText(String(expected));
  await expect(page.locator('.lc-w-miss')).toHaveCount(1);
  await expect(page.locator('.lc-res-miss')).toContainText(/You could also have played|You found every word/);
  await expect(page.getByRole('button', { name: 'Replay' })).toBeVisible();
  await ctx.close();
});

test('typing through the bell: an eligible word finishes on the old board; a one-letter draft is cleared', async ({ browser }) => {
  const [ctx, page] = await context(browser);
  await page.clock.install();
  await page.goto(`${BASE}/practice/easy`);
  await page.getByRole('textbox', { name: 'Your word' }).click();
  const b0 = await board(page);
  const w = legal(b0, new Set()).sort((x, y) => y.length - x.length)[0];
  await page.keyboard.type(w.slice(0, 2));
  await page.clock.fastForward(BEAT_MS + 400);
  await expect(page.locator('.lc-status')).toHaveText('Finishing previous word…');
  expect(await page.locator('.lc-input').inputValue()).toBe(w.slice(0, 2));
  await page.keyboard.type(w.slice(2));
  await page.keyboard.press('Enter');
  const b1 = await board(page);
  expect(b1).not.toBe(b0);
  await expect(page.locator('.lc-status')).toContainText(`${w} +${points(b0, w)}`);
  await expect(page.locator('.lc-input')).toHaveValue('');
  await expect(page.locator('.lc-score')).toHaveText(String(points(b0, w)));
  // Beat 1: a single letter is not a prefix worth keeping, so the bell clears it at once.
  await page.keyboard.type(b1[1].toLowerCase());
  await page.clock.fastForward(BEAT_MS);
  await nextBoard(page, b1);
  await expect(page.locator('.lc-input')).toHaveValue('');
  await expect(page.locator('.lc-status')).not.toHaveText('Finishing previous word…');
  await ctx.close();
});

test('the rehearsal: STAR for 4, then STARE for 7', async ({ browser }) => {
  const [ctx, page] = await context(browser);
  await page.goto(`${BASE}/learn`);
  await page.getByRole('button', { name: 'Try it' }).click();
  expect(await board(page)).toBe('HSTAR');
  await page.keyboard.type('star');
  await page.keyboard.press('Enter');
  await expect(page.locator('.lc-learn')).toContainText('STAR is 4 letters: 4 points.');
  await page.getByRole('button', { name: 'Next letter' }).click();
  await expect.poll(() => board(page)).toBe('STARE');
  await expect(page.locator('.lc-learn')).toContainText('try STARE for 7'.replace('try', 'Try'));
  await page.keyboard.type('stare');
  await page.keyboard.press('Enter');
  await expect(page.locator('.lc-learn')).toContainText('7 points');
  await expect(page.locator('.lc-score')).toHaveText('11');
  await ctx.close();
});

test('the first Daily result survives reload and a higher replay score', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-19T10:00:00Z') });
  await page.goto(`${BASE}/daily`);
  const input = page.getByRole('textbox', { name: 'Your word' });
  await input.fill('z');
  await page.clock.fastForward(MATCH_MS + GRACE_MS + 100);
  const results = page.getByRole('dialog', { name: 'Results' });
  await expect(results).toContainText('Saved as today’s result');
  await expect(results.locator('.lc-res-score')).toHaveText('0 points');

  await page.reload();
  await expect(page.getByText('replay (not counted)', { exact: false })).toBeVisible();
  const word = legal(await board(page), new Set())[0];
  await input.fill(word);
  await input.press('Enter');
  await expect(page.locator('.lc-status')).toContainText(`${word} +`);
  await page.clock.fastForward(MATCH_MS + GRACE_MS + 100);
  await expect(results).toContainText('Replay (not counted)');
  await expect(results.locator('.lc-res-score')).not.toHaveText('0 points');
  await results.getByRole('link', { name: 'Last Call menu' }).click();
  await expect(page.getByText('You scored 0 on 2026-12-19')).toBeVisible();
});

test('iPhone WebKit can tap the real field, add multiple words, and keep the board for at least ten seconds', async ({ browser, browserName }) => {
  test.skip(browserName !== 'webkit', 'iPhone WebKit input flow');
  const ctx = await browser.newContext({ ...devices['iPhone 14'], serviceWorkers: 'block' });
  try {
    const page = await ctx.newPage();
    await page.clock.install();
    await page.goto(`${BASE}/practice/easy`);
    const input = page.getByRole('textbox', { name: 'Your word' });
    const b = await board(page);
    const [first, second] = legal(b, new Set());
    await input.tap();
    await expect(input).toBeFocused();
    await page.clock.fastForward(BEAT_MS + 1000);
    expect(await board(page)).toBe(b);
    await expect(page.getByLabel('Seconds left')).toHaveCount(0);

    await page.keyboard.type(first.toLowerCase());
    await expect(page.getByLabel('Seconds left')).toHaveText('12 s');
    await page.getByRole('button', { name: 'Add word' }).tap();
    await expect(page.locator('.lc-status')).toContainText(`${first} +${points(b, first)}`);
    await expect(input).toHaveValue('');
    await input.blur();
    await page.clock.fastForward(10_000);
    expect(await board(page)).toBe(b);
    await input.tap();
    await expect(input).toBeFocused();
    await page.keyboard.type(second.toLowerCase());
    await input.press('Enter');
    await expect(page.locator('.lc-score')).toHaveText(String(points(b, first) + points(b, second)));
  } finally {
    await ctx.close();
  }
});

interface Duel { a: Page; b: Page; ctxs: BrowserContext[]; code: string }

async function duel(browser: Browser, how: 'code' | 'url'): Promise<Duel> {
  const [ca, a] = await context(browser);
  const [cb, b] = await context(browser);
  await a.goto(`${BASE}/versus`);
  await a.getByLabel('Your name').fill('Ann');
  await a.getByRole('button', { name: 'Make a room' }).click();
  await expect(a.locator('.lc-roomcode')).toHaveText(/^[A-Z]{5}$/);
  const code = (await a.locator('.lc-roomcode').textContent())!.trim();
  await expect(a).toHaveURL(new RegExp(`/lastcall/r/${code}$`));
  if (how === 'code') {
    await b.goto(`${BASE}/versus`);
    await b.getByLabel('Your name').fill('Bo');
    await b.getByLabel('Room code').fill(` ${code.toLowerCase().slice(0, 3)} ${code.toLowerCase().slice(3)}`);
    await b.getByRole('button', { name: 'Join', exact: true }).click();
  } else {
    await b.goto(await a.getByLabel('Invite link').inputValue());
  }
  await b.getByLabel('Your name').fill('Bo');
  await b.getByRole('button', { name: 'Join' }).click();
  await expect(b.locator('.lc-roomcode')).toHaveText(code);
  await expect(a.locator('.lc-seats')).toContainText('Bo');
  return { a, b, ctxs: [ca, cb], code };
}

async function readyUp(d: Duel) {
  await d.a.getByRole('button', { name: 'I’m ready' }).click();
  await expect(d.b.locator('.lc-seats')).toContainText('Ready');
  await d.b.getByRole('button', { name: 'I’m ready' }).click();
  for (const p of [d.a, d.b]) {
    await expect(p.locator('.lc-count')).toBeVisible();
    await expect(p.locator('.lc-input')).toBeFocused();
  }
  for (const p of [d.a, d.b]) await expect(p.locator('.lc-count')).toBeHidden({ timeout: 5_000 });
}

const totals = async (p: Page) => (await p.locator('.lc-vtotal').allTextContents()).map(Number);

test('a real duel: shared board, simultaneous word, empty beat, reconnect after scoring, final totals, rematch', async ({ browser }) => {
  const d = await duel(browser, 'code');
  const { a, b } = d;
  await readyUp(d);

  // Beat 0: the same board on both phones, and both play the same word at once.
  let bd = await board(a);
  expect(await board(b)).toBe(bd);
  const runId = await a.locator('.lc-vbar').getAttribute('data-run');
  const w0 = legal(bd, new Set()).sort((x, y) => y.length - x.length)[0];
  await Promise.all([a.keyboard.type(w0), b.keyboard.type(w0)]);
  await Promise.all([a.keyboard.press('Enter'), b.keyboard.press('Enter')]);
  for (const p of [a, b]) await expect(p.locator('.lc-status')).toContainText(`${w0} +${points(bd, w0)}`);

  const extra = legal(bd, new Set([w0]))[0];
  await a.keyboard.type(extra);
  await a.keyboard.press('Enter');
  await expect(a.locator('.lc-vnote').first()).toHaveText('2 words');
  await expect(b.locator('.lc-vnote').nth(1)).toHaveText('Found a word');
  await expect(b.locator('.lc-reveal')).toHaveCount(0);

  // The reveal lists both of Ann's words and Bo's one word.
  bd = await nextBoard(a, bd);
  for (const p of [a, b]) await expect(p.locator('.lc-reveal')).toContainText(w0, { timeout: GRACE_MS + 2_000 });
  expect((await a.locator('.lc-reveal').textContent())!.split(w0).length - 1).toBe(2);

  // Beat 2: Ann scores then reloads. Her word count returns and Bo learns the word only at settlement.
  bd = await nextBoard(a, bd);
  const used = new Set([w0, extra]);
  const w2 = legal(bd, used)[0];
  await a.keyboard.type(w2);
  await a.keyboard.press('Enter');
  await expect(a.locator('.lc-status')).toContainText(`${w2} +`);
  await expect(b.locator('.lc-vnote').nth(1)).toHaveText('Found a word');
  await expect(b.locator('.lc-reveal')).toContainText('missed');
  await a.reload();
  await expect(a.locator('.lc-vnote').first()).toHaveText('1 word', { timeout: 3_000 });
  await expect(a.locator('.lc-net')).toHaveText('Online');
  bd = await nextBoard(b, bd);
  await expect(b.locator('.lc-reveal')).toContainText(w2, { timeout: GRACE_MS + 2_000 });

  // The rest runs to time with no words; both phones agree on the result.
  for (const p of [a, b]) await expect(p.locator('.lc-final')).toBeVisible({ timeout: MATCH_MS });
  const ta = await totals(a);
  const tb = await totals(b);
  expect(ta).toEqual([tb[1], tb[0]]);
  expect(ta[0]).toBeGreaterThan(ta[1]);
  await expect(a.locator('.lc-final')).toHaveText(`You win ${ta[0]} to ${ta[1]}`);
  await expect(b.locator('.lc-final')).toHaveText(`Ann wins ${ta[0]} to ${ta[1]}`);
  await expect(a.locator('.lc-beats tbody tr')).toHaveCount(15);

  // Rematch: both must agree; a fresh match with a different run and zeroed scores.
  await a.getByRole('button', { name: 'Rematch' }).click();
  await expect(b.getByRole('button', { name: 'Ann wants a rematch. Play again' })).toBeVisible();
  await b.getByRole('button', { name: 'Ann wants a rematch. Play again' }).click();
  for (const p of [a, b]) {
    await expect(p.locator('.lc-count')).toBeVisible();
    expect(await totals(p)).toEqual([0, 0]);
  }
  expect(await a.locator('.lc-vbar').getAttribute('data-run')).not.toBe(runId);
  for (const p of [a, b]) await expect(p.locator('.lc-count')).toBeHidden({ timeout: 5_000 });
  // The word list resets with the match: the earlier word can be played again if it fits.
  const nb = await board(a);
  const again = fits(nb, w0) ? w0 : legal(nb, new Set())[0];
  await a.keyboard.type(again);
  await a.keyboard.press('Enter');
  await expect(a.locator('.lc-status')).toContainText(`${again} +`);
  await Promise.all(d.ctxs.map((c) => c.close()));
});

test('join by invite link, and the room says when the other player leaves', async ({ browser }) => {
  const d = await duel(browser, 'url');
  await d.b.getByRole('button', { name: 'Leave room' }).click();
  await expect(d.b).toHaveURL(/\/lastcall\/versus$/);
  await expect(d.a.locator('.lc-seats')).toContainText('The other player left');
  // An unknown code is told apart from a full room.
  await d.b.goto(`${BASE}/r/QQQQQ`);
  await d.b.getByRole('button', { name: 'Join' }).click();
  await expect(d.b.getByRole('heading', { name: 'No room with that code' })).toBeVisible();
  await Promise.all(d.ctxs.map((c) => c.close()));
});
