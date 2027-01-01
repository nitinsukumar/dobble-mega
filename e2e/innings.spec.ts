import { expect, test, type Page } from '@playwright/test';

const SITE = 'http://127.0.0.1:8841';

/** The game is private: someone the host has let in. */
const letIn = async (page: Page) => {
  await page.addInitScript(() => localStorage.setItem('glint.session', JSON.stringify({ token: 't', user: { id: 1, name: 'Host', createdAt: 0, isAdmin: true } })));
  await page.route('**/innings/api/**', (route) => route.fulfill({ json: route.request().url().endsWith('/about') ? { matches: 2, players: 2, upTo: '2026-12-21' } : { saves: [] } }));
};
const open = async (page: Page, prefs: Record<string, unknown> = {}) => {
  await letIn(page);
  await page.addInitScript((p) => localStorage.setItem('innings.nets', JSON.stringify(p)), prefs);
  await page.goto(`${SITE}/innings/#nets`);
};
/** Waits inside the page for the ball, then flicks at the best moment. `hold` first puts it in the air. */
const flick = (page: Page, dx: number, dy: number, hold = 0) =>
  page.evaluate(
    ([x1, y1, wait]) =>
      new Promise<void>((done) => {
        const [x, y] = [innerWidth / 2, innerHeight * 0.7];
        const send = (type: string, k: number) =>
          document.querySelector('.in-touch')!.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x + x1 * k, clientY: y + y1 * k, bubbles: true, isPrimary: true }));
        let down = false;
        const frame = () => {
          const left = document.querySelector<HTMLElement>('.in-touch')?.dataset.left;
          if (left && !down && Number(left) < 40 + wait) {
            down = true;
            send('pointerdown', 0);
          }
          if (left && down && Number(left) < 8) {
            send('pointermove', 0);
            send('pointermove', 1);
            send('pointerup', 1);
            return done();
          }
          requestAnimationFrame(frame);
        };
        frame();
      }),
    [dx, dy, hold] as const,
  );

test('bats in the nets: a timed flick hits the ball, a tap blocks and the score adds up', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, { calls: 'auto' });
  await page.getByRole('button', { name: 'Bat in the nets' }).click();
  await expect(page.locator('.in-hud')).toBeVisible({ timeout: 40_000 });
  await flick(page, 0, -60);
  await expect(page.locator('.in-call')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.in-call')).not.toContainText('Left alone');
  await expect(page.locator('.in-timing b')).toBeVisible();
  await expect(page.locator('.in-score')).toContainText('1 ball');
  await expect(page.locator('.in-call')).toBeHidden({ timeout: 15_000 });
  await flick(page, 0, 0);
  await expect(page.locator('.in-call')).toContainText('Defence', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Finish this net' }).click();
  await expect(page.getByText(/runs? from 2 balls/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('pausing stops the bowler, and a left-hander against spin can carry on', async ({ page }) => {
  await open(page, { style: 'legspin', side: -1, level: 1 });
  await page.getByRole('button', { name: 'Bat in the nets' }).click();
  await expect(page.locator('.in-hud')).toBeVisible({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.waitForTimeout(5000);
  await page.getByRole('button', { name: 'Carry on' }).click();
  await expect(page.locator('.in-score')).toContainText('0 balls');
  await flick(page, -45, -45, 260);
  await expect(page.locator('.in-call')).toBeVisible({ timeout: 15_000 });
});

test('the menu fits a small phone and remembers the choices', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await letIn(page);
  await page.goto(`${SITE}/innings/#nets`);
  await page.getByText('Off spin').click();
  await page.getByText('Left-handed').click();
  await page.getByLabel('Name on your shirt').fill('Sam');
  await page.reload();
  await expect(page.getByLabel('Off spin')).toBeChecked();
  await expect(page.getByLabel('Left-handed')).toBeChecked();
  await expect(page.getByLabel('Name on your shirt')).toHaveValue('Sam');
  expect(await page.evaluate(() => document.querySelector('.in-menu')!.scrollWidth <= innerWidth)).toBe(true);
});

/** Works the screen from inside the page, as a thumb would: runs `body` every frame until it returns true. */
const thumb = (page: Page, body: string) =>
  page.evaluate(
    (code) =>
      new Promise<void>((done) => {
        let [x, y] = [innerWidth / 2, innerHeight * 0.6];
        const el = () => document.querySelector<HTMLElement>('.in-touch');
        const send = (type: string, dx = 0, dy = 0) => {
          x += dx;
          y += dy;
          el()?.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, bubbles: true, isPrimary: true }));
        };
        const memo: Record<string, unknown> = {};
        const step = new Function('el', 'send', 'memo', code) as (e: HTMLElement, s: typeof send, m: typeof memo) => boolean;
        const frame = () => {
          const e = el();
          if (e && step(e, send, memo)) return done();
          requestAnimationFrame(frame);
        };
        frame();
      }),
    body,
  );

test('the batter calls the runs: tapping after a hit sends them', async ({ page }) => {
  await open(page, { style: 'offspin', field: 'defensive' });
  await page.getByRole('button', { name: 'Bat in the nets' }).click();
  await expect(page.locator('.in-hud')).toBeVisible({ timeout: 40_000 });
  // Softly, or a good run of timing is all fours and there's never one to call.
  await page.getByRole('radio', { name: 'Soft' }).click();
  // Tries a few balls until one gives a safe run, then takes it.
  await thumb(page, `
    const left = el.dataset.left;
    if (left && Number(left) < 8) { send('pointerdown'); send('pointermove', 0, 0); send('pointermove', 34, -50); send('pointerup'); return false; }
    if (document.querySelector('.in-run-safe')) { send('pointerdown'); send('pointerup'); return true; }
    return false;`);
  await expect(page.locator('.in-call')).toContainText(/run/i, { timeout: 15_000 });
  expect(Number(await page.locator('.in-score strong').innerText())).toBeGreaterThan(0);
});

test('bowls a ball: hold, let go with the ring, and a flick changes it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, { part: 'bowl', bowls: 'swing' });
  await page.getByRole('button', { name: 'Bowl in the nets' }).click();
  await expect(page.locator('.in-hud')).toBeVisible({ timeout: 40_000 });
  await thumb(page, `
    if (!memo.down) { memo.down = true; send('pointerdown'); return false; }
    if (el.dataset.left && Number(el.dataset.left) < 10) { send('pointermove', -60, 0); send('pointerup'); return true; }
    return false;`);
  await expect(page.locator('.in-line span').first()).toContainText('Outswinger', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Finish this spell' }).click();
  await expect(page.getByText(/wickets? for \d+ runs?/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('a plan says what to bowl, moves on when you land it, and can be changed', async ({ page }) => {
  await open(page, { part: 'bowl', bowls: 'fast' });
  await page.getByRole('button', { name: 'Bowl in the nets' }).click();
  await expect(page.locator('.in-hud')).toBeVisible({ timeout: 40_000 });
  await expect(page.locator('.in-plan')).toContainText('Ball 1 of 3');
  const plans = page.getByRole('group', { name: 'Your plan' }).getByRole('button');
  await expect(plans.first()).toContainText('Suits them');
  await plans.nth(2).click();
  await expect(plans.nth(2)).toHaveAttribute('aria-pressed', 'true');
  // The mark starts on the spot at club level, so this only has to be let go on time.
  await thumb(page, `
    if (!memo.down) { memo.down = true; send('pointerdown'); return false; }
    if (el.dataset.left && Number(el.dataset.left) < 10) { send('pointerup'); return true; }
    return false;`);
  await expect(page.locator('.in-plan')).toContainText(/Ball [12] of 3/, { timeout: 20_000 });
  await expect(page.locator('.in-call')).toBeVisible({ timeout: 15_000 });
});

for (const [when, left] of [['early', 200], ['late', -190]] as const) {
  test(`at club level a ball let go a fifth of a second ${when} still counts for the plan`, async ({ page }) => {
    await open(page, { part: 'bowl', bowls: 'fast' });
    await page.getByRole('button', { name: 'Bowl in the nets' }).click();
    await expect(page.locator('.in-plan')).toContainText('Ball 1 of 3', { timeout: 40_000 });
    await thumb(page, `
      if (!memo.down) { memo.down = true; send('pointerdown'); return false; }
      if (el.dataset.left && Number(el.dataset.left) < ${left}) {
        // Flicks if this ball asks for it.
        const way = /Flick (left|right|up|down)/.exec(document.querySelector('.in-flick').textContent)?.[1];
        const [x, y] = { left: [-60, 0], right: [60, 0], up: [0, -60], down: [0, 60] }[way] ?? [0, 0];
        if (way) send('pointermove', x, y);
        send('pointerup', x, y);
        return true;
      }
      return false;`);
    await expect(page.locator('.in-call')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.in-call')).not.toContainText(/no.ball/i);
    // Unless it took a wicket, which brings in someone new, the plan has moved on.
    if (!(await page.locator('.in-score strong').innerText()).endsWith('/1')) await expect(page.locator('.in-plan')).toContainText('Ball 2 of 3');
  });
}

test('holds a slip catch, and hits the stumps for a run out', async ({ page }) => {
  for (const [task, word, k] of [['slip', 'Held!', 0.0085], ['throw', 'Run out!', 0.005]] as const) {
    await letIn(page);
    await page.goto(`${SITE}/innings/#nets`);
    await page.evaluate((t) => localStorage.setItem('innings.nets', JSON.stringify({ part: 'field', task: t })), task);
    await page.reload();
    await page.getByRole('button', { name: 'Start the drill' }).click();
    await expect(page.locator('.in-hud')).toBeVisible({ timeout: 40_000 });
    await thumb(page, `
      if (!el.dataset.left) return false;
      if (!memo.down) { memo.down = true; send('pointerdown'); return false; }
      const [u, z] = el.dataset.off.split(',').map(Number);
      send('pointermove', (u / ${k}) * 0.4, (-z / ${k}) * 0.4);
      if (Number(el.dataset.left) < 10) { send('pointerup'); return true; }
      return false;`);
    await expect(page.locator('.in-call')).toContainText(word, { timeout: 15_000 });
  }
});

test('power: a tap on the switch changes it, and a flick that starts on it is still a shot', async ({ page }) => {
  await open(page, { calls: 'auto' });
  await page.getByRole('button', { name: 'Bat in the nets' }).click();
  const power = (name: string) => page.getByRole('radio', { name });
  await expect(power('Normal')).toBeChecked({ timeout: 40_000 });
  await power('Hard').click();
  await expect(power('Hard')).toBeChecked();
  await page.evaluate(() => new Promise<void>((done) => {
    const b = [...document.querySelectorAll<HTMLElement>('.in-power button')][0]!;
    const r = b.getBoundingClientRect();
    const send = (type: string, dy = 0) => b.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: r.x + 20, clientY: r.y + 20 + dy, bubbles: true, isPrimary: true }));
    let down = false;
    const frame = () => {
      const left = document.querySelector<HTMLElement>('.in-touch')?.dataset.left;
      if (left && !down && Number(left) < 40) { down = true; send('pointerdown'); }
      if (left && down && Number(left) < 8) { send('pointermove'); send('pointermove', -60); send('pointerup', -60); return done(); }
      requestAnimationFrame(frame);
    };
    frame();
  }));
  await expect(page.locator('.in-call')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.in-call')).not.toContainText('Left alone');
  await expect(power('Hard')).toBeChecked();
  await page.keyboard.press('1');
  await expect(power('Soft')).toBeChecked();
});
test('nothing is in the way on a small phone or on its side', async ({ page }) => {
  await open(page, { calls: 'auto' });
  await page.getByRole('button', { name: 'Bat in the nets' }).click();
  await expect(page.locator('.in-power')).toBeVisible({ timeout: 40_000 });
  for (const [width, height] of [[320, 568], [390, 844], [740, 360]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `test-results/look/power-${width}.png` });
    const over = await page.evaluate(() => { const box = (q: string) => document.querySelector(q)?.getBoundingClientRect(); const p = box('.in-power')!; return ['.in-line', '.in-timing', '.in-hint', '.in-hud'].filter((q) => { const b = box(q); return b && b.width && b.left < p.right - 1 && b.right > p.left + 1 && b.top < p.bottom - 1 && b.bottom > p.top + 1; }).concat(p.right > innerWidth || p.left < 0 || p.bottom > innerHeight ? ['off the screen'] : []); });
    expect(over, `${width} by ${height}`).toEqual([]);
  }
});
