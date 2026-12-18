import { expect, test, type Page } from '@playwright/test';
import { startOf, step, type Tap } from '../shared/pocket.ts';
import { example, lex, packPresent, pathBoard, pathBoards, pathRoute, SKIP_REASON } from './pack.ts';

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

test.describe('tutorial and example', () => {
  test('the bakery tutorial, tapped through to the win', async ({ page }) => {
    await fresh(page, { tutorialSeen: false });
    await page.goto(`${BASE}/`); // not seen yet: the path sends a new player to the tutorial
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
    // Winning marks the tutorial as seen: the front page is now the path, with Continue pointing at #1.
    await page.goto(`${BASE}/`);
    await expect(page.getByRole('link', { name: 'Continue → #1' })).toBeVisible();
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

const PROGRESS = 'pocket.progress.v1';
type Stored = { solved: Record<string, { at: number; swaps: number; par: number | null; assisted: boolean }>; bestUnassisted: Record<string, number> };
const progress = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{"solved":{},"bestUnassisted":{}}') as Stored, PROGRESS);
const chip = (page: Page) => page.locator('.pl-meta .pl-chip').first();
const solvedHeader = (page: Page) => page.locator('.pl-prog');

test.describe('the path', () => {
  test('Continue opens #1, and solving it offers the next puzzle, which opens at once', async ({ page }) => {
    await fresh(page);
    await page.goto(`${BASE}/`);
    await expect(solvedHeader(page)).toHaveText('0 of 600 solved · 0 perfect');
    await page.getByRole('link', { name: 'Continue → #1' }).click();
    await expect(page).toHaveURL(new RegExp(`/pocket/play/${pathBoard(1).id}$`));
    await expect(chip(page)).toHaveText('#1 · Easy');
    await expect(page.locator('.pl-theme-name')).toBeVisible();
    expect(await faces(page)).toBe(rowsOf(pathBoard(1).words));
    // No daily, date or streak wording anywhere on the board page.
    expect(await page.locator('.pl main').innerText()).not.toMatch(/daily|today|streak|\bDay \d/i);

    await play(page, pathRoute(1));
    await expect(page.locator('.pl-result')).toBeVisible();
    const next = page.getByRole('link', { name: 'Next puzzle →' });
    await expect(next).toBeVisible();
    // The next board was prefetched: tapping Next must show it on the first frame, never a "Loading…" line.
    await page.evaluate(() => {
      const w = window as unknown as { __sawLoading: boolean };
      w.__sawLoading = false;
      new MutationObserver(() => {
        if (document.body.innerText.includes('Loading')) w.__sawLoading = true;
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await next.click();
    await expect(chip(page)).toHaveText('#2 · Easy', { timeout: 2000 });
    expect(await page.evaluate(() => (window as unknown as { __sawLoading: boolean }).__sawLoading)).toBe(false);
    await expect(page.locator('.pl-tile').first()).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/pocket/play/${pathBoard(2).id}$`));
    expect(await faces(page)).toBe(rowsOf(pathBoard(2).words));
    await expect(page.locator('.pl-count b')).toHaveText('0');
  });

  test('the path shows what is solved, and Continue moves on', async ({ page }) => {
    await fresh(page);
    await page.goto(`${BASE}/play/${pathBoard(1).id}`);
    await page.waitForSelector('.pl-tile');
    await play(page, pathRoute(1));
    await expect(page.locator('.pl-result')).toBeVisible();
    await expect(page.locator('.pl-result .pl-badge.perfect:not(.pl-best-new)')).toBeVisible();
    await page.getByRole('link', { name: 'Back to path' }).click();
    await expect(page).toHaveURL(/\/pocket\/$/);
    await expect(solvedHeader(page)).toHaveText('1 of 600 solved · 1 perfect');
    await expect(page.locator('.pl-node').first()).toHaveClass(/done/);
    await expect(page.locator('.pl-node').first()).toHaveClass(/perfect/);
    await expect(page.locator('.pl-node').first()).toContainText('★');
    await expect(page.locator('.pl-node.next')).toHaveCount(1);
    await expect(page.locator('.pl-node.next .pl-node-n')).toHaveText('2');
    await expect(page.getByRole('link', { name: 'Continue → #2' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Easy 1\/250$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Hard 0\/100$/ })).toBeVisible();
    // Every node is a comfortable tap target.
    const small = await page.locator('.pl-node').evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5; }).length);
    expect(small).toBe(0);
  });

  test('a reload mid-board restores it, and it plays on to the end', async ({ page }) => {
    await fresh(page);
    await page.goto(`${BASE}/play/${pathBoard(1).id}`);
    await page.waitForSelector('.pl-tile');
    const route = pathRoute(1);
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
    // The path marks it as started.
    await page.goto(`${BASE}/`);
    await expect(page.locator('.pl-node.next')).toContainText('◐');
    await page.getByRole('link', { name: 'Continue → #1' }).click();
    await expect(page.locator('.pl-count b')).toHaveText('2');
    await play(page, route.slice(2));
    await expect(page.locator('.pl-result')).toBeVisible();
  });

  test('replaying a solved board does not change the solved count', async ({ page }) => {
    await fresh(page);
    await page.goto(`${BASE}/play/${pathBoard(1).id}`);
    await page.waitForSelector('.pl-tile');
    const route = pathRoute(1);
    await play(page, route);
    await expect(page.locator('.pl-result')).toBeVisible();
    const first = await progress(page);
    expect(Object.keys(first.solved)).toEqual([pathBoard(1).id]);
    await page.getByRole('button', { name: 'Play again' }).click();
    await expect(page.locator('.pl-chip.practice')).toBeVisible();
    await play(page, route);
    await expect(page.locator('.pl-result .pl-badge', { hasText: 'Practice' })).toBeVisible();
    const again = await progress(page);
    expect(Object.keys(again.solved)).toHaveLength(1);
    expect(again.solved[pathBoard(1).id].at).toBe(first.solved[pathBoard(1).id].at);
    // After a reload the board still counts once, and the path says so.
    await page.goto(`${BASE}/`);
    await expect(solvedHeader(page)).toContainText('1 of 600 solved');
  });

  test('an undo-assisted solve is solved, not perfect', async ({ page }) => {
    await fresh(page);
    await page.goto(`${BASE}/play/${pathBoard(1).id}`);
    await page.waitForSelector('.pl-tile');
    const route = pathRoute(1);
    await tile(page, route[0]).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.pl-count b')).toHaveText('0');
    await play(page, route);
    await expect(page.locator('.pl-result .pl-badge', { hasText: 'Used help' })).toBeVisible();
    await expect(page.locator('.pl-result .pl-badge.perfect:not(.pl-best-new)')).toHaveCount(0);
    await page.getByRole('link', { name: 'Back to path' }).click();
    await expect(solvedHeader(page)).toHaveText('1 of 600 solved · 0 perfect');
    await expect(page.locator('.pl-node').first()).toHaveClass(/solved/);
    await expect(page.locator('.pl-node').first()).not.toHaveClass(/perfect/);
    await expect(page.locator('.pl-node').first()).toContainText('✓');
  });

  test('every puzzle is open: a Hard node opens, and old routes go home', async ({ page }) => {
    await fresh(page);
    await page.goto(`${BASE}/`);
    await page.getByRole('button', { name: /^Hard/ }).click();
    const first = pathBoards().filter((p) => p.difficulty === 'hard')[0];
    expect(pathBoard(501).id).toBe(first.id);
    await page.getByRole('link', { name: /^Puzzle 501, Hard/ }).click();
    await expect(page).toHaveURL(new RegExp(`/pocket/play/${first.id}$`));
    await expect(chip(page)).toHaveText('#501 · Hard');
    expect(await faces(page)).toBe(rowsOf(first.words));
    // The last one too.
    await page.goto(`${BASE}/play/${pathBoard(600).id}`);
    await expect(chip(page)).toHaveText('#600 · Hard');
    // The archive and dated play routes are gone: both land on the path.
    await page.goto(`${BASE}/archive`);
    await expect(page).toHaveURL(/\/pocket\/$/);
    await page.goto(`${BASE}/play/2026-01-01`);
    await expect(page).toHaveURL(/\/pocket\/$/);
    await expect(page.getByRole('link', { name: 'Continue → #1' })).toBeVisible();
  });

  test('a duel board is not on the path', async ({ page }) => {
    await fresh(page);
    const r = await page.request.get(`${BASE}/api/board/DUEL-001`);
    expect(r.status()).toBe(404);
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
