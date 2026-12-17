// Runs the API server and the Vite dev server together.
import { spawn } from 'node:child_process';
const run = (args) => spawn(process.execPath, args, { stdio: 'inherit', env: process.env });
const procs = [run(['--watch', 'server/index.ts']), run(['node_modules/vite/bin/vite.js'])];
const stop = () => procs.forEach((p) => p.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
