import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { boot, OLDEST } from './boot/plugin.ts';
import { inningsKit } from './boot/kit.ts';
import { resolve } from 'node:path';

// The home page (/), Case Closed? (/case/), Word Handoff (/handoff/), Pocket Letter (/pocket/), Bellwether (/bellwether/) and the host's admin page (/admin/). Glint keeps its own build (vite.config.ts).
// Sign-in goes through Glint's API, so __BASE__ stays /glint for the shared session code.
const API = process.env.API_ORIGIN ?? 'http://localhost:8787';

export default defineConfig({
  root: 'site',
  base: '/',
  plugins: [react(), boot(), inningsKit()],
  define: { __BASE__: JSON.stringify('/glint') },
  build: {
    outDir: '../dist-site',
    emptyOutDir: true,
    target: OLDEST,
    rollupOptions: {
      input: {
        main: resolve('site/index.html'),
        case: resolve('site/case/index.html'),
        admin: resolve('site/admin/index.html'),
        handoff: resolve('site/handoff/index.html'),
        pocket: resolve('site/pocket/index.html'),
        bellwether: resolve('site/bellwether/index.html'),
        lastcall: resolve('site/lastcall/index.html'),
        scores: resolve('site/scores/index.html'),
        badly: resolve('site/badly/index.html'),
        excuse: resolve('site/excuse/index.html'),
        loveall: resolve('site/loveall/index.html'),
        stack: resolve('site/stack/index.html'),
        innings: resolve('site/innings/index.html'),
      },
    },
  },
  server: {
    port: 5174,
    host: true,
    proxy: {
      '/glint/api': { target: API },
      '/case/api': { target: API },
      '/handoff/api': { target: API },
      '/pocket/api': { target: API },
      '/pocket/ws': { target: API, ws: true },
      '/bellwether/api': { target: API },
      '/bellwether/ws': { target: API, ws: true },
      '/scores/api': { target: API },
      '/badly/api': { target: API },
      '/badly/ws': { target: API, ws: true },
      '/stack/api': { target: API },
      '/stack/ws': { target: API, ws: true },
      '/excuse/api': { target: API },
      '/innings/api': { target: API },
      '/lastcall/api': { target: API },
      '/lastcall/ws': { target: API, ws: true },
    },
  },
});
