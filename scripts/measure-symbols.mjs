// Measures each glyph's painted extent so the card layout can pack by real outlines.
// Renders every symbol at 128x128 in headless Chromium; radius is the farthest pixel
// with alpha > 60 from the box centre, as a fraction of half the box side.
// Writes scripts/symbol-radii.json ({ iconifyName: radius }).
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from '@playwright/test';
import { SYMBOLS } from './symbols.list.mjs';

const require = createRequire(import.meta.url);
const set = JSON.parse(readFileSync(require.resolve('@iconify-json/fluent-emoji-flat/icons.json'), 'utf8'));
const SIZE = 128;

function standaloneSvg(name, i) {
  const icon = set.icons[name] ?? set.icons[set.aliases?.[name]?.parent];
  if (!icon) throw new Error(`Unknown icon ${name}`);
  const w = icon.width ?? set.width ?? 16;
  const h = icon.height ?? set.height ?? 16;
  const body = icon.body
    .replace(/id="([^"]+)"/g, `id="g${i}-$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#g${i}-$1)`)
    .replace(/href="#([^"]+)"/g, `href="#g${i}-$1"`);
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}" width="${SIZE}" height="${SIZE}">${body}</svg>`;
}

const browser = await chromium.launch();
const page = await browser.newPage();
const radii = {};
for (const [i, [name]] of SYMBOLS.entries()) {
  const svg = standaloneSvg(name, i);
  const r = await page.evaluate(
    async ({ svg, size }) => {
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, size, size);
      const d = ctx.getImageData(0, 0, size, size).data;
      let max2 = 0;
      const mid = size / 2;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (d[(y * size + x) * 4 + 3] > 60) {
            const dx = x + 0.5 - mid, dy = y + 0.5 - mid;
            max2 = Math.max(max2, dx * dx + dy * dy);
          }
        }
      }
      URL.revokeObjectURL(url);
      return Math.sqrt(max2) / mid;
    },
    { svg, size: SIZE },
  );
  radii[name] = Math.round(r * 1000) / 1000;
}
await browser.close();
writeFileSync('scripts/symbol-radii.json', JSON.stringify(radii, null, 2) + '\n');
console.log(`Measured ${Object.keys(radii).length} symbols`);
