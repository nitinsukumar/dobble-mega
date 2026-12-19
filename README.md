# Glint

A fast spot-the-match card game for the browser. It works on phones and desktops, and you can play solo or with up to 8 people.
It lives at **nitinsugu.io/glint**, the first game on the site.

## The game

Any two cards share exactly one symbol. Find it and tap it before anyone else.

- **Rush** (rooms, or solo against bots): everyone holds a card and races for the centre card.
  First to tap the shared symbol takes the centre card, and it becomes their new card.
  A wrong tap locks you out for 1 second. The most cards at the end wins.
- **Sprint** (solo): make as many matches as you can in 60 seconds.
  Every three in a row adds 2 seconds; a match slower than 4 seconds breaks the streak.
- **Freeze**: three wins in a row in Rush earn a freeze (hold up to 2). Using one blurs every opponent's cards for 1.6 seconds.
- **Decks**: every deck is a finite projective plane of order *q*. A plane has q² + q + 1 cards and the same number of symbols, with q + 1 symbols on each card.

  | Deck | Order | Cards | Symbols per card |
  |---|---|---|---|
  | Classic | 7 | 57 | 8 |
  | Mega | 9 (GF(9)) | 91 | 10 |
  | Insane | 11 | 133 | 12 |

  `shared/deck.test.ts` checks every pair of cards in every deck.
- **Twists**: *Greyscale* removes colour, so you match by shape alone. *Spin* keeps both cards slowly turning.
- **Bots**: Easy, Normal, Hard and Insane. Bots take longer on bigger cards and sometimes tap the wrong symbol.

Players pick a name with no password. The browser keeps a token for it.
Players also get a recovery code so they can sign in on another device.
The seeded player **Nitin Sugu** gets its recovery code from `SEED_RECOVERY_CODE`. If that isn't set, the server prints one the first time it starts.

## Code

```
shared/   rules engine, deck maths, card layout, bots, protocol (runs in the server and the browser)
server/   Fastify + WebSockets: rooms, accounts, history (SQLite via node:sqlite)
web/      React + Vite app
deploy/   Caddy + Docker Compose for the VPS
scripts/  symbol curation (symbols.list.mjs) and sprite build
```

Multiplayer is server-authoritative: the first valid tap to reach the server wins the round.
Solo games run the same engine in the browser, so they have no network lag.
The draw pile is never sent to clients.

Symbols are [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (Flat) by Microsoft, MIT licence.
`scripts/symbols.list.mjs` lists the 133 symbols in use. `npm run symbols` rebuilds the sprite.

## Develop

Needs Node 22.18 or newer, which runs the TypeScript server directly (`nvm use`).

```sh
npm install
npm run dev        # API on :8787, app on http://localhost:5173/glint/
npm test           # deck maths, rules, rooms over real WebSockets
npm run typecheck
```

## Deploy (Hostinger VPS)

The VPS runs Docker. Caddy serves HTTPS for `nitinsugu.io` and routes `/glint` to the game container.
The SQLite database is in the `glint_data` volume.

```sh
VPS=root@<vps-ip> ./deploy/deploy.sh
```

To add another game, add a service to `deploy/compose.yaml` and a `handle /<game>*` block to `deploy/caddy/Caddyfile`.

## Word Handoff (`/handoff/`)

Put one word between two clues to make two phrases; that word starts the next row. Three dailies a day (two Normal, one Hard), a Catalog for practice, friend duels and leaderboards, on the same accounts as the other games.

The puzzle pack contains every answer, so it is **not in this repo**. Put the pack's files in `server/handoff-data/` (ignored by git): `Word_Handoff_100.json`, `validate.py` and `validation_report.json`. The server imports the combined JSON into SQLite the first time it starts and never again for the same catalog version. Don't add `normal.json` or `hard.json`.

```sh
npm run build && npm start                     # everything on http://localhost:8787/handoff/
npm run handoff:check                          # rebuild the pack from the imported rows and run the supplied validator on it
npm run handoff:check -- data/glint.db         # the same, against a real database
```

- **Launch date.** Day 1 of the 20-day schedule is `WH_LAUNCH_DATE` (YYYY-MM-DD, India time), e.g. `WH_LAUNCH_DATE=2027-01-01 npm start`. If it isn't set, the first start stores that day's date in the database, so a fresh setup opens on a playable day 1 and keeps that date across restarts. Days roll over at midnight Asia/Kolkata. After day 20 the home page says there are no new dailies and all 60 are in the Catalog.
- **Ranked.** Timing, attempts and validation happen on the server. Solutions, dead ends, future boards and the phrase table never reach the browser before a run is finished. Each Check carries a submission id (retries are free) and the run's revision (a stale tab gets a 409).
- **Guests** can play the tutorial and the Catalog under a random key kept on their device. Ranked dailies, duels, friends and leaderboards need a circle account.
- Code: `shared/handoff.ts` (rules, solver, scoring), `server/handoff.ts` (API under `/handoff/api`), `server/handoff-content.ts` (import), `site/src/handoff/` (app).

## Pocket Letter (`/pocket/`)

A word puzzle on a 3 x 4 board of letters plus one spare letter in your pocket. Tap a tile to drop the pocket letter into it; the letter it replaces goes into your pocket. A swap only counts if it makes a real word and changes the word. Make all three rows fit the board's theme (say, "At the bakery") in as few swaps as you can. The home page is a path through all 600 boards, with no dates and no locks: Easy (#1-250), Medium (#251-500) and Hard (#501-600), each in pack order, with a Continue button that opens the next unsolved one and a Next puzzle button after every solve. Boards show as solved (✓), perfect (★, unassisted at par) or started (◐), and any of them can be replayed. There is also a tutorial and an example, and head-to-head duels: both players bid how few swaps they need, the lowest bid has to prove it against the clock, three rounds, best score wins. No sign-in needed; a signed-in name is just the default duel name.

The puzzle pack contains every answer and route, so it is **not in this repo**. Put the two supplied files in `server/pocket-data/` (ignored by git, but copied into the Docker image like `handoff-data`): `pocket_letter_puzzles.json` and `pocket_letter_check.py`. The server reads every pack file in that folder on start. Without it, `/pocket/` still loads but has no boards.

```sh
npm install && npm run build && npm start      # everything on http://localhost:8787/pocket/
npm test                                       # unit tests, including the API and duels over real sockets
npm run e2e                                    # Playwright: builds, then runs Chromium and WebKit at 390 x 844
python3 server/pocket-data/pocket_letter_check.py   # the reference checker, against the pack
```

- **The path.** `GET /pocket/api/path` lists every board of the pack's `daily` array (id, number, difficulty, theme name; no words, par or route), `GET /pocket/api/board/:id` serves any of them (duel boards and examples are 404), and `/reveal` accepts any of them once solved. The app does not use dates. The older `/season`, `/daily`, `/daily/:date` and `/archive` routes still work, so dailies can come back; `PL_SEASON_START` (YYYY-MM-DD, UTC; default: the date of the first start) only matters to them.
- **Progress.** Kept in the browser as `pocket.progress.v1`: which boards are solved (first finish of any kind, with swaps and par once known) and the best unassisted swap count per board. On first load it is built from the old `pocket.save.v2.*` finished saves and `pocket.stats.v1` best scores; the old keys are left alone. Par is stored from the reveal at the end of a solve, so a board shows ★ once its par is known.
- **Spoilers.** Before a finish the browser never gets a puzzle's par, route or the real theme answers. The accepted words reach the browser only as salted hashes.
- **Content versions.** To change the pack, add a new file with `"version": 3` next to the old one; don't edit the old one. Games and saved attempts stay pinned to the version they started on, so older boards keep working while new days use the newest version.
- **Extending a season.** Append a verified batch of days to the newest pack file (never reorder or edit days already published), then run `python3 server/pocket-data/pocket_letter_check.py` and `npm test`. Both must pass before you deploy.
- **Browser tests.** `npm run e2e` reads its routes from the pack on disk at run time, so it needs `server/pocket-data/` and skips with a message if it's missing. It starts its own servers on ports 8841 and 8842 with throwaway databases. It runs `node server/index.ts` directly, because `npm start` sets `NODE_ENV=production`, which switches off the test-only settings below; it also unsets `LOG_LEVEL`, which stops the server booting if it holds a non-pino value.
- **Test-only settings** (ignored when `NODE_ENV=production`): `PL_DUEL_BID_MS`, `PL_DUEL_PROVE_MS`, `PL_DUEL_BREAK_MS` and `PL_DUEL_REVEAL_MS` shorten the duel phases. `PL_FAKE_NOW` is the time in milliseconds since the epoch the server believes it is at boot (it only affects the dated routes).
- **Code.** `shared/pocket.ts` (rules, solver), `server/pocket.ts` (API under `/pocket/api`), `server/pocket-duel.ts` (duels over WebSockets at `/pocket/ws`), `site/src/pocket/` (app), `e2e/` (browser tests).

### Known limitations

- **Answers can be brute-forced.** The accepted words for a theme reach the browser as salted hashes so the page can show a row fits. A determined player can hash every word of the public dictionary against them and recover the list. This keeps casual peeking out, not a determined cheat. A fully hidden check would need a server round trip on every tap, which would cost the instant feel.
- **Progress lives in the browser.** Clear the site's storage, or switch device, and the path starts over. There are no accounts or leaderboards for solo play.
- **Duels are in memory with a database backup.** A room lasts a couple of hours; a restart restores live rooms but an in-flight round's clocks are re-armed from their stored deadlines.
- **Both duel players need to be online.** A short disconnect is covered (the app reconnects and a repeated action counts once), but a player gone for a whole phase loses that phase.
- **Duels need `server/pocket-data/` to hold at least the duel boards.** Without them, creating a duel says duels aren't available.

## Bellwether (`/bellwether/`)

A phone-first physics game for one thumb. The thumb slides a trolley along a rail; a brass ball hangs from it and swings into three bells (C, E, G). Ring the bells in the order the tower asks for, with one slide. Built from the kit in `bellwether-kit/` (committed unchanged; the brief is `bellwether-kit/BUILD_BELLWETHER.md`, the scoring rules `bellwether-kit/ENGINEERING.md`).

- **Opening.** A first visit lands straight in the original tower with one instruction, "Slide right, lift, and let it swing." A quick full slide rings E then G; the same tower slid evenly over about a second rings G on the way out and E coming back.
- **Solo.** All 600 towers of `bellwether-kit/puzzles/towers.json`, open by tier (Easy 250, Medium 250, Hard 100), with Continue, Replay and Next. Hints come in order: the distance (a mark on the rail), the duration, then "Show me", which feeds the reference swipe to the same engine. Progress is kept in this browser as `bellwether.progress.v1`, keyed by pack version and puzzle ID (★ unassisted, ✓ with a hint). Free play keeps the reference demo's original tower.
- **Daily.** The same tower for everyone on a UTC date: day 0 is 2026-12-19, day *n* is entry *n* mod 598 of a fixed shuffle of the pack without the two tutorial towers. Pack version 1 and that order are frozen (`shared/bellwether.test.ts` pins them). Retries are free; the share text holds the date, puzzle ID, attempts and simulated swing time, nothing that gives the swing away.
- **Versus.** A private room with a five-letter code or link, for two phones. Both get the same puzzle, physics version, rest state and countdown; the round runs on one shared 180 Hz tick clock. Each phone streams its tick-indexed slider inputs to the server, which replays any claimed solve through the shared engine. The earliest solve tick wins (it waits 1.5 s for an equal or earlier one; equal ticks tie). The opponent shows as a ghost ball with a softer chime you can switch off. Rooms are in memory; a player gone 30 s mid-round forfeits; idle rooms expire after 30 minutes; rematch deals a new tower.

```sh
npm run build && npm start                     # http://localhost:8787/bellwether/
npm run bellwether:verify                      # the kit's verifier, unchanged, against the bundled bank
npm test                                       # includes shared/bellwether.test.ts (all 600 recipes through the production engine) and server/bellwether.test.ts (rooms over real sockets)
npm run e2e:bellwether                         # Playwright on its own port (8851): Chromium, WebKit, Pixel 7 and iPhone 14 emulation
cd bellwether-kit && python3 -m http.server 8000   # the reference demo, untouched, at http://localhost:8000/reference/
```

- **One engine.** `shared/bellwether-physics.ts` is a line-for-line port of `reference/physics.js` (a test checks it bit for bit against the reference module). `shared/bellwether.ts` is the attempt reducer that solo, the hint, the tests and the Versus server all run. Physics changes must bump `PHYSICS_VERSION` and pass the whole pack again; Versus refuses a room on a different physics or pack version.
- **Code.** `shared/bellwether*.ts` (engine, rules, daily, protocol), `server/bellwether.ts` (Versus at `/bellwether/ws`), `site/src/bellwether/` (app), `e2e/bellwether.spec.ts`. Test results and limitations: `docs/bellwether-testing.md`.
