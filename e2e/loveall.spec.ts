import { expect, test, type Page } from '@playwright/test';

const SITE = 'http://127.0.0.1:8841';

const playMatch = async (page: Page) => {
  await page.getByRole('button', { name: 'Play match' }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
};

/** Waits inside the page for the moment to swing, then draws a swipe with real pointer events. */
const swipeWhenDue = (page: Page, opts: { lead?: number; dx?: number; back?: number } = {}) =>
  page.evaluate(
    ({ lead = 9, dx = 0, back = 0 }) =>
      new Promise<boolean>((done) => {
        const stage = document.querySelector<HTMLElement>('.la-stage')!;
        const x = innerWidth / 2;
        const y = innerHeight * 0.75;
        const send = (type: string, px: number, py: number) =>
          stage.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: px, clientY: py, bubbles: true, isPrimary: true }));
        stage.setPointerCapture = () => {};
        const began = performance.now();
        let start = 0;
        const MS = 130;
        const frame = () => {
          const left = Number(stage.dataset.left);
          const k = start ? (performance.now() - start) / MS : 0;
          if (!start) {
            if (performance.now() - began > 9000 || !document.querySelector('.la-hud')) return done(false);
            if (left > -900 && left <= lead + 9) {
              send('pointerdown', x, y);
              if (back) send('pointermove', x, y + back);
              start = performance.now();
            }
          } else if (k < 1) send('pointermove', x + dx * k, y + back - 170 * k);
          else {
            send('pointerup', x + dx, y + back - 170);
            return done(true);
          }
          requestAnimationFrame(frame);
        };
        frame();
      }),
    opts,
  );

test('a guest can keep a long rally going, miss three, and see the score', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${SITE}/loveall/`);
  await expect(page.getByRole('heading', { name: 'Sunday Suresh' })).toBeVisible();
  await page.screenshot({ path: 'test-results/loveall-home.png' });
  await expect(page.locator('.la-stage')).toHaveAttribute('data-view', '3d', { timeout: 20_000 });
  await page.getByRole('button', { name: /Long rally/ }).click();
  await expect(page.getByText('3 misses left')).toBeVisible();
  for (let i = 0; i < 4; i++) {
    expect(await swipeWhenDue(page, { back: i === 2 ? 60 : 0 })).toBe(true);
    await page.waitForTimeout(120);
    await page.screenshot({ path: `test-results/loveall-rally-${i}.png` });
  }
  await expect.poll(async () => Number(await page.locator('.la-score strong').textContent())).toBeGreaterThanOrEqual(2);
  // Stop swinging: the misses run out.
  await expect(page.getByText(/landed\. Your best is/)).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: 'test-results/loveall-over.png' });
  expect(Number(await page.evaluate(() => localStorage.getItem('loveall.rally')))).toBeGreaterThanOrEqual(2);
  expect(errors).toEqual([]);
});

test('hold to toss and swipe up to serve; quitting returns to the menu', async ({ page }) => {
  await page.goto(`${SITE}/loveall/`);
  await expect(page.locator('.la-stage')).toHaveAttribute('data-view', '3d', { timeout: 20_000 });
  await playMatch(page);
  await expect(page.getByText('Hold to throw the ball up')).toBeVisible();
  await page.screenshot({ path: 'test-results/loveall-serve.png' });
  await page.mouse.move(195, 640);
  await page.mouse.down();
  await expect(page.locator('.la-stage')).toHaveAttribute('data-phase', 'toss');
  await page.waitForTimeout(560);
  await page.mouse.move(195, 480, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.la-stage')).toHaveAttribute('data-phase', 'rally');
  await page.screenshot({ path: 'test-results/loveall-served.png' });
  await page.getByRole('button', { name: 'Quit' }).click();
  await expect(page.getByRole('heading', { name: 'Love All' })).toBeVisible();
});

test('the ladder remembers who you have beaten, and it all fits a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => localStorage.setItem('loveall.ladder', '3'));
  await page.goto(`${SITE}/loveall/`);
  await expect(page.getByRole('heading', { name: 'Netji' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Play .* again/ })).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Play match' })).toBeInViewport();
  expect(await page.evaluate(() => document.querySelector('.la-card')!.scrollWidth)).toBeLessThanOrEqual(320);
  await page.screenshot({ path: 'test-results/loveall-home-small.png' });
  await page.getByRole('button', { name: 'Play Slice Sebastian again' }).click();
  await expect(page.locator('.la-score')).toContainText('Slice Sebastian');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/loveall-small.png' });
});

test('the court is 3D, and a flat one stands in when the players cannot load', async ({ page }) => {
  await page.goto(`${SITE}/loveall/`);
  await expect(page.locator('.la-stage')).toHaveAttribute('data-view', '3d', { timeout: 20_000 });
  await page.route('**/*.bin', (r) => r.abort());
  await page.reload();
  await expect(page.locator('.la-stage')).toHaveAttribute('data-view', 'flat', { timeout: 20_000 });
  await playMatch(page);
  await expect(page.getByText('Hold to throw the ball up')).toBeVisible();
});

test('sliding a thumb moves the target, and letting go as the ring closes hits there', async ({ page }) => {
  await page.goto(`${SITE}/loveall/`);
  const stage = page.locator('.la-stage');
  await expect(stage).toHaveAttribute('data-view', '3d', { timeout: 20_000 });
  await page.getByRole('button', { name: /Long rally/ }).click();
  const aim = async () => ((await stage.getAttribute('data-aim')) || '').split(',').map(Number);
  await expect.poll(async () => (await aim()).length, { timeout: 15_000 }).toBe(2);
  expect((await aim())[0]).toBe(0);
  await page.mouse.move(195, 640);
  await page.mouse.down();
  await page.mouse.move(135, 660, { steps: 6 });
  // The target is drawn on the next frame.
  await expect.poll(async () => (await aim())[0]).toBeLessThan(-1.5);
  expect((await aim())[1]).toBeLessThan(8.6);
  await page.waitForFunction(() => Number(document.querySelector<HTMLElement>('.la-stage')!.dataset.left) <= 6);
  await page.mouse.up();
  await expect(page.locator('.la-score strong')).toHaveText('1', { timeout: 10_000 });
});

test('a flick at the end changes the shot but not the target', async ({ page }) => {
  await page.goto(`${SITE}/loveall/`);
  const stage = page.locator('.la-stage');
  await expect(stage).toHaveAttribute('data-view', '3d', { timeout: 20_000 });
  await page.getByRole('button', { name: /Long rally/ }).click();
  // Slide left, wait for the ring, then flick up: all inside the page, so the timing is the game's own.
  const aims = await page.evaluate(
    () =>
      new Promise<{ slid: string }>((done) => {
        const el = document.querySelector<HTMLElement>('.la-stage')!;
        el.setPointerCapture = () => {};
        const send = (type: string, x: number, y: number) => el.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, bubbles: true, isPrimary: true }));
        let n = 0;
        let slid = '';
        let flick = 0;
        const frame = () => {
          const left = Number(el.dataset.left);
          if (left > 60 && n <= 20) {
            if (!n) send('pointerdown', 200, 600);
            else send('pointermove', 200 - n * 3, 600);
            n++;
          } else if (n > 20 && left <= 10) {
            if (!flick) slid = el.dataset.aim!;
            flick++;
            send('pointermove', 140, 600 - flick * 40);
            if (flick === 5) {
              send('pointerup', 140, 390);
              return done({ slid });
            }
          }
          requestAnimationFrame(frame);
        };
        frame();
      }),
  );
  expect(Number(aims.slid.split(',')[0])).toBeLessThan(-1.5);
  await expect(stage).toHaveAttribute('data-shot', 'power');
  const [x, y] = aims.slid.split(',').map(Number);
  const [sx, sy] = (await stage.getAttribute('data-sent'))!.split(',').map(Number);
  expect(Math.hypot(sx - x, sy - y)).toBeLessThan(0.6);
});

test('the story introduces the first match, and a beaten rival can be played', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('loveall.ladder', '1'));
  await page.goto(`${SITE}/loveall/`);
  await expect(page.locator('.la-stage')).toHaveAttribute('data-view', '3d', { timeout: 20_000 });
  await expect(page.getByRole('radio', { name: 'Sunday Suresh' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Lobby Lata' })).toHaveCount(0);
  await expect(page.locator('.la-cast img')).toHaveCount(3, { timeout: 20_000 });
  await page.getByRole('radio', { name: 'Sunday Suresh' }).check();
  await page.screenshot({ path: 'test-results/loveall-cast.png' });
  await page.getByRole('button', { name: 'Play match' }).click();
  await expect(page.getByText(/the sun is a tennis ball/)).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'The Professor' })).toBeVisible();
  await page.screenshot({ path: 'test-results/loveall-story.png' });
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('.la-score')).toContainText('Lobby Lata');
  await expect(page.getByRole('button', { name: /Star 0% full/ })).toBeDisabled();
});
