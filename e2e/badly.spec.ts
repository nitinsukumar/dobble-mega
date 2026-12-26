import { expect, test, type Page } from '@playwright/test';
import { FILMS } from '../shared/badly/films.ts';

const SITE = 'http://127.0.0.1:8841';
const options = (page: Page) => page.getByRole('group', { name: 'Which film is it?' }).getByRole('button');
const film = async (page: Page) => {
  const clue = await page.getByRole('region', { name: 'Clues' }).getByRole('listitem').first().textContent();
  return FILMS.find((f) => f.clues[0] === clue)!;
};

test('a guest guesses films: fast is worth 3, waiting brings a clue, and three misses end it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(`${SITE}/badly/`);
  await page.getByRole('checkbox', { name: 'Tamil' }).check();
  await page.getByRole('checkbox', { name: 'English' }).uncheck();
  await page.getByRole('checkbox', { name: 'Hindi' }).uncheck();
  await page.screenshot({ path: 'test-results/badly-home.png' });
  await page.getByRole('button', { name: 'Play', exact: true }).click();

  const first = await film(page);
  expect(first.lang).toBe('tamil');
  await expect(options(page)).toHaveCount(4);
  await options(page).filter({ hasText: first.title }).first().click();
  await expect(page.getByRole('status')).toHaveText('+3');
  await expect(page.getByLabel('Score 3')).toBeVisible();

  // The next film: wait for all its clues, then for time to run out.
  await expect(page.getByLabel('Worth 3 now')).toBeVisible();
  await expect(page.getByLabel('Worth 1 now')).toBeVisible({ timeout: 12_000 });
  await page.screenshot({ path: 'test-results/badly-play.png' });
  for (const o of await options(page).all()) await expect(o).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('status')).toHaveText('Time’s up', { timeout: 6000 });
  await page.screenshot({ path: 'test-results/badly-miss.png' });

  for (const left of [1, 0]) {
    await expect(page.getByLabel('Worth 3 now')).toBeVisible();
    const f = await film(page);
    const all = await options(page).allTextContents();
    await options(page).nth(all.findIndex((t) => t !== f.title)).click();
    await expect(page.getByLabel(`${left} of 3 tickets left`)).toBeVisible();
  }
  await expect(page.getByRole('heading', { name: 'New best' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'The ones you missed' })).toBeVisible();
  await page.screenshot({ path: 'test-results/badly-over.png', fullPage: true });
  expect(await page.evaluate(() => localStorage.getItem('badly.best'))).toBe('3');
  await page.getByRole('button', { name: 'Go again' }).click();
  await expect(page.getByLabel('Score 0')).toBeVisible();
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

  // A refresh comes back to the same seat.
  await b.reload();
  await expect(b.getByText('Film 2 of 10')).toBeVisible();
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
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  // The longest clues in the set, on screen together.
  const long = [...FILMS].sort((x, y) => y.clues.join('').length - x.clues.join('').length)[0];
  await expect(page.getByLabel('Worth 1 now')).toBeVisible({ timeout: 12_000 });
  await page.evaluate((clues) => document.querySelectorAll('.bp-clues li').forEach((li, i) => (li.textContent = clues[i])), long.clues);
  await page.screenshot({ path: 'test-results/badly-small.png' });
  expect(await page.locator('.bp-screen').evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
  for (const o of await options(page).all()) await expect(o).toBeInViewport({ ratio: 1 });
});
