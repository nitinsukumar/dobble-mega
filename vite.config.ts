import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { boot, OLDEST } from './boot/plugin.ts';

const BASE = (process.env.BASE_PATH ?? '/glint').replace(/\/$/, '');
const API = process.env.API_ORIGIN ?? 'http://localhost:8787';

export default defineConfig({
  root: 'web',
  base: `${BASE}/`,
  plugins: [react(), boot()],
  define: { __BASE__: JSON.stringify(BASE) },
  build: { outDir: '../dist', emptyOutDir: true, target: OLDEST },
  server: {
    port: 5173,
    host: true,
    proxy: { [`${BASE}/api`]: { target: API, ws: true } },
  },
});
