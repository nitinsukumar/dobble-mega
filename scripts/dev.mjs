// Runs the API server and both Vite dev servers together:
// Glint on http://localhost:5173/glint/, the site (home, Case Closed?, Word Handoff,
// Pocket Letter, Last Call) on http://localhost:5174/. The site server listens on the
// LAN too, so a phone on the same Wi-Fi can open http://<this computer's IP>:5174/lastcall/.
import { spawn } from 'node:child_process';
const run = (args) => spawn(process.execPath, args, { stdio: 'inherit', env: process.env });
const procs = [
  run(['--watch', 'server/index.ts']),
  run(['node_modules/vite/bin/vite.js']),
  run(['node_modules/vite/bin/vite.js', '-c', 'vite.site.config.ts']),
];
const stop = () => procs.forEach((p) => p.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
