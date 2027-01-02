import { expect, test, type Page } from '@playwright/test';
import { fill, type Candidate } from '../shared/innings/eleven.ts';
import type { Famous } from '../shared/innings/famous.ts';
import type { Format } from '../shared/innings/library.ts';
import type { Career } from '../shared/innings/career.ts';
import type { SeasonPack, Side } from '../shared/innings/world.ts';

// Made-up players throughout: the real library isn't in the repo.
const side = (name: string, p: number): Side => ({ name, power: { test: p, odi: p, t20: p }, ground: `${name} Oval`, pitch: 'true' });
const pack = (year: number): SeasonPack => ({
  year, country: 'India', clubs: ['Mumbai', 'Delhi', 'Tamil Nadu', 'Karnataka', 'Punjab', 'Bengal', 'Kerala', 'Baroda'].map((n) => side(n, 60)), nations: ['India', 'Australia', 'England', 'Pakistan', 'Sri Lanka', 'New Zealand'].map((n) => side(n, 75)),
  leagues: [], tours: [], grounds: [{ name: 'City Ground', city: 'Kolkata', home: 'India', matches: 90, spin: 0.5, runs: 300, pitch: 'true' }],
});
const squad = (team: string, year: number, f: Format): Candidate[] => fill(team, 'India', year, f, []);
const ids = (t: string, y: number) => squad(t, y, 't20').map((c) => c.id).slice(0, 11);
/** The last over of a chase, to bat in or to bowl. */
const famous = (bowling = false): Famous => {
  const [a, b] = [ids('Reds', 2016), ids('Blues', 2016)];
  const bat = (id: string, runs: number, out = false) => ({ id, runs, balls: 12, fours: 1, sixes: 0, out: out ? 'b Someone' : null, how: out ? ('bowled' as const) : null });
  const blank = { extras: { wide: 0, 'no-ball': 0, bye: 0, 'leg bye': 0 }, striker: null, partner: null, bowler: null, last: null, next: null, stand: { runs: 0, balls: 0 }, falls: [], overs: [], age: 0, over: [], free: false, why: null, bowl: [] };
  return {
    id: 'one', title: 'Last over', year: 2016, day: '2016-04-03', kind: 't20', overs: 20, event: '', stage: '', ground: 'City Ground', pitch: 'true', sky: 'night', side: bowling ? 1 : 0, me: bowling ? b[10]! : a[6]!, goal: 'win', real: 'Reds won by 4 wickets', did: '34* from 10 balls', left: 6, toss: { won: 0, chose: 'bowl' },
    teams: [{ name: 'Reds', ids: a }, { name: 'Blues', ids: b }],
    innings: [{ ...blank, side: 1, runs: 155, wickets: 0, balls: 120, target: null, why: 'overs', bat: [bat(b[0]!, 80), bat(b[1]!, 75)] }, { ...blank, side: 0, runs: 150, wickets: 6, balls: 114, target: 156, bat: [...a.slice(0, 6).map((x) => bat(x, 10, true)), bat(a[6]!, 10), bat(a[7]!, 80)], striker: a[6]!, partner: a[7]!, bowler: bowling ? b[10]! : null }],
  };
};

/** The game's server, with an account's saves held in memory. */
async function serve(page: Page, bowling = false) {
  const saves = new Map<number, { rev: number; name: string; about: string; data: unknown }>();
  const stars: Record<string, number> = {};
  await page.addInitScript(() => localStorage.setItem('glint.session', JSON.stringify({ token: 't', user: { id: 1, name: 'Host', createdAt: 0, isAdmin: true } })));
  await page.route('**/innings/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const [what, id, more] = url.pathname.replace('/innings/api/', '').split('/');
    const q = (k: string) => url.searchParams.get(k) ?? '';
    const send = (json: unknown, status = 200) => route.fulfill({ status, json });
    if (what === 'about') return send({ matches: 2, players: 2, upTo: '2026-12-21' });
    if (what === 'season') return send(pack(Number(q('year'))));
    if (what === 'candidates') return send({ squad: squad(q('team'), Number(q('year')), q('format') as Format) });
    if (what === 'famous' && more) { stars[id!] = Math.max(stars[id!] ?? 0, (req.postDataJSON() as { stars: number }).stars); return send({ ok: true }); }
    if (what === 'famous' && id) return send({ match: famous(bowling), squads: [squad('Reds', 2016, 't20').slice(0, 11), squad('Blues', 2016, 't20').slice(0, 11)] });
    if (what === 'famous') return send({ rows: [{ id: 'one', title: 'Last over', year: 2016, kind: 't20', sides: ['Reds', 'Blues'], who: 'Someone', ground: 'City Ground', job: 'Make 6 from 6 balls', stars: stars.one ?? 0 }] });
    if (what === 'saves' && !id) return send({ saves: [...saves].map(([slot, s]) => ({ id: slot, slot, name: s.name, about: s.about, rev: s.rev, at: Date.now(), deleted: null })) });
    if (what === 'saves' && req.method() === 'PUT') {
      const b = req.postDataJSON() as { base: number; name: string; about: string; data: unknown };
      const was = saves.get(Number(id));
      if ((was?.rev ?? 0) !== b.base) return send({ error: 'moved on', rev: was?.rev }, 409);
      saves.set(Number(id), { rev: b.base + 1, name: b.name, about: b.about, data: b.data });
      return send({ rev: b.base + 1 });
    }
    if (what === 'saves') { const s = saves.get(Number(id)); return s ? send({ ...s, at: Date.now() }) : send({ error: 'Nothing there' }, 404); }
    return send({ error: 'No' }, 404);
  });
  return { saves, stars };
}
test.use({ baseURL: 'http://127.0.0.1:8841' });

const begin = async (page: Page) => {
  await page.goto('/innings/#new/player');
  await page.getByLabel('Name', { exact: true }).fill('Asha Rao');
  await page.getByRole('button', { name: 'Start your career' }).click();
  await page.getByRole('button', { name: 'Start 2008' }).click();
  await expect(page.getByRole('heading', { name: 'Asha Rao' })).toBeVisible();
};

test('starts a career, plays a match without watching, and it’s all there on another phone', async ({ page, browser }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { saves } = await serve(page);
  await begin(page);
  for (const t of ['Train', 'Life', 'Diary', 'Record', 'Next']) await page.getByRole('tab', { name: t }).click();
  await page.getByRole('button', { name: 'Play it out without you watching' }).click();
  await expect(page.getByRole('heading', { name: /^(Won|Lost|Drawn|A draw|Match drawn|Tied)/ })).toBeVisible();
  await page.getByRole('button', { name: 'Carry on' }).click();
  await page.getByRole('tab', { name: 'Record' }).click();
  await expect(page.getByText('Nothing yet. It starts with one match.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save and leave' }).click();
  await expect.poll(() => saves.size).toBe(1);
  await expect.poll(() => (saves.get(1)!.data as { career: { stats: { club: { odi: { m: number }; test: { m: number }; t20: { m: number } } } } }).career.stats.club).toBeTruthy();

  const other = await browser.newPage({ baseURL: 'http://127.0.0.1:8841', viewport: { width: 320, height: 640 } });
  const there = await serve(other);
  there.saves.set(1, structuredClone(saves.get(1)!));
  await other.goto('/innings/');
  await other.getByRole('button', { name: /^Asha Rao/ }).click();
  await expect(other.getByRole('heading', { name: 'Asha Rao' })).toBeVisible();
  expect(await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off a small screen').toBe(true);
  await other.close();
  expect(errors).toEqual([]);
});


/** A career that's already come into some money, opened again. */
const richer = async (page: Page, saves: Map<number, { rev: number; name: string; about: string; data: unknown }>, change: (c: Career) => void) => {
  await page.getByRole('button', { name: 'Save and leave' }).click();
  await expect.poll(() => saves.size).toBe(1);
  const s = saves.get(1)!;
  change((s.data as { career: Career }).career);
  saves.set(1, { ...s, rev: s.rev + 1 });
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k !== 'glint.session') localStorage.removeItem(k); indexedDB.databases?.().then((l) => l.forEach((d) => d.name && indexedDB.deleteDatabase(d.name))); });
  await page.waitForLoadState('networkidle');
  await page.goto('/innings/?again');
  await page.getByRole('button', { name: /^Asha Rao/ }).click();
  await expect(page.getByRole('heading', { name: 'Asha Rao' })).toBeVisible();
  await page.getByRole('tab', { name: 'Life' }).click();
};
const fits = async (page: Page, what: string) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 780 });
    expect(await page.evaluate(() => { const box = document.querySelector('.in-career')!; return Math.max(document.documentElement.scrollWidth - innerWidth, box.scrollWidth - box.clientWidth); }), `${what} at ${width}`).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => [...document.querySelectorAll('.in-tabs button')].filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.textContent)), `tabs at ${width}`).toEqual([]);
  }
  await page.screenshot({ path: `test-results/life/${what}.png`, fullPage: true });
};

test('hires a coach by haggling, and lets them go', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { saves } = await serve(page);
  await begin(page);
  await richer(page, saves, (c) => { c.cash = 400_000; });
  await page.getByRole('tab', { name: 'People' }).click();
  await fits(page, 'people-none');
  const coach = page.locator('.in-buy', { hasText: 'Batting coach' });
  await coach.getByRole('button', { name: 'See who’s available' }).click();
  await fits(page, 'market');
  await page.getByRole('button', { name: /^Talk/ }).first().click();
  await page.getByRole('slider', { name: 'Your offer' }).fill('0');
  await page.getByRole('button', { name: /^Offer/ }).click();
  await expect(page.getByRole('status')).toContainText(/insulted|leaves|Not enough/);
  await fits(page, 'talk');
  await page.getByRole('button', { name: /^Meet their price/ }).click();
  await page.getByRole('button', { name: /^Offer/ }).click();
  await expect(coach.getByText(/a year until the end of/)).toBeVisible();
  await fits(page, 'people-one');
  await coach.getByRole('button', { name: /^Let .* go/ }).click();
  await coach.getByRole('button', { name: 'Yes, let them go' }).click();
  await expect(coach.getByRole('button', { name: 'See who’s available' })).toBeVisible();
  expect(errors).toEqual([]);
});
test('buys a home, saves, invests and opens an academy', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { saves } = await serve(page);
  await begin(page);
  await richer(page, saves, (c) => { c.cash = 3_000_000; c.caps.test = 60; c.sponsors = [{ name: 'Lotus Bank', fee: 90_000, until: 2010, goal: { kind: 'runs', n: 600, from: 0, due: 2008 } }]; c.asks = [{ id: 901, kind: 'sponsor', title: 'Harbour Watches want to sponsor you', text: '$60k a year.', yes: 'Sign', no: 'Turn it down', more: 'Ask for more', data: { name: 'Harbour Watches', fee: 60_000, kind: 'runs', n: 500 } }]; });
  await page.getByRole('tab', { name: 'Home' }).click();
  await page.locator('.in-buy', { hasText: 'A flat of your own' }).getByRole('button').click();
  await expect(page.locator('.in-mine', { hasText: 'A flat of your own' })).toBeVisible();
  await fits(page, 'home');
  await page.getByRole('tab', { name: 'Money' }).click();
  await page.locator('.in-buy', { hasText: 'Savings:' }).getByRole('button', { name: /^Put in/ }).click();
  await expect(page.getByText(/^Savings: \$[1-9]/)).toBeVisible();
  await page.locator('.in-buy', { hasText: 'Restaurant' }).getByRole('button').click();
  await expect(page.locator('.in-buy', { hasText: 'Restaurant' })).toContainText('You paid $110k');
  await fits(page, 'money');
  await page.getByRole('tab', { name: 'Academy' }).click();
  await page.getByRole('button', { name: /Two nets and a coach/ }).click();
  await page.getByRole('button', { name: /^Spend a day with/ }).first().click();
  await fits(page, 'academy');
  await page.getByRole('tab', { name: 'Next' }).click();
  await fits(page, 'next');
  await page.getByRole('button', { name: 'Ask for more' }).click();
  await expect(page.getByRole('status').first()).toContainText(/go to|gone elsewhere|as high/);
  expect(errors).toEqual([]);
});

test('a captain’s puzzle: move a fielder, bowl, and the skill grows', async ({ page }) => {
  await serve(page);
  await begin(page);
  await page.getByRole('tab', { name: 'Train' }).click();
  await page.getByRole('button', { name: /Captain’s puzzle/ }).click();
  await page.getByRole('button', { name: 'Captain’s puzzle, Club' }).click();
  await expect(page.getByText('After a gold')).toBeVisible();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  for (let n = 1; n <= 3; n++) {
    await expect(page.getByRole('heading', { name: `Batter ${n} of 3` })).toBeVisible();
    await page.locator('.in-place g').first().press('ArrowLeft');
    await page.getByRole('button', { name: 'Bowl to them' }).click();
    await expect(page.getByText(/out of 100/)).toBeVisible();
    await page.getByRole('button', { name: n < 3 ? 'Next batter' : /./ }).last().click();
  }
  await expect(page.getByRole('dialog', { name: 'How it went' })).toContainText(/puzzle is up \d+ to \d+/);
  // Again, for nothing: no day goes by, and nothing is earned.
  await page.getByRole('button', { name: 'Again, as free practice' }).click();
  await expect(page.getByRole('heading', { name: 'Batter 1 of 3' })).toBeVisible();
  for (let n = 1; n <= 3; n++) {
    await page.getByRole('button', { name: 'Bowl to them' }).click();
    await page.getByRole('button', { name: n < 3 ? 'Next batter' : /./ }).last().click();
  }
  await expect(page.getByRole('dialog', { name: 'How it went' })).toContainText('earned nothing');
});

test('takes over a famous match in the last over, and can come back to it', async ({ page }) => {
  await serve(page);
  await page.goto('/innings/#famous');
  await page.getByRole('button', { name: /Last over/ }).click();
  await expect(page.getByText(/Reds are 150 for 6 after 19.0 overs, chasing 156/)).toBeVisible();
  await page.getByRole('button', { name: 'Take over' }).click();
  await expect(page.locator('.in-score')).toContainText('150/6', { timeout: 40_000 });
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.reload();
  await page.goto('/innings/#famous');
  await page.getByRole('button', { name: 'Carry on: Last over' }).click();
  await expect(page.locator('.in-score')).toContainText('150/6', { timeout: 40_000 });
});

test('bowls in a match with a plan and a confidence meter, and can skip the rest of the over', async ({ page }) => {
  await serve(page, true);
  await page.goto('/innings/#famous');
  await page.getByRole('button', { name: /Last over/ }).click();
  await page.getByRole('button', { name: 'Take over' }).click();
  await expect(page.locator('.in-plan')).toContainText('Ball 1 of 3', { timeout: 40_000 });
  await expect(page.locator('.in-sure')).toContainText('Steady');
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.screenshot({ path: 'test-results/look/skip.png' });
  await page.getByRole('button', { name: 'This over' }).click();
  // The last over can end level, and then there's a super over to come.
  await expect(page.getByRole('dialog', { name: /Result|Between innings/ })).toContainText(/won|tied|super over/i, { timeout: 15_000 });
});

test.describe('on the hub', () => {
  // Otherwise the offline worker makes the requests, and the stand-in below never sees them.
  test.use({ serviceWorkers: 'block' });
  test('the game comes last, and only for people who’ve been let in', async ({ page, request }) => {
    let allowed = false;
    await page.route('**/innings/api/about', (r) => r.fulfill(allowed ? { json: { matches: 2, players: 2, upTo: '2026-12-21' } } : { status: 403, json: { error: 'Private' } }));
    const session = await (await request.post('/glint/api/session', { data: { name: 'Host', recoveryCode: 'host-code-1234' } })).json();
    await page.addInitScript((v) => localStorage.setItem('glint.session', v), JSON.stringify(session));
    const games = page.getByRole('list', { name: 'Games' }).getByRole('link');
    const asked = page.waitForResponse('**/innings/api/about');
    await page.goto('/');
    await asked;
    await expect(games).toHaveCount(10);
    allowed = true;
    await page.reload();
    await expect(games).toHaveCount(11);
    await expect(games.last()).toHaveAccessibleName('The Long Innings');
  });
});

test('a mini-game says what each round wants, and shows how to weigh a shot in the last', async ({ page }) => {
  test.setTimeout(150_000);
  await serve(page);
  await begin(page);
  await page.getByRole('tab', { name: 'Train' }).click();
  await page.getByRole('button', { name: /^Hit the gaps/ }).first().click();
  await page.screenshot({ path: 'test-results/look/drills.png' });
  await page.getByRole('button', { name: 'Hit the gaps, Club' }).click();
  await expect(page.getByText('After a gold')).toBeVisible();
  await fitsCard(page);
  await page.getByRole('button', { name: 'Free practice' }).click();
  const foot = page.locator('.in-foot');
  await expect(foot).toContainText('Round 1: Through the ring.', { timeout: 40_000 });
  await expect(foot).toContainText('Round 2: A smaller ring', { timeout: 60_000 });
  await expect(foot).toContainText('Round 3: Now mind how hard', { timeout: 60_000 });
  await page.screenshot({ path: 'test-results/look/round3.png' });
  await expect(foot).toContainText(/Soft: stop it in the ring|Hard: all the way to the ring/, { timeout: 20_000 });
  await page.screenshot({ path: 'test-results/look/ask.png' });
  await expect(page.getByRole('dialog', { name: 'How it went' })).toBeVisible({ timeout: 60_000 });
});
const fitsCard = async (page: Page) => { await page.screenshot({ path: 'test-results/look/intro.png', fullPage: true }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); };
