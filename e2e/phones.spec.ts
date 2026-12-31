import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// What has to hold for games to open on phones that stopped getting updates, and for a page that can't start to say so.
const SITE = 'http://127.0.0.1:8841';
const PAGES = ['/', '/glint/', '/case/', '/handoff/', '/pocket/', '/bellwether/', '/lastcall/', '/excuse/', '/badly/', '/loveall/', '/stack/', '/innings/', '/scores/'];
test.use({ baseURL: SITE });

test('nothing built uses syntax that 2019’s browsers can’t read', () => {
  // One such character and the whole game is a blank page: Chrome before 85 can't read ??=, nor before 80 ?. and ??.
  const strings = /`(?:\\[\s\S]|[^`\\])*`|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g;
  for (const dir of ['dist/assets', 'dist-site/assets']) for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const code = readFileSync(`${dir}/${f}`, 'utf8').replace(strings, '""');
    expect(code.match(/.{0,30}(?:\?\?=|\|\|=|&&=|\?\?|\?\.[a-zA-Z_$[(]|static\{).{0,30}/)?.[0], f).toBeUndefined();
  }
});

for (const path of PAGES) {
  test(`${path} starts on a browser without the newer functions`, async ({ page }) => {
    await page.addInitScript(() => {
      const drop = (on: object, ...names: string[]) => names.forEach((n) => delete (on as Record<string, unknown>)[n]);
      drop(Array.prototype, 'at', 'findLast', 'findLastIndex', 'flat', 'flatMap');
      drop(String.prototype, 'at', 'replaceAll');
      drop(Object, 'hasOwn', 'fromEntries');
      drop(Promise, 'allSettled');
      drop(Element.prototype, 'replaceChildren');
      drop(CanvasRenderingContext2D.prototype, 'roundRect');
      drop(Path2D.prototype, 'roundRect');
      drop(window, 'structuredClone', 'queueMicrotask');
    });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(path);
    await expect(page.locator('#root > *').first()).toBeAttached();
    await page.waitForTimeout(600);
    await expect(page.locator('#boot-help')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test.describe('on Chrome 150 and later, where scrolling returns a promise', () => {
  test.beforeEach(({ page }) => page.addInitScript(() => {
    for (const on of [window, Element.prototype] as unknown as Record<string, (...a: unknown[]) => unknown>[]) for (const n of ['scroll', 'scrollTo', 'scrollBy', 'scrollIntoView']) {
      const real = on[n];
      if (real) on[n] = function (this: unknown, ...a: unknown[]) { real.apply(this, a); return Promise.resolve(); };
    }
  }));
  test('Color Stack opens a board, goes back, and opens another', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/stack/');
    // Short enough that the home page has to scroll.
    await page.setViewportSize({ width: 390, height: 420 });
    for (const level of ['Easy', 'Medium']) {
      await page.evaluate(() => { document.body.style.minHeight = '2000px'; window.scrollTo(0, 60); });
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(20);
      await page.getByRole('button', { name: new RegExp(`^${level}`) }).click();
      await expect(page.getByRole('group', { name: `${level} board 1` })).toBeVisible();
      expect(await page.evaluate(() => scrollY)).toBe(0);
      await page.getByRole('button', { name: 'Back' }).click();
      await expect(page.getByRole('heading', { name: 'Color Stack' })).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
  test('no screen hands React what scrolling returned', () => {
    // React keeps whatever an effect returns and calls it when the screen closes.
    const files = ['site/src', 'web/src'].flatMap((d) => readdirSync(d, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => `${d}/${f}`));
    const bad = files.filter((f) => /Effect\(\(\) => (?!\{|void )[^\n]*?\bscroll\w*\(/.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
});

test('full-height screens fit above the address bar on browsers without dvh', async ({ page }) => {
  await page.addInitScript(() => {
    const real = CSS.supports.bind(CSS);
    CSS.supports = ((...a: [string, string]) => !a.join().includes('dvh') && real(...a)) as typeof CSS.supports;
  });
  // The browser itself does know dvh, so drop those lines from the styles as an older one would.
  await page.route('**/*.css', async (r) => {
    const res = await r.fetch();
    await r.fulfill({ response: res, body: (await res.text()).replace(/[a-z-]+:[^;{}]*\d[ds]vh[^;{}]*;?/g, '') });
  });
  await page.goto('/stack/');
  await page.evaluate(() => document.documentElement.style.setProperty('--vh', '7px'));
  await page.getByRole('button', { name: /^Easy/ }).click();
  const box = await page.getByRole('button', { name: 'Hint' }).boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(700);
  await page.setViewportSize({ width: 390, height: 600 });
  await expect.poll(async () => { const b = await page.getByRole('button', { name: 'Hint' }).boundingBox(); return b!.y + b!.height; }).toBeLessThanOrEqual(600);
});

test.describe('a page that can’t start', () => {
  test.use({ serviceWorkers: 'block' });
  test('drops its saved copy and tries again by itself, keeping your progress', async ({ page }) => {
    let broken = true;
    await page.route('**/assets/stack-*.js', (r) => (broken ? ((broken = false), r.fulfill({ status: 404, body: '' })) : r.continue()));
    await page.goto('/scores/');
    await page.evaluate(async () => {
      localStorage.setItem('stack.done.easy', '4');
      for (const n of ['pages-v4', 'assets-v1', 'api-v1']) await caches.open(n);
    });
    const told = page.waitForRequest('**/glint/api/trouble');
    await page.goto('/stack/');
    expect((await told).postDataJSON()).toMatchObject({ page: '/stack/', stage: 'retry', what: expect.stringContaining('Could not load stack-') });
    await expect(page.getByText('Board 5')).toBeVisible();
    await expect(page.locator('#boot-help')).toHaveCount(0);
    expect(await page.evaluate(() => caches.keys())).toEqual(['api-v1']);
  });
  test('says so when it still can’t, and offers a way out', async ({ page }) => {
    await page.route('**/assets/stack-*.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'throw new Error("no such thing")' }));
    await page.goto('/stack/');
    const help = page.getByRole('alert');
    await expect(help).toContainText('This game couldn’t start');
    await expect(help).toContainText('no such thing');
    await expect(help.getByRole('link', { name: 'All games' })).toHaveAttribute('href', '/');
    await page.unroute('**/assets/stack-*.js');
    await help.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Color Stack' })).toBeVisible();
  });
});
