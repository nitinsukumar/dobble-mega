// Opens every game in real Chrome on Android and plays Color Stack and The Long Innings by touch.
//
//   npm run android                              this build, on the phone plugged in, or on two emulators
//   node scripts/android.mjs https://nitinsugu.io   the live site instead
//
// Emulators: `old` (Android 11, Chrome 91) and `new` (Android 15, Chrome 124); see the README for setting them up.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SDK = process.env.ANDROID_HOME ?? '/opt/homebrew/share/android-commandlinetools';
const ADB = join(SDK, 'platform-tools/adb');
if (!existsSync(ADB)) throw new Error(`No Android tools in ${SDK}. See "Checking on Android" in the README.`);
const LIVE = process.argv[2];
const PORT = 5220;
const PLAIN = 5221;
const HOST = { name: 'Host', recoveryCode: 'host-code-1234' };
// Through adb's tunnel, so it counts as a secure page and the offline helper runs as it does live.
const site = LIVE ? new URL(LIVE).origin : `http://localhost:${PORT}`;
const GAMES = ['', 'glint', 'case', 'handoff', 'pocket', 'bellwether', 'lastcall', 'excuse', 'badly', 'loveall', 'stack', 'innings', 'scores'];
const shots = join(tmpdir(), 'android-shots');
mkdirSync(shots, { recursive: true });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (serial, ...args) => execFileSync(ADB, ['-s', serial, ...args], { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] });
const devices = () => execFileSync(ADB, ['devices']).toString().split('\n').slice(1).map((l) => l.split('\t')).filter((l) => l[1]?.trim() === 'device').map((l) => l[0]);
const mine = [];

/** Plain canvases with no game code, on an address of their own so they don't share a process with the games. If these don't show, the emulator's graphics are at fault, not a game. */
const CONTROL = `<!doctype html><meta name=viewport content="width=device-width"><body style="margin:0;background:#000"><canvas id=a width=600 height=300 style="display:block;width:100vw;height:30vh"></canvas><canvas id=b width=600 height=300 style="display:block;width:100vw;height:30vh"></canvas><script>
var g=a.getContext('2d'),w=b.getContext('webgl');(function f(){g.fillStyle='#ff0000';g.fillRect(0,0,600,300);if(w){w.clearColor(0,1,0,1);w.clear(16384)}requestAnimationFrame(f)})()</script>`;

async function phone(serial) {
  const emulator = serial.startsWith('emulator-');
  const sh = (c) => adb(serial, 'shell', c).toString().trim();
  const android = sh('getprop ro.build.version.release');
  const tag = emulator ? `android${android}` : 'phone';
  const failed = [];
  const say = (ok, name, text) => {
    if (!ok) failed.push(name);
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${tag.padEnd(10)} ${name.padEnd(12)} ${text}`);
  };
  if (emulator) {
    sh('pm clear com.android.chrome'); // no tabs, saves or files from last time
    // Android 11's emulator can't show canvases drawn on the graphics chip, in any page.
    sh(`echo 'chrome --disable-fre --no-first-run ${+android < 13 ? '--disable-accelerated-2d-canvas' : ''}' > /data/local/tmp/chrome-command-line`);
    sh('am set-debug-app --persistent com.android.chrome');
    if (+android >= 13) sh('pm grant com.android.chrome android.permission.POST_NOTIFICATIONS');
  }
  for (const p of [PORT, PLAIN]) adb(serial, 'reverse', `tcp:${p}`, `tcp:${p}`);
  const local = +adb(serial, 'forward', 'tcp:0', 'localabstract:chrome_devtools_remote').toString();
  const mark = `http://127.0.0.1:${PLAIN}/?${Date.now()}`;
  sh(`am start -a android.intent.action.VIEW -n com.android.chrome/com.google.android.apps.chrome.Main -d '${mark}'`);

  let tab;
  for (let i = 0; i < 40 && !tab; i++) {
    await wait(500);
    tab = await fetch(`http://127.0.0.1:${local}/json`).then((r) => r.json()).then((l) => l.find((t) => t.url === mark), () => undefined);
  }
  if (!tab) return say(false, 'Chrome', 'did not open. Unlock the phone, and allow USB debugging.'), failed;
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const asked = new Map();
  let errors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) asked.get(m.id)?.(m.result);
    else if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).split('\n')[0]);
  };
  // A page that is busy or on its way out may never answer.
  const send = (method, params = {}) => Promise.race([new Promise((r) => (asked.set(++id, r), ws.send(JSON.stringify({ id, method, params })))), wait(5000)]);
  const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }))?.result?.value;
  await send('Page.enable');
  await send('Runtime.enable');
  if (!LIVE) {
    const session = await fetch(`http://127.0.0.1:${PORT}/glint/api/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(HOST) }).then((r) => r.text());
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `location.port === '${PORT}' && localStorage.setItem('glint.session', ${JSON.stringify(session)})` });
  }

  /** What is really on the glass: never ask the page, because reading a canvas can repair it. */
  const glass = (name) => {
    execFileSync('/bin/sh', ['-c', `"${ADB}" -s ${serial} exec-out screencap -p > "${join(shots, `${tag}-${name}.png`)}"`]);
    const raw = adb(serial, 'exec-out', 'screencap');
    const [w, h] = [raw.readUInt32LE(0), raw.readUInt32LE(4)];
    const from = raw.length - w * h * 4;
    let [red, green, vivid, all] = [0, 0, 0, 0];
    const seen = new Set();
    for (let y = Math.round(h * 0.15); y < h * 0.8; y += 6) for (let x = 0; x < w; x += 6) {
      const i = from + (y * w + x) * 4;
      const [r, g, b] = [raw[i], raw[i + 1], raw[i + 2]];
      all++;
      if (r > 220 && g < 60 && b < 60) red++;
      if (g > 200 && r < 90 && b < 90) green++;
      if (Math.max(r, g, b) > 150 && Math.min(r, g, b) < 70) vivid++;
      seen.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
    }
    return { red: red / all, green: green / all, vivid: vivid / all, colours: seen.size };
  };
  /** A real touch in the middle of an element. */
  let top;
  const tap = async (js) => {
    const p = await ev(`(() => { const e = ${js}; if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, devicePixelRatio]; })()`);
    if (!p) return false;
    if (top === undefined) {
      sh('uiautomator dump /sdcard/android-check.xml');
      const holder = sh('cat /sdcard/android-check.xml; rm /sdcard/android-check.xml').match(/compositor_view_holder"[^>]*bounds="\[\d+,(\d+)\]/);
      top = (holder ? +holder[1] : 0) + Math.round(56 * p[2]); // Chrome's address bar
    }
    await wait(200);
    sh(`input tap ${Math.round(p[0] * p[2])} ${Math.round(p[1] * p[2] + top)}`);
    return true;
  };
  const button = (re) => `[...document.querySelectorAll('button')].find((b) => ${re}.test(b.innerText) && b.offsetWidth)`;

  await wait(1500);
  console.log(`     ${tag}: Android ${android}, ${await ev('navigator.userAgent.match(/Chrome.[0-9]+/)[0]')}`);
  const control = glass('control');
  const flat = control.red > 0.1;
  const solid = control.green > 0.1;
  if (!flat) say(false, 'control', 'a plain canvas does not show, so nothing drawn here can be judged');
  if (!solid) console.log(`skip ${tag.padEnd(10)} 3D           plain WebGL does not show here, so 3D is not judged`);

  for (const game of GAMES) {
    errors = [];
    const t = Date.now();
    await ev('window.__left = true');
    await send('Page.navigate', { url: `${site}/${game && `${game}/`}` });
    let up = false;
    while (!up && Date.now() - t < 15_000) {
      await wait(150);
      up = await ev("document.readyState === 'complete' && document.getElementById('root')?.childNodes.length > 0 && !window.__left && location.origin === '" + site + "'");
    }
    const ms = Date.now() - t;
    await wait(700);
    const trouble = await ev("document.getElementById('boot-help')?.innerText");
    glass(game || 'hub');
    say(up && !trouble && !errors.length, game || 'hub', [up ? `opened in ${ms} ms` : 'stayed blank', trouble, ...errors].filter(Boolean).join(' | '));

    if (game === 'stack' && flat) {
      await tap(button('/^Easy/'));
      await wait(2500);
      const board = glass('stack-board');
      say(board.vivid > 0.08, 'hoops show', `${Math.round(board.vivid * 100)}% of the screen is hoops`);
      say(await ev("document.querySelector('.cs-tools').getBoundingClientRect().bottom <= innerHeight + 1"), 'buttons fit', 'Undo, Hint and Start again are above the bottom edge');
      const count = () => ev("parseInt(document.querySelector('.cs-moves').innerText)");
      const before = await count(); // a board left half done is still there
      await tap("[...document.querySelectorAll('.cs-post')].find((p) => !/empty|done/.test(p.getAttribute('aria-label')))");
      await wait(600);
      await tap("[...document.querySelectorAll('.cs-post')].find((p) => /empty/.test(p.getAttribute('aria-label')))");
      await wait(1300);
      glass('stack-moved');
      const after = await count();
      await tap(button('/^Undo/'));
      say(after === before + 1, 'hoop moves', `moves went from ${before} to ${after} after two touches`);
    }
    if (game === 'innings' && !LIVE && solid) {
      await ev("location.hash = '#nets'");
      await wait(1000);
      await tap(button('/^Bat in the nets/'));
      let ground = { colours: 0 };
      for (let i = 0; i < 12 && ground.colours < 150; i++) (await wait(1500), (ground = glass('innings-nets')));
      say(ground.colours >= 150 && !errors.length, 'nets in 3D', [`${ground.colours} colours on screen`, ...errors].join(' | '));
    }
  }
  await fetch(`http://127.0.0.1:${local}/json/close/${tab.id}`).catch(() => {});
  ws.close();
  adb(serial, 'forward', '--remove', `tcp:${local}`);
  for (const p of [PORT, PLAIN]) adb(serial, 'reverse', '--remove', `tcp:${p}`);
  return failed;
}

/** The phone plugged in, or our two emulators, started if they aren't running. */
async function phones() {
  const real = devices().filter((d) => !d.startsWith('emulator-'));
  if (real.length) return real;
  const name = (d) => adb(d, 'emu', 'avd', 'name').toString().split(/\r?\n/)[0];
  const find = () => {
    const on = new Map(devices().map((d) => [name(d), d]));
    return ['old', 'new'].map((n) => [n, on.get(n)]);
  };
  for (const [n, on] of find()) if (!on) {
    console.log(`     starting the ${n} emulator`);
    // Drawn by the processor: the Mac's graphics chip shows canvases wrongly.
    mine.push(spawn(join(SDK, 'emulator/emulator'), ['-avd', n, '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-gpu', 'swiftshader_indirect', '-memory', '3072'], { stdio: 'ignore', env: { ...process.env, ANDROID_SDK_ROOT: SDK } }));
  }
  for (let i = 0; i < 90; i++) {
    const all = find().map(([, d]) => d);
    if (all.every((d) => d && adb(d, 'shell', 'getprop sys.boot_completed').toString().trim() === '1')) return all;
    if (i % 5 === 4) execFileSync(ADB, ['reconnect', 'offline'], { stdio: 'ignore' });
    await wait(2000);
  }
  throw new Error('The emulators did not start.');
}

const plain = createServer((_, res) => res.setHeader('content-type', 'text/html').end(CONTROL)).listen(PLAIN, '127.0.0.1');
let server;
const quit = () => (server?.kill(), mine.forEach((e) => e.kill()));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => (quit(), process.exit(1)));
let bad = true;
try {
  if (!LIVE) {
    const db = join(mkdtempSync(join(tmpdir(), 'android-db-')), 'test.db');
    server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'], {
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'error', PORT: String(PORT), HOST: '127.0.0.1', DB_FILE: db, SEED_USER: HOST.name, SEED_RECOVERY_CODE: HOST.recoveryCode },
    });
    for (let i = 0; i < 60 && !(await fetch(`http://127.0.0.1:${PORT}/glint/api/health`).then((r) => r.ok, () => false)); i++) await wait(250);
  }
  const results = await Promise.all((await phones()).map(phone));
  bad = results.flat().length > 0;
  console.log(`\n${bad ? `Failed: ${results.flat().join(', ')}` : 'Everything works.'}\nPictures: ${shots}`);
} finally {
  quit();
  plain.close();
}
process.exit(bad ? 1 : 0);
