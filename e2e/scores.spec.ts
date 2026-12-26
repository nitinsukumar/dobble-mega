import { expect, test } from '@playwright/test';

const SITE = 'http://127.0.0.1:8841';

test('scores already on a phone reach the board once, for the first player who signs in there', async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`${SITE}/scores/#lastcall`);
  await expect(page.getByText('Sign in to see everyone’s scores')).toBeVisible();

  // The host is seeded with a recovery code (playwright.config.ts).
  const res = await request.post(`${SITE}/glint/api/session`, { data: { name: 'Host', recoveryCode: 'host-code-1234' } });
  expect(res.ok()).toBeTruthy();
  const session = await res.json();
  await page.evaluate((s) => {
    localStorage.setItem('glint.session', JSON.stringify(s));
    localStorage.setItem('lastcall.v1', JSON.stringify({ best: { easy: 72 }, daily: {} }));
  }, session);
  await page.reload();
  const board = page.getByRole('region', { name: 'Best run, Easy' });
  await expect(board.getByText('Host (you)')).toBeVisible();
  await expect(board.getByText('72 points')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(await page.evaluate(() => localStorage.getItem('scores.owner'))).toBe(String(session.user.id));

  // Someone else on the same phone doesn't inherit them.
  const sent: string[] = [];
  page.on('request', (r) => r.url().endsWith('/scores/api/bests') && sent.push(r.url()));
  await page.evaluate(() => localStorage.setItem('scores.owner', '999'));
  await page.reload();
  await expect(board).toBeVisible();
  expect(sent).toEqual([]);

  await page.getByRole('link', { name: 'Case Closed?', exact: true }).click();
  await expect(page.getByText('No scores in Case Closed? yet')).toBeVisible();
});
