// Dev-only visual check for the outlined symbols.
// Usage: node scripts/symbol-sheet.mjs <baseUrl> <sessionJsonPath> [outDir=test-results] [fileSuffix]
// Needs a running server (build first) and a seeded user's POST /glint/api/session response in the JSON file.
// Per engine (chromium, webkit) it writes:
//   symbol-sheet-<engine>.png        all symbols with the same outline underlay Card draws, large
//   symbol-sheet-<engine>-zoom.png   a 2x crop of the Home hero cards (real Card)
//   solo-<deck>-<engine>[-mono].png  a real solo game card pair (insane, classic), plain and mono
import { readFileSync, mkdirSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';

const [base = 'http://127.0.0.1:8870', sessionPath, outDir = 'test-results', suffix = ''] = process.argv.slice(2);
if (!sessionPath) throw new Error('usage: symbol-sheet.mjs <baseUrl> <sessionJsonPath> [outDir]');
const session = readFileSync(sessionPath, 'utf8');
mkdirSync(outDir, { recursive: true });

const solo = (deck, mono, spin = false) =>
  JSON.stringify({ mode: 'gauntlet', deck, bots: 2, level: 'easy', rounds: 30, modifiers: { mono, spin } });

for (const [name, type] of [['chromium', chromium], ['webkit', webkit]]) {
  const browser = await type.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript((s) => localStorage.setItem('glint.session', s), session);
  const page = await ctx.newPage();
  await page.goto(`${base}/glint/`);
  await page.waitForSelector('.card');

  // every glyph, drawn like Card does (underlay + shadow group), 96px cells
  await page.evaluate(() => {
    const n = document.querySelectorAll('svg > symbol[id^="g"], symbol[id^="g"]').length;
    const side = 80;
    const w = 2 * Math.max(0.8, (1.5 * side) / 40) * (32 / side);
    let cells = '';
    for (let i = 0; i < n; i++) {
      const x = (i % 14) * 96 + 48, y = Math.floor(i / 14) * 96 + 48;
      cells += `<g transform="translate(${x} ${y})"><use href="#g${i}" x="-40" y="-40" width="80" height="80" stroke="#1b1f3b" stroke-width="${w}" stroke-linejoin="round" paint-order="stroke"/><use href="#g${i}" x="-40" y="-40" width="80" height="80"/><text y="52" font-size="9" text-anchor="middle" fill="#333">${i}</text></g>`;
    }
    const host = document.createElement('div');
    host.id = 'sheet';
    host.className = 'card';
    host.style.cssText = 'position:absolute;left:0;top:0;z-index:9999;background:#fff;width:1344px;height:1000px;border-radius:0';
    host.innerHTML = `<svg viewBox="0 0 1344 ${Math.ceil(n / 14) * 96}" width="1344"><g class="face">${cells}</g></svg>`;
    document.body.append(host);
  });
  await page.locator('#sheet').screenshot({ path: `${outDir}/symbol-sheet-${name}${suffix}.png` });
  await page.evaluate(() => document.getElementById('sheet').remove());

  await page.locator('.card').first().screenshot({ path: `${outDir}/symbol-sheet-${name}-zoom${suffix}.png` });

  for (const [deck, mono, spin] of [['insane', false, false], ['insane', true, false], ['classic', false, false], ['classic', true, false], ['insane', false, true]]) {
    {
      await page.evaluate(([k, v]) => localStorage.setItem(k, v), ['glint.solo', solo(deck, mono, spin)]);
      await page.goto(`${base}/glint/solo`);
      await page.getByRole('button', { name: /start/i }).first().click();
      await page.waitForSelector('.card [data-sym]', { timeout: 15000 });
      await page.waitForSelector('.countdown', { state: 'detached', timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${outDir}/solo-${deck}-${name}${mono ? '-mono' : ''}${spin ? '-spin' : ''}${suffix}.png` });
    }
  }
  await browser.close();
}
