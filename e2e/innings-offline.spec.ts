import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test, type Page } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });
const LIBRARY = process.env.INNINGS_LIBRARY;
let running: ChildProcess | null = null;
test.afterEach(() => void running?.kill());

const start = async (port: number, dir: string) => {
  const mine = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'e2e/offline-server.ts', String(port), join(dir, 'games.db'), LIBRARY ?? join(dir, 'library.db')], { stdio: 'ignore', env: { ...process.env, NODE_ENV: 'test' } });
  running = mine;
  await expect.poll(() => fetch(`http://127.0.0.1:${port}/glint/api/health`).then((r) => r.ok, () => false), { timeout: 20_000 }).toBe(true);
};
const stop = async (port: number) => {
  running!.kill('SIGKILL');
  await expect.poll(() => fetch(`http://127.0.0.1:${port}/glint/api/health`).then(() => true, () => false)).toBe(false);
};
const signIn = async (page: Page, at: string) => {
  const r = await fetch(`${at}/glint/api/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Host', recoveryCode: 'host-code-1234' }) });
  const s = await r.json() as { token: string; user: object };
  await page.addInitScript((x) => localStorage.setItem('glint.session', x), JSON.stringify(s));
  return s.token;
};

/** The game made ready on this phone, and then its server gone. */
const cutOff = async (page: Page, project: string, n: number) => {
  const port = 8851 + n * 2 + (project === 'webkit' ? 1 : 0);
  const at = `http://127.0.0.1:${port}`;
  const dir = mkdtempSync(join(tmpdir(), 'innings-offline-'));
  await start(port, dir);
  const token = await signIn(page, at);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${at}/innings/`);
  await expect(page.getByText('Ready to play offline.')).toBeVisible({ timeout: 60_000 });
  await stop(port);
  // Opened fresh, with nothing there to answer.
  await page.goto(`${at}/innings/`);
  await expect(page.getByText('You’re offline. Everything still works')).toBeVisible({ timeout: 20_000 });
  return { port, at, dir, token, errors };
};

test('a career starts, plays and is managed with no server at all, and catches up when it’s back', async ({ page, browser }, info) => {
  const { port, at, dir, token, errors } = await cutOff(page, info.project.name, 0);
  await page.screenshot({ path: `test-results/offline/home-${info.project.name}.png` });
  await page.goto(`${at}/innings/#new/player`);
  await page.getByLabel('Name', { exact: true }).fill('Asha Rao');
  await page.getByRole('button', { name: 'Start your career' }).click();
  await page.getByRole('button', { name: 'Start 2008' }).click();
  await expect(page.getByRole('heading', { name: 'Asha Rao' })).toBeVisible();
  // The selectors can leave someone new out of the first few.
  await expect(async () => {
    await page.getByRole('button', { name: 'Play it out without you watching' }).click({ timeout: 2000 });
    await expect(page.getByRole('heading', { name: /^(Won|Lost|Drawn|A draw|Match drawn|Tied)/ })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Carry on' }).click();
  await page.getByRole('button', { name: 'Save and leave' }).click();
  await page.getByRole('button', { name: 'Manage' }).click();
  await page.getByRole('button', { name: 'Make a copy' }).click();
  await expect(page.getByRole('button', { name: /^Asha Rao copy/ }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Manage' }).first().click();
  await page.getByLabel('Name', { exact: true }).fill('The long road');
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(page.getByRole('button', { name: /^The long road/ }).first()).toBeVisible();
  // Closed and opened again, it's all still here.
  await page.reload();
  await expect(page.getByRole('button', { name: /^The long road/ }).first()).toBeVisible();

  // Back again: it all goes to the account, where another phone finds it.
  await start(port, dir);
  await page.reload();
  const list = () => fetch(`${at}/innings/api/saves`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json() as Promise<{ saves: { name: string }[] }>).then((r) => r.saves.map((s) => s.name).sort(), () => []);
  await expect.poll(list, { timeout: 30_000 }).toEqual(['Asha Rao copy', 'The long road']);
  const other = await browser.newPage({ serviceWorkers: 'block' });
  await signIn(other, at);
  await other.goto(`${at}/innings/`);
  await expect(other.getByRole('button', { name: /^The long road/ }).first()).toBeVisible({ timeout: 15_000 });
  await other.close();
  expect(errors).toEqual([]);
});

test('the players, a famous match, the nets and the 3D ground all open with no server', async ({ page }, info) => {
  const { at, errors } = await cutOff(page, info.project.name, 1);
  const played = async (name: string) => {
    await expect(page.locator('.in-power').first()).toBeVisible({ timeout: 40_000 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `test-results/offline/${name}-${info.project.name}.png` });
  };
  await page.getByRole('button', { name: 'Players and teams' }).click();
  await page.getByPlaceholder(/./).or(page.getByRole('searchbox')).first().fill(LIBRARY ? 'Dravid' : 'Kerala');
  await expect(page.getByText(LIBRARY ? /Dravid/ : /Kerala Player/).first()).toBeVisible({ timeout: 20_000 });
  // None of the ground, the players or their faces had been needed before now.
  await page.goto(`${at}/innings/#famous`);
  await page.locator('.in-famous button').first().click();
  await page.getByRole('button', { name: 'Take over' }).click();
  const start = page.getByRole('button', { name: 'Start batting' });
  await expect(page.locator('.in-power, .in-plan').or(start).first()).toBeVisible({ timeout: 40_000 });
  await page.goto(`${at}/innings/?again#nets`);
  await page.getByRole('button', { name: 'Bat in the nets' }).click();
  await played('nets');
  expect(errors).toEqual([]);
});

test('games kept the old way move across, and a phone that was never made ready says so', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('glint.session', JSON.stringify({ token: 't', user: { id: 1, name: 'Host', createdAt: 0, isAdmin: true } }));
    localStorage.setItem('innings.in.1', '1');
    if (!sessionStorage.getItem('put')) localStorage.setItem('innings.save.1.2', JSON.stringify({ rev: 3, sent: false, at: 5, about: 'Over 3', save: { v: 1, kind: 'match', name: 'Old one', mins: 1 } }));
    sessionStorage.setItem('put', '1');
  });
  await page.route('**/innings/api/**', (r) => r.abort());
  for (let n = 0; n < 2; n++) {
    await page.goto('http://127.0.0.1:8841/innings/');
    await expect(page.getByRole('button', { name: /^Old one/ })).toBeVisible();
    await expect(page.getByText('this phone didn’t finish getting ready')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('innings.save.1.2'))).toBeNull();
  }
});

test('a new version that doesn’t all arrive falls back to the complete one', async ({ page }, info) => {
  const port = info.project.name === 'webkit' ? 8856 : 8855;
  const at = `http://127.0.0.1:${port}`;
  await start(port, mkdtempSync(join(tmpdir(), 'innings-offline-')));
  await signIn(page, at);
  await page.goto(`${at}/innings/`);
  await expect(page.getByText('Ready to play offline.')).toBeVisible({ timeout: 60_000 });
  // The worker looks after the page from its next visit. Then the next page it's given asks for a file nobody has.
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.evaluate(async () => {
    const page = await (await fetch('/innings/')).text();
    const pages = await caches.open('pages-v4');
    await pages.put('/innings/', new Response(page.replace(/\/assets\/innings-[^"]+\.js/, '/assets/innings-gone.js'), { headers: { 'content-type': 'text/html' } }));
    // Nothing complete would be there to fall back on without this.
    if (!(await (await caches.open('innings-v1')).match('/innings/'))) throw new Error('not kept');
  });
  const html = await page.evaluate(() => caches.open('pages-v4').then((c) => c.match('/innings/')).then((r) => r!.text()));
  await page.evaluate((h) => { document.open(); document.write(h); document.close(); }, html);
  await expect(page).toHaveURL(/\?kept/, { timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'The Long Innings' })).toBeVisible();
  expect(await page.evaluate(async () => (await (await caches.open('innings-v1')).keys()).length)).toBeGreaterThan(30);
});

test('someone who’s no longer let in loses the players kept on the phone', async ({ page }, info) => {
  const port = info.project.name === 'webkit' ? 8858 : 8857;
  const at = `http://127.0.0.1:${port}`;
  const dir = mkdtempSync(join(tmpdir(), 'innings-offline-'));
  await start(port, dir);
  await signIn(page, at);
  await page.goto(`${at}/innings/`);
  await expect(page.getByText('Ready to play offline.')).toBeVisible({ timeout: 60_000 });
  await stop(port);
  await page.goto(`${at}/innings/`);
  await expect(page.getByText('You’re offline. Everything still works')).toBeVisible({ timeout: 20_000 });
  await start(port, dir);
  const d = new DatabaseSync(join(dir, 'games.db'));
  d.exec('UPDATE users SET is_admin = 0');
  d.close();
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(page.getByText('The Long Innings is private for now')).toBeVisible({ timeout: 15_000 });
  const left = () => page.evaluate(() => new Promise((ok) => { const r = indexedDB.open('innings'); r.onsuccess = () => { const g = r.result.transaction('kept').objectStore('kept').getKey('library'); g.onsuccess = () => { r.result.close(); ok(g.result ?? null); }; }; }));
  await expect.poll(left).toBeNull();
});

test('a game opened in a second tab carries on there, and the first lets go', async ({ page, context }) => {
  const keep = (p: Page) => p.route('**/innings/api/**', (r) => r.abort());
  await context.addInitScript(() => {
    localStorage.setItem('glint.session', JSON.stringify({ token: 't', user: { id: 1, name: 'Host', createdAt: 0, isAdmin: true } }));
    localStorage.setItem('innings.in.1', '1');
    if (!localStorage.getItem('put')) localStorage.setItem('innings.save.1.2', JSON.stringify({ rev: 0, sent: false, at: 5, about: 'Over 3', save: { v: 1, kind: 'career', name: 'Old one', mins: 1 } }));
    localStorage.setItem('put', '1');
  });
  await keep(page);
  await page.goto('http://127.0.0.1:8841/innings/#play/2');
  await page.waitForTimeout(800);
  const second = await context.newPage();
  await keep(second);
  await second.goto('http://127.0.0.1:8841/innings/#play/2');
  await expect(page.getByRole('heading', { name: 'Open in another tab' })).toBeVisible();
  await expect(second.getByRole('heading', { name: 'Open in another tab' })).toHaveCount(0);
});

test('the home page still has the game with no connection, but only for someone let in', async ({ page }, info) => {
  const { at } = await cutOff(page, info.project.name, 4);
  await page.goto(`${at}/`);
  const tile = page.getByRole('link', { name: /The Long Innings/ });
  await expect(tile).toBeVisible();
  await tile.click();
  await expect(page.getByText('You’re offline. Everything still works')).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => localStorage.removeItem('innings.in.1'));
  await page.goto(`${at}/`);
  await expect(page.getByRole('link', { name: /Color Stack/ })).toBeVisible();
  await expect(tile).toHaveCount(0);
});
