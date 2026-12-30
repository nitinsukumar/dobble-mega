import { expect, test, type Page } from '@playwright/test';

// Made-up players: the real library isn't in the repo.
const ROWS = [
  { id: 'a', name: 'Ada Opener', country: 'Northland', role: 'batter', bat: 90, bowl: 5, guess: false },
  { id: 'b', name: 'Bo Quick', country: 'Southland', role: 'bowler', bat: 12, bowl: 80, guess: true },
];
const season = { format: 'odi', level: 'international', matches: 10, innings: 10, outs: 8, runs: 480, balls: 500, bowled: 0, cost: 0, wickets: 0, fives: 0, caught: 3, stumped: 0 };
const ADA = {
  ...ROWS[0], fullName: null, born: '1990-01-01', birthPlace: null, hand: 'L', arm: null, bowls: null, height: 180, first: 2014, last: 2016,
  ratings: [2014, 2015, 2016].map((year, i) => ({ year, format: 'odi', bat: 80 + i * 5, bowl: 5, avg: 50, sr: 95, bavg: 40, econ: 6, guess: false })),
  career: { odi: { m: 40, runs: 1900, avg: 47.5, wkts: 0 } },
  seasons: [{ ...season, year: 2015 }], splits: [{ format: 'odi', side: 'bat', what: 'pace', balls: 300, runs: 300, outs: 5 }, { format: 'odi', side: 'bat', what: 'spin', balls: 200, runs: 180, outs: 3 }],
  teams: [{ team: 'Northland', level: 'international', from: 2014, to: 2016 }],
};

async function open(page: Page, status = 200) {
  await page.addInitScript(() => localStorage.setItem('glint.session', JSON.stringify({ token: 't', user: { id: 1, name: 'Host', createdAt: 0, isAdmin: true } })));
  await page.route('**/innings/api/**', (route) => {
    const url = new URL(route.request().url());
    if (status !== 200) return route.fulfill({ status, json: { error: 'The Long Innings is private for now. Ask the host to let you in.' } });
    const end = url.pathname.replace('/innings/api/', '');
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const body = { about: { matches: 2, players: 2, upTo: '2026-12-21' }, players: { rows: ROWS.filter((r) => r.name.toLowerCase().includes(q)), more: false }, 'players/a': ADA, teams: { teams: [{ team: 'India', level: 'international' }, { team: 'Northland', level: 'international' }] }, squad: { rows: ROWS.map((r, i) => ({ ...r, matches: i ? 0 : 4, sure: !i })) } }[end];
    return route.fulfill(body ? { json: body } : { status: 404, json: { error: 'No player by that name.' } });
  });
  await page.goto('/innings/#players');
}

test.use({ baseURL: 'http://127.0.0.1:8841' });

test('looks up a player, reads their years, and comes back to the list', async ({ page }) => {
  await open(page);
  await expect(page.locator('.in-rows li')).toHaveCount(2);
  await page.getByLabel('Name').fill('ada');
  await expect(page.locator('.in-rows li')).toHaveCount(1);
  await page.getByRole('button', { name: /Ada Opener/ }).click();
  await expect(page.getByRole('heading', { name: 'Ada Opener' })).toBeVisible();
  const years = page.getByRole('slider', { name: 'Year' });
  await expect(years).toHaveAttribute('aria-valuenow', '2016');
  await years.press('ArrowLeft');
  await expect(years).toHaveAttribute('aria-valuetext', '2015: batting 85, bowling 5');
  await expect(page.getByRole('row', { name: /For country 10 480 60.0/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /ODIs 40 1,900 47.5/ })).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Name')).toHaveValue('ada');
  await page.getByRole('radio', { name: 'Teams' }).click();
  await expect(page.getByText('4 matches')).toBeVisible();
  await expect(page.getByText(/not because we hold a scorecard/)).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Players and teams' })).toBeVisible();
});

test('keeps out anyone who isn’t signed in or hasn’t been let in', async ({ page }) => {
  await page.goto('/innings/#players');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.locator('.in-rows')).toHaveCount(0);
  await page.goto('about:blank');
  await open(page, 403);
  await expect(page.getByRole('alert')).toContainText('Ask the host to let you in');
});
