import { expect, test, type Page } from '@playwright/test';
import { fill, pickEleven } from '../shared/innings/eleven.ts';
import { need, newMatch, now, record, team, type Match } from '../shared/innings/match.ts';
import { SEAT } from '../shared/innings/seat.ts';
import { step } from '../shared/innings/simulate.ts';

// Made-up players throughout: the real library isn't in the repo.
const side = (n: string) => pickEleven(n, fill(n, 'India', 2021, 't20', []), 't20');
const start = (): Match => {
  const m = newMatch({ kind: 't20', overs: 20, days: 1, year: 2021, teams: [side('Reds'), side('Blues')], ground: 'City Ground', pitch: 'true', sky: 'sun', home: null, seed: 4 });
  m.rain = null;
  m.setup.star = team(m, 0).players[2]!.id;
  return m;
};
/** Opens a saved match on a fresh phone. */
async function open(page: Page, match: Match, me: string) {
  const save = { rev: 1, name: 'Reds v Blues', about: '', data: { v: 1, kind: 'match', name: 'Reds v Blues', mins: 1, keep: { match, seat: { ...SEAT, side: 0, me, way: 'part' }, shots: {}, feed: [] } } };
  await page.addInitScript(() => localStorage.setItem('glint.session', JSON.stringify({ token: 't', user: { id: 1, name: 'Host', createdAt: 0, isAdmin: true } })));
  await page.route('**/innings/api/**', async (route) => {
    const what = new URL(route.request().url()).pathname.replace('/innings/api/', '');
    if (what === 'about') return route.fulfill({ json: { matches: 2, players: 2, upTo: '2026-12-21' } });
    if (what === 'saves') return route.fulfill({ json: { saves: [{ id: 1, slot: 1, name: save.name, about: '', rev: 1, at: Date.now(), deleted: null }] } });
    if (route.request().method() === 'PUT') return route.fulfill({ json: { rev: 2 } });
    return route.fulfill({ json: { ...save, at: Date.now() } });
  });
  await page.goto('/innings/');
  await page.getByRole('button', { name: /^Reds v Blues/ }).click();
}
test.use({ baseURL: 'http://127.0.0.1:8841' });

test('a tied match goes to a super over that you play', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const m = start();
  while (m.innings.length < 2 || need(m).what !== 'ball') step(m);
  Object.assign(now(m)!, { balls: 119, runs: now(m)!.target! - 1, wickets: 3 });
  record(m, { runs: 0 });
  await open(page, m, m.setup.star!);
  const dialog = page.getByRole('dialog', { name: 'Between innings' });
  await expect(dialog.getByRole('heading', { level: 1 })).toHaveText('Super over');
  await page.screenshot({ path: 'test-results/shots/super-break.png' });
  await dialog.getByRole('button', { name: /^(Start batting|Take the field)$/ }).click();
  const go = page.getByRole('button', { name: 'Skip to my turn' });
  const score = page.locator('.in-score');
  await expect(go.or(score).or(dialog).first()).toBeVisible({ timeout: 40_000 });
  expect(errors).toEqual([]);
});
test('bowling: the field for a plan goes out in one tap, and nothing says who it suits until you’ve found out', async ({ page }) => {
  const m = start();
  while (m.innings.length < 1 || need(m).what !== 'ball' || now(m)!.side !== 1) step(m);
  const i = now(m)!;
  await open(page, m, i.bowler!);
  const plans = page.getByRole('group', { name: 'Your plan' }).getByRole('button');
  await expect(plans.first()).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText('Suits them')).toHaveCount(0);
  const field = page.getByRole('button', { name: /^Set the field/ });
  await field.click();
  await expect(page.getByRole('button', { name: /^Field set/ })).toBeDisabled();
  await page.screenshot({ path: 'test-results/shots/bowl-field.png' });
  await plans.last().click();
  await expect(plans.last()).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
