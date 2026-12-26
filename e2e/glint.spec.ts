import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const SITE = 'http://127.0.0.1:8841';
const GLINT = `${SITE}/glint`;

async function setup(page: Page, request: APIRequestContext) {
  const response = await request.post(`${GLINT}/api/session`, {
    data: { name: 'Host', recoveryCode: 'host-code-1234' },
  });
  expect(response.ok()).toBe(true);
  const session = await response.json();
  await page.addInitScript((session) => {
    localStorage.setItem('glint.session', JSON.stringify(session));
    localStorage.setItem('glint.solo', JSON.stringify({ mode: 'sprint', deck: 'classic' }));
  }, session);
  return session;
}

async function start(page: Page, query = '') {
  await page.goto(`${GLINT}/solo${query}`);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.countdown')).toBeVisible();
}

async function playableCards(page: Page) {
  await expect(page.locator('.countdown')).toBeHidden({ timeout: 5000 });
  await expect(page.locator('.table .card')).toHaveCount(2);
}

async function wrongSymbol(page: Page, centerSlot = 'center') {
  const symbols = await page.locator(`[data-slot="${centerSlot}"] [data-sym]`).evaluateAll(
    (elements) => elements.map((element) => element.getAttribute('data-sym')),
  );
  const wrong = await page.locator('[data-slot="mine"] [data-sym]').evaluateAll(
    (elements, center) => elements.map((element) => element.getAttribute('data-sym')).find((symbol) => !center.includes(symbol)),
    symbols,
  );
  expect(wrong).toBeDefined();
  return page.locator(`[data-slot="mine"] [data-sym="${wrong}"] .sym-hit`);
}

test('phone Sprint fits both cards and shows the one-second penalty', async ({ page, request }) => {
  await setup(page, request);
  await start(page);
  await playableCards(page);
  const table = await page.locator('.table').boundingBox();
  const minWidth = 0.85 * Math.min(390, table!.height / 2);
  for (const card of await page.locator('.table .card').all()) {
    expect((await card.boundingBox())!.width).toBeGreaterThanOrEqual(minWidth);
  }
  await expect(page.locator('.slot-label')).toHaveCount(0);
  await expect(page.locator('.card.mine')).toBeVisible();

  const clock = page.getByLabel('Time left');
  const before = Number.parseInt(await clock.innerText(), 10);
  await (await wrongSymbol(page)).click();
  await expect(page.locator('.penalty-pop')).toHaveText('−1s');
  await expect(clock).toHaveClass(/\bhit\b/);
  await expect.poll(async () => Number.parseInt(await clock.innerText(), 10), { timeout: 500 }).toBeLessThan(before);
});

test('laptop keeps the cards large and Chromium enters and leaves fullscreen', async ({ page, request, browserName }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await setup(page, request);
  await start(page);
  if (browserName === 'chromium') {
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  }
  await playableCards(page);
  for (const card of await page.locator('.table .card').all()) {
    expect((await card.boundingBox())!.width).toBeGreaterThanOrEqual(600);
  }
  await page.getByRole('button', { name: 'Leave game' }).click();
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
});

test('Shrink takes a second off the displayed fuse on a wrong tap', async ({ page, request }) => {
  await setup(page, request);
  await start(page, '?mode=shrink');
  await playableCards(page);
  const fuse = page.locator('.cardtimer i');
  const readFuse = () => fuse.evaluate((element: HTMLElement) => Number(element.style.transform.match(/scaleX\(([^)]+)\)/)?.[1]));
  const before = await readFuse();
  await (await wrongSymbol(page, 'centre')).click();
  await expect(page.locator('.penalty-pop')).toHaveText('−1s');
  await expect(page.locator('.cardtimer')).toHaveClass(/\bhit\b/);
  await expect.poll(readFuse, { timeout: 700 }).toBeLessThanOrEqual(before - 0.09);
});

for (const mode of ['hattrick', 'oddone'] as const) {
  test(`${mode} highlights the tapped card and flashes the clock on a mistake`, async ({ page, request }) => {
    await setup(page, request);
    await start(page, `?mode=${mode}`);
    await expect(page.locator('.countdown')).toBeHidden({ timeout: 5000 });
    const cards = await page.locator('.table .card').evaluateAll((cards) =>
      cards.map((card) => [...card.querySelectorAll('[data-sym]')].map((symbol) => symbol.getAttribute('data-sym'))),
    );
    const count = (symbol: string | null) => cards.filter((card) => card.includes(symbol)).length;
    if (mode === 'hattrick') {
      const wrong = cards[0].find((symbol) => count(symbol) === 1);
      expect(wrong).toBeDefined();
      await page.locator(`[data-slot="hat0"] [data-sym="${wrong}"] .sym-hit`).click();
    } else {
      const wrong = cards.findIndex((card) => card.some((symbol) => count(symbol) === 3));
      expect(wrong).toBeGreaterThanOrEqual(0);
      await page.locator('.odd-slot').nth(wrong).click();
    }
    await expect(page.locator('.penalty-pop')).toHaveText('−1s');
    await expect(page.getByLabel('Time left')).toHaveClass(/\bhit\b/);
  });
}

test('the room host enters fullscreen at Start and a guest can opt in during countdown', async ({ page, request, browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'Requires element fullscreen');
  const host = await setup(page, request);
  const invite = await request.post(`${GLINT}/api/admin/invites`, {
    headers: { Authorization: `Bearer ${host.token}` }, data: {},
  });
  expect(invite.ok()).toBe(true);
  const guestSession = await request.post(`${GLINT}/api/users`, {
    data: { name: 'Test Guest', invite: (await invite.json()).code },
  });
  expect(guestSession.ok()).toBe(true);
  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    await guest.addInitScript((session) => localStorage.setItem('glint.session', JSON.stringify(session)), await guestSession.json());
    await page.goto(`${GLINT}/r/new`);
    await expect(page).toHaveURL(/\/glint\/r\/[A-Z0-9]+$/);
    await guest.goto(page.url());
    await expect(guest.getByText('The host starts the game.')).toBeVisible();
    await page.getByRole('button', { name: 'Start game' }).click();
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
    await guest.locator('.countdown').getByRole('button', { name: 'Full screen' }).click();
    await expect.poll(() => guest.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
    await playableCards(guest);
    guest.once('dialog', (dialog) => dialog.accept());
    await guest.getByRole('button', { name: 'Leave game' }).click();
    await expect.poll(() => guest.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
  } finally {
    await guestContext.close();
  }
});

test('iPhone Safari home-screen tip can be dismissed across reloads', async ({ page, request }) => {
  await setup(page, request);
  await page.addInitScript(() => {
    Object.defineProperty(document, 'fullscreenEnabled', { value: false });
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    });
  });
  await page.goto(`${GLINT}/solo`);
  const tip = page.locator('.homescreen-tip');
  await expect(tip).toContainText('Add to Home Screen');
  await tip.getByRole('button', { name: 'Dismiss' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
  await expect(tip).toHaveCount(0);
});

test('hub shows all seven games, with a two-column grid and useful filters on a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(SITE);
  await expect(page.getByRole('heading', { name: '7 games' })).toBeVisible();
  const games = page.getByRole('list', { name: 'Games' });
  const links = games.getByRole('link');
  await expect(links).toHaveCount(7);
  const first = (await links.nth(0).boundingBox())!;
  const second = (await links.nth(1).boundingBox())!;
  expect(first.y).toBe(second.y);
  expect(second.x).toBeGreaterThan(first.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  await page.getByRole('button', { name: 'Word games' }).click();
  await expect(links).toHaveText([/Word Handoff/, /Pocket Letter/, /Last Call/]);
  await page.getByRole('button', { name: 'Daily games' }).click();
  await expect(links).toHaveText([/Glint/, /Word Handoff/, /Bellwether/, /Last Call/]);
  await page.getByRole('button', { name: 'With friends' }).click();
  await expect(links).toHaveCount(6);
  await page.getByRole('button', { name: 'All games' }).click();
  await links.getByText('Bellwether', { exact: true }).click();
  await expect(page).toHaveURL(`${SITE}/bellwether/`);
});
