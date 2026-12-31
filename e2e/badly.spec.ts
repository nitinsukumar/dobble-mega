import { expect, test, type Page } from '@playwright/test';
import { FILMS } from '../shared/badly/films.ts';

const SITE = 'http://127.0.0.1:8841';
const options = (page: Page) => page.getByRole('group', { name: 'Which film is it?' }).getByRole('button');
const film = async (page: Page) => {
  const clue = await page.getByRole('region', { name: 'Clues' }).getByRole('listitem').first().textContent();
  return FILMS.find((f) => f.clues[0] === clue)!;
};

test('a guest plays 60 seconds: right answers count, wrong ones cost time, and clues come when asked', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 360, height: 640 });
  await page.clock.install();
  await page.goto(`${SITE}/badly/`);
  await page.getByRole('checkbox', { name: 'Tamil' }).check();
  await page.getByRole('checkbox', { name: 'English' }).uncheck();
  await page.getByRole('checkbox', { name: 'Hindi' }).uncheck();
  await page.screenshot({ path: 'test-results/badly-home.png' });
  await page.getByRole('button', { name: '60 seconds' }).click();

  const first = await film(page);
  expect(first.lang).toBe('tamil');
  const clues = page.getByRole('region', { name: 'Clues' }).getByRole('listitem');
  // Clues come only when asked for, however long you take.
  await page.clock.runFor(20_000);
  await expect(clues).toHaveCount(1);
  await page.getByRole('button', { name: 'Another clue' }).click();
  await page.screenshot({ path: 'test-results/badly-play.png' });
  await page.getByRole('button', { name: 'Another clue' }).click();
  await expect(clues).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Another clue' })).toBeHidden();
  await options(page).nth((await options(page).allTextContents()).indexOf(first.title)).click();
  await expect(page.getByRole('status')).toHaveText('Yes!');
  await expect(page.getByLabel('Score 1')).toBeVisible();
  await page.clock.runFor(800);

  const second = await film(page);
  const before = Number((await page.getByLabel(/seconds left/).textContent())!);
  const all = await options(page).allTextContents();
  await options(page).nth(all.findIndex((t) => t !== second.title)).click();
  await expect(page.getByRole('status')).toHaveText('No, −5 seconds');
  await page.screenshot({ path: 'test-results/badly-miss.png' });
  await page.clock.runFor(2100);
  expect(before - Number(await page.getByLabel(/seconds left/).textContent())).toBeGreaterThanOrEqual(5);

  await page.clock.runFor(60_000);
  await expect(page.getByRole('heading', { name: 'New best' })).toBeVisible();
  await expect(page.getByText('film in 60 seconds')).toBeVisible();
  await expect(page.getByRole('list').getByText(second.title, { exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/badly-over.png' });
  expect(await page.evaluate(() => localStorage.getItem('badly.best.60'))).toBe('1');
  await page.getByRole('button', { name: '2 minutes' }).click();
  await expect(page.getByLabel(/^1(20|19) seconds left/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('two phones share a room by link and race for the same film', async ({ browser }) => {
  const phone = async () => (await browser.newContext({ viewport: { width: 360, height: 640 } })).newPage();
  const [a, b] = [await phone(), await phone()];
  await a.goto(`${SITE}/badly/`);
  await a.getByRole('button', { name: 'Play with friends' }).click();
  await a.getByLabel('Your name').fill('Asha');
  await a.getByRole('button', { name: 'Make a new room' }).click();
  await expect(a.getByRole('heading', { name: /^Room [A-Z]{5}$/ })).toBeVisible();
  await expect(a.getByRole('button', { name: 'Waiting for a friend' })).toBeDisabled();

  await b.goto(a.url());
  await b.getByLabel('Your name').fill('Kabir');
  await b.getByRole('button', { name: 'Join the room' }).click();
  await expect(b.getByText('Waiting for Asha to start.')).toBeVisible();
  await expect(a.getByText('Kabir')).toBeVisible();
  await a.screenshot({ path: 'test-results/badly-room.png' });
  await a.getByRole('button', { name: 'Start' }).click();

  await expect(options(b)).toHaveCount(4);
  const f = await film(b);
  expect((await film(a)).id).toBe(f.id);
  await options(b).nth((await options(b).allTextContents()).indexOf(f.title)).click();
  await expect(b.getByRole('status')).toHaveText('You +3');
  await expect(a.getByRole('status')).toHaveText('Kabir +3');
  await a.screenshot({ path: 'test-results/badly-race.png' });

  // No time limit: every clue comes up and the film waits, until the host moves on.
  await expect(b.getByText('Film 2 of 10')).toBeVisible({ timeout: 10_000 });
  await expect(b.getByLabel('Worth 1 now')).toBeVisible({ timeout: 30_000 });
  await b.waitForTimeout(11_000);
  await expect(b.getByLabel('Worth 1 now')).toBeVisible();
  await a.screenshot({ path: 'test-results/badly-wait.png' });
  expect(await a.locator('.bp-screen').evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
  for (const o of await options(a).all()) await expect(o).toBeInViewport({ ratio: 1 });
  await a.getByRole('button', { name: 'Nobody knows? Show the answer' }).click();
  await expect(b.getByRole('status')).toHaveText('Nobody got it');

  // A refresh comes back to the same seat.
  await expect(b.getByText('Film 3 of 10')).toBeVisible({ timeout: 10_000 });
  await b.reload();
  await expect(b.getByText('Film 3 of 10')).toBeVisible();
  await expect(b.getByRole('list', { name: 'Scores' }).getByRole('listitem').first()).toHaveText(/You3/);
  await a.getByRole('button', { name: 'Leave' }).click();
  await expect(a.getByRole('heading', { name: 'Badly Put' })).toBeVisible();
  await a.context().close();
  await b.context().close();
});

test('it fits a small phone with every clue up', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`${SITE}/badly/`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: '2 minutes' }).click();
  // The longest clues in the set, on screen together.
  const long = [...FILMS].sort((x, y) => y.clues.join('').length - x.clues.join('').length)[0];
  await page.getByRole('button', { name: 'Another clue' }).click();
  await page.getByRole('button', { name: 'Another clue' }).click();
  await page.evaluate((clues) => document.querySelectorAll('.bp-clues li').forEach((li, i) => (li.textContent = clues[i])), long.clues);
  await page.waitForTimeout(700);
  await expect(page.getByRole('region', { name: 'Clues' }).getByRole('listitem').last()).toBeInViewport({ ratio: 1 });
  expect(await page.locator('.bp-screen').evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'test-results/badly-small.png' });
  expect(await page.locator('.bp-screen').evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
  for (const o of await options(page).all()) await expect(o).toBeInViewport({ ratio: 1 });
});
