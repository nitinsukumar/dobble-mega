import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** The oldest browsers every game is built for: Android phones that stopped updating around 2019. */
export const OLDEST = ['chrome73', 'safari13'];

/**
 * `100dvh` is the height you can see, without the address bar. Browsers before 2022 drop the whole line, so each
 * one gets a twin ahead of it that uses `--vh`, which boot.js keeps right on those browsers.
 */
export const seenHeights = (css: string) =>
  css.replace(/([{;]|\*\/)(\s*)([a-z-]+\s*:[^;{}]*?\d[ds]vh[^;{}]*)(?=[;}])/g, (_, before, gap, line) =>
    `${before}${gap}${line.replace(/([\d.]+)[ds]vh/g, 'calc(var(--vh, 1vh) * $1)')};${gap}${line}`);

/** Puts boot.js straight into every page, ahead of everything else. */
export function boot(): Plugin {
  return {
    name: 'boot',
    enforce: 'pre',
    transform: (code, id) => (/\.css$/.test(id) ? { code: seenHeights(code), map: null } : undefined),
    transformIndexHtml: () => [{ tag: 'script', injectTo: 'head-prepend', children: readFileSync(new URL('./boot.js', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s+/gm, '') }],
  };
}
