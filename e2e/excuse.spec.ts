import { expect, test } from '@playwright/test';

const SITE = 'http://127.0.0.1:8841';

test('a guest can play a run by steering, lose, and go again', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${SITE}/excuse/`);
  await expect(page.getByText('Chai Uncle')).toBeVisible();
  await page.screenshot({ path: 'test-results/excuse-home.png' });
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  // Walk up and down the hall until all three lives are gone.
  const again = page.getByRole('button', { name: 'Go again' });
  await page.mouse.move(195, 820);
  await page.mouse.down();
  await page.mouse.move(195, 776, { steps: 8 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/excuse-play.png' });
  let presses = 0;
  while (!(await again.isVisible()) && presses < 80) {
    await page.mouse.up();
    await page.mouse.move(195, 820);
    await page.mouse.down();
    // A few pushes up, then a few down, so a lucky crossing doesn't leave the player waiting on a platform.
    await page.mouse.move(195 + (presses % 2 ? 25 : -25), presses % 8 < 5 ? 780 : 843, { steps: 3 });
    await page.waitForTimeout(700);
    if (presses++ === 6) await page.screenshot({ path: 'test-results/excuse-mid.png' });
  }
  await page.mouse.up();
  await expect(page.getByRole('status').filter({ hasText: /bumped/ })).toBeVisible();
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

test('on a phone the station leaves a clear strip for the thumb', async ({ browser }) => {
  for (const viewport of [{ width: 390, height: 664 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await page.goto(`${SITE}/excuse/`);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const box = (await page.locator('canvas').boundingBox())!;
    expect(viewport.height - (box.y + box.height)).toBeGreaterThanOrEqual(115);
    expect(box.width).toBeLessThanOrEqual(viewport.width);
    // Pushing far up moves the knob, never the stick itself.
    const pad = page.locator('.ex-pad');
    const before = (await pad.boundingBox())!;
    expect(before.y).toBeGreaterThanOrEqual(box.y + box.height);
    expect(before.y + before.height).toBeLessThanOrEqual(viewport.height);
    await page.mouse.move(viewport.width / 2, viewport.height - 50);
    await page.mouse.down();
    await page.mouse.move(viewport.width / 2, viewport.height - 200, { steps: 6 });
    await expect(pad).toHaveClass(/ex-held/);
    expect(await pad.boundingBox()).toEqual(before);
    await page.screenshot({ path: `test-results/excuse-stick-${viewport.width}-${viewport.height}.png` });
    await page.mouse.up();
    await context.close();
  }
});
