import { expect, test } from '@playwright/test';

const SITE = 'http://127.0.0.1:8841';

test('a guest can play a run by dragging, lose, and go again', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${SITE}/excuse/`);
  await expect(page.getByText('Chai Uncle')).toBeVisible();
  await page.screenshot({ path: 'test-results/excuse-home.png' });
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  // Step into the hall and stand there until someone bumps you or the gate closes.
  // The thumb starts in the strip below the canvas, as it does on a tall phone.
  await page.mouse.move(195, 820);
  await page.mouse.down();
  await page.mouse.move(195, 520, { steps: 8 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/excuse-play.png' });
  await expect(page.getByRole('button', { name: 'Go again' })).toBeVisible({ timeout: 15_000 });
  await page.mouse.up();
  // Not "0 because nothing moved": the clock only starts on a drag, so reaching here proves it registered.
  await expect(page.getByRole('status').filter({ hasText: /bumped you|gate closed/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/excuse-over.png' });
  await page.getByRole('button', { name: 'Go again' }).click();
  await expect(page.getByRole('button', { name: 'Go again' })).toBeHidden();
  expect(errors).toEqual([]);
});

test('it fits a small phone and starts a two-player game', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`${SITE}/excuse/`);
  await expect(page.getByRole('button', { name: '2 players, one phone' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: '2 players, one phone' }).click();
  const box = (await page.locator('canvas').boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(569);
});
