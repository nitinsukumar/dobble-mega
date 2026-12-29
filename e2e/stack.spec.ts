import { expect, test, type Page } from '@playwright/test';
import { COLOURS, DEEP, LEVEL, numbered, solve, type Cols, type Level, type Move } from '../shared/stack/game.ts';

const SITE = 'http://127.0.0.1:8841';
const lanes = (page: Page, board: string) => page.getByRole('group', { name: board }).getByRole('button');

/** Reads a board off the page: the hoops' names, top first. */
async function read(page: Page, board: string, colours: number): Promise<Cols> {
  const used = Array<number>(colours).fill(0);
  const labels = await lanes(page, board).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!));
  return labels.map((l) => {
    const what = l.split(': ')[1];
    const names = what === 'empty' ? [] : what.startsWith('done') ? Array<string>(DEEP).fill(what.split(', ')[1]) : what.split(', ').reverse();
    return names.map((x) => {
      const c = COLOURS.indexOf(x);
      return c * DEEP + used[c]++;
    });
  });
}
async function play(page: Page, board: string, way: Move[]) {
  for (const [from, to] of way) {
    await lanes(page, board).nth(from).click();
    await lanes(page, board).nth(to).click();
  }
}
const start = async (page: Page, level: Level) => {
  await page.goto(`${SITE}/stack/`);
  await page.getByRole('button', { name: new RegExp(`^${LEVEL[level].name}`) }).click();
};

test('a guest sorts a board with no timer: tap, drag, undo, hint, come back later, and the next board follows', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${SITE}/stack/`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/stack-home.png', fullPage: true });
  await start(page, 'easy');
  const d = numbered('easy', 1);
  const way = solve(d.cols)!;
  const board = 'Easy board 1';
  expect(await read(page, board, 5)).toHaveLength(7);
  const before = await lanes(page, board).nth(way[0][0]).getAttribute('aria-label');

  // Tap to lift, tap again to put it back; nothing has moved.
  await lanes(page, board).nth(way[0][0]).click();
  await expect(lanes(page, board).nth(way[0][0])).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(250);
  await page.screenshot({ path: 'test-results/stack-lift.png' });
  await lanes(page, board).nth(way[0][0]).click();
  await expect(lanes(page, board).nth(way[0][0])).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByLabel('0 moves, target')).toBeVisible();

  // Drag across.
  const box = async (i: number) => (await lanes(page, board).nth(i).boundingBox())!;
  const [a, b] = [await box(way[0][0]), await box(way[0][1])];
  await page.mouse.move(a.x + a.width / 2, a.y + a.height * 0.7);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.6, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByLabel('1 moves, target')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(lanes(page, board).nth(way[0][0])).toHaveAttribute('aria-label', before!);

  // A hoop can't go on another colour.
  const tops = d.cols.slice(0, 5).map((c) => Math.floor(c.at(-1)! / DEEP));
  const other = tops.findIndex((c) => c !== tops[0]);
  await lanes(page, board).nth(0).click();
  await lanes(page, board).nth(other).click();
  await expect(page.getByRole('status')).toHaveText(/own colour, or on an empty post/);
  await lanes(page, board).nth(other).click();

  await page.getByRole('button', { name: 'Hint' }).click();
  await expect(page.locator('[data-hint=from]')).toHaveCount(1);
  await expect(page.locator('[data-hint=to]')).toHaveCount(1);

  // Half way, leave, and carry on from the same place.
  const half = Math.floor(way.length / 2);
  await play(page, board, way.slice(0, half));
  await page.reload();
  await expect(page.getByRole('button', { name: /^Easy.*Carry on with board 1/ })).toBeVisible();
  await start(page, 'easy');
  await expect(page.getByLabel(`${half} moves, target`)).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/stack-half.png' });
  await play(page, board, way.slice(half));
  await expect(page.getByRole('heading', { name: 'Perfect!' })).toBeVisible();
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'test-results/stack-done.png' });
  expect(await page.evaluate(() => localStorage.getItem('stack.done.easy'))).toBe('1');
  await page.getByRole('button', { name: 'Next board' }).click();
  await expect(page.getByRole('heading', { name: 'Easy 2' })).toBeVisible();
  await expect(page.getByLabel('0 moves, target')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the keyboard can play', async ({ page }) => {
  await start(page, 'medium');
  const [from, to] = solve(numbered('medium', 1).cols)![0];
  await lanes(page, 'Medium board 1').nth(from).press('Enter');
  await expect(lanes(page, 'Medium board 1').nth(from)).toHaveAttribute('aria-pressed', 'true');
  await lanes(page, 'Medium board 1').nth(to).press('Space');
  await expect(page.getByLabel('1 moves, target')).toBeVisible();
});

test('two phones race on the same board by link, and a refresh keeps your hoops', async ({ browser }) => {
  const phone = async () => (await browser.newContext({ viewport: { width: 375, height: 667 } })).newPage();
  const [a, b] = [await phone(), await phone()];
  await a.goto(`${SITE}/stack/`);
  await a.getByRole('button', { name: 'Two players' }).click();
  await a.waitForTimeout(200);
  await a.screenshot({ path: 'test-results/stack-two.png', fullPage: true });
  await a.getByRole('radio', { name: 'Easy' }).check();
  await a.getByLabel('Your name').fill('Asha');
  await a.getByRole('button', { name: 'Make a room' }).click();
  await expect(a.getByRole('heading', { name: /^Room [A-Z]{5}$/ })).toBeVisible();
  await expect(a.getByRole('button', { name: 'Waiting for the other player' })).toBeDisabled();
  await b.goto(a.url());
  await b.getByLabel('Your name').fill('Kabir');
  await b.getByRole('button', { name: 'Join the room' }).click();
  await expect(b.getByRole('button', { name: 'Start the race' })).toBeEnabled();
  await a.screenshot({ path: 'test-results/stack-room.png' });
  await a.getByRole('button', { name: 'Start the race' }).click();

  const mine = 'Your board';
  await expect(lanes(a, mine)).toHaveCount(7);
  await a.waitForTimeout(500);
  await a.screenshot({ path: 'test-results/stack-count.png' });
  await expect(lanes(a, mine).first()).not.toHaveAttribute('aria-disabled', 'true');
  await expect(lanes(b, mine).first()).not.toHaveAttribute('aria-disabled', 'true');
  const cols = await read(a, mine, 5);
  expect(await read(b, mine, 5)).toEqual(cols);
  const way = solve(cols)!;

  await play(a, mine, way.slice(0, 6));
  const then = await read(a, mine, 5);
  await expect.poll(() => read(b, 'Asha’s board', 5)).toEqual(then);
  await a.reload();
  await expect(lanes(a, mine)).toHaveCount(7);
  expect(await read(a, mine, 5)).toEqual(then);
  await play(b, mine, way.slice(0, -1));
  await b.waitForTimeout(400);
  await b.screenshot({ path: 'test-results/stack-race.png' });
  await play(b, mine, way.slice(-1));
  await expect(b.getByRole('heading', { name: 'You win!' })).toBeVisible();
  await expect(a.getByRole('heading', { name: 'Kabir won' })).toBeVisible();
  await a.screenshot({ path: 'test-results/stack-lost.png' });
  await a.getByRole('button', { name: 'Race again' }).click();
  await expect(b.getByRole('heading', { name: 'Easy race' })).toBeVisible();
  await b.getByRole('button', { name: 'Leave' }).click();
  await expect(a.getByRole('heading', { name: /^Room/ })).toBeVisible();
  await a.context().close();
  await b.context().close();
});

test('two people race on one phone, each from their own end', async ({ page }) => {
  await page.goto(`${SITE}/stack/`);
  await page.getByRole('button', { name: 'Two players' }).click();
  await page.getByRole('radio', { name: 'Medium' }).check();
  await page.getByRole('button', { name: 'Race on this phone' }).click();
  const [one, two] = ['Player 1, board', 'Player 2, board'];
  await expect(lanes(page, one).first()).not.toHaveAttribute('aria-disabled', 'true');
  const cols = await read(page, one, 6);
  expect(await read(page, two, 6)).toEqual(cols);
  const way = solve(cols)!;

  // The far player drags upside down.
  const at = async (i: number) => {
    const r = (await lanes(page, two).nth(i).boundingBox())!;
    return [r.x + r.width / 2, r.y + r.height / 2] as const;
  };
  const [from, to] = [await at(way[0][0]), await at(way[0][1])];
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 5 });
  await page.waitForTimeout(100);
  await page.screenshot({ path: 'test-results/stack-table.png' });
  await page.mouse.up();
  await play(page, one, way.slice(0, 3));
  await play(page, two, way.slice(1));
  await expect(page.getByRole('region', { name: 'Player 2' }).getByRole('status')).toHaveText('You win!');
  await expect(page.getByRole('region', { name: 'Player 1' }).getByRole('status')).toHaveText(/^Beaten with \d of 6 done$/);
  await expect(page.getByLabel('Player 1 has 0 wins, player 2 has 1')).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'test-results/stack-table-won.png' });
  await page.getByRole('button', { name: 'Race again' }).click();
  await expect(lanes(page, one).first()).not.toHaveAttribute('aria-disabled', 'true');
  expect(await read(page, one, 6)).not.toEqual(cols);
});

for (const [w, h] of [[320, 568], [844, 390], [1280, 800]] as const) {
  test(`hard, and a race on one screen, fit ${w} by ${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await start(page, 'hard');
    await expect(lanes(page, 'Hard board 1')).toHaveCount(10);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `test-results/stack-hard-${w}.png` });
    for (const x of ['Undo', 'Hint', 'Start again']) await expect(page.getByRole('button', { name: x })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('group', { name: 'Hard board 1' })).toBeInViewport({ ratio: 0.99 });
    await page.goto(`${SITE}/stack/`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    await page.getByRole('button', { name: 'Two players' }).click();
    await page.getByRole('radio', { name: 'Hard' }).check();
    await page.getByRole('button', { name: 'Race on this phone' }).click();
    await page.waitForTimeout(3200);
    await page.screenshot({ path: `test-results/stack-table-${w}.png` });
    for (const g of ['Player 1, board', 'Player 2, board']) await expect(page.getByRole('group', { name: g })).toBeInViewport({ ratio: 0.99 });
    for (const u of await page.getByRole('button', { name: 'Undo' }).all()) await expect(u).toBeInViewport({ ratio: 1 });
  });
}
