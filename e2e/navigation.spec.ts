import { expect, test } from '@playwright/test';

const SITE = 'http://127.0.0.1:8841';
const LAST_CALL = 'http://127.0.0.1:8843';

test('Bellwether first-visit Back opens the tower collection and browser Back returns to the hub', async ({ page }) => {
  await page.goto(SITE);
  await page.getByRole('link', { name: 'Bellwether', exact: true }).click();
  await expect(page.getByText('Lesson 1 of 2')).toBeVisible();
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('region', { name: 'All towers' })).toBeVisible({ timeout: 2500 });
  await page.goBack();
  await expect(page).toHaveURL(`${SITE}/`);
  await expect(page.getByRole('list', { name: 'Games' }).getByRole('link')).toHaveCount(10);
});

const entries = [
  ['Glint', SITE, '/glint/'],
  ['Case Closed?', SITE, '/case/'],
  ['Word Handoff', SITE, '/handoff/'],
  ['Pocket Letter', SITE, '/pocket/'],
  ['Bellwether', SITE, '/bellwether/'],
  ['Last Call', LAST_CALL, '/lastcall/'],
  ['Excuse Me', SITE, '/excuse/'],
  ['Badly Put', SITE, '/badly/'],
  ['Love All', SITE, '/loveall/'],
  ['Color Stack', SITE, '/stack/'],
] as const;

for (const [game, origin, path] of entries) {
  test(`${game} has a one-click return to the game hub`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(origin + path);
    const home = page.getByRole('link', { name: 'Game Hub', exact: true });
    await expect(home).toBeVisible({ timeout: 2500 });
    await home.click();
    await expect(page).toHaveURL(`${origin}/`);
    await expect(page.getByRole('list', { name: 'Games' }).getByRole('link')).toHaveCount(10);
  });
}

test('Last Call can return to the hub during an active run on a small screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 390 });
  await page.goto(`${LAST_CALL}/lastcall/practice/easy`);
  await page.getByRole('textbox', { name: 'Your word' }).fill('a');
  await expect(page.getByLabel('Seconds left')).toBeVisible();
  const home = page.getByRole('link', { name: 'Game Hub', exact: true });
  await expect(home).toBeInViewport({ timeout: 2500 });
  await home.click();
  await expect(page).toHaveURL(`${LAST_CALL}/`);
});
