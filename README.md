# Glint

A fast spot-the-match card game for the browser. It works on phones and desktops, and you can play solo or with up to 8 people.
It lives at **nitinsugu.io/glint**, the first game on the site.

## The game

Any two cards share exactly one symbol. Find it and tap it before anyone else.
The Indian symbol set uses dark outlines and soft shadows, with the symbols spread across each card so they don't touch.
Play fills the screen on browsers that support fullscreen.

- **Rush** (rooms, or solo against bots): everyone holds a card and races for the centre card.
  First to tap the shared symbol takes the centre card, and it becomes their new card.
  A wrong tap locks you out for 1 second. The most cards at the end wins.
- **Sprint** (solo): make as many matches as you can in 60 seconds.
  A wrong tap costs a second on your clock. In multiplayer, it locks only the player who tapped.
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

### Checking on Android

`npm run android` builds, opens every game in real Chrome on Android, and plays Color Stack and The Long Innings by touch. It takes about a minute and says what failed. `node scripts/android.mjs https://nitinsugu.io` checks the live site instead (without The Long Innings' nets, which need a sign-in).

- **A real phone:** turn on USB debugging (Settings > Developer options), plug it in and unlock it. The check uses it instead of the emulators.
- **Emulators:** `old` is Android 11 with Chrome 91, `new` is Android 15 with Chrome 124. To set them up (about 8 GB):

```bash
brew install --cask android-commandlinetools
sdkmanager --licenses
sdkmanager platform-tools emulator 'system-images;android-30;google_apis;arm64-v8a' 'system-images;android-35;google_apis;arm64-v8a'
avdmanager create avd -n old -d pixel_4 -k 'system-images;android-30;google_apis;arm64-v8a'
avdmanager create avd -n new -d pixel_7 -k 'system-images;android-35;google_apis;arm64-v8a'
```

The check first shows two plain canvases. If those don't appear, the emulator is at fault and not a game: `old` can't show 3D at all, so 3D is only judged on `new`.

`boot/` goes into every page. `boot.js` fills in functions older browsers lack, reloads once without saved copies if a game doesn't start, then says what went wrong and reports it (`page trouble` in the server log). The build targets Chrome 73 and Safari 13.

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

## Last Call (`/lastcall/`)

Five letters sit on a rail above the keyboard. Every 4 seconds the left one leaves and the small "next" letter slides in. Make one word of 3–5 letters from the rail before each letter leaves. A word scores its length, plus 2 if it uses the leaving letter (a *rescue*). A run is 15 letters, about one minute. Modes: a **Daily** (the same run for everyone on a UTC date), **Practice** (Easy, Medium, Hard), an untimed two-letter **rehearsal**, and **Live Versus** for two phones. No sign-in.

The content kit is committed as supplied in `lastcall-kit/` (pack `lc-en-v1`: 600 runs, `words.txt` is the whole accepted vocabulary, `familiar.txt` a subset). It has no hidden answers. The browser bundles it, so Solo works offline and without the server. Last Call uses a built-in English word list.

```sh
npm install
npm run lastcall:verify      # python3 lastcall-kit/qa/verify.py: independent solver over every beat, plus the scoring cases
npm test                     # rules, the 20 duel scenarios (fake clock), the room server over real sockets, client helpers
npm run typecheck
npm run build && npm start   # everything on http://localhost:8787/lastcall/
npm run e2e:lastcall         # build, then Playwright (Chromium + WebKit, 390 x 844) at the real 4-second cadence
npm run test:e2e             # every browser test (same as npm run e2e)
npm run dev                  # API :8787, Glint :5173/glint/, the site incl. Last Call on :5174/lastcall/
```

If your shell sets `LOG_LEVEL` to something pino doesn't know, run these as `env -u LOG_LEVEL npm test` (and the same for `npm start`).

**Play from a second phone on the same Wi-Fi.**
1. Find the computer's LAN address. On a Mac: `ipconfig getifaddr en0` (for example `192.168.1.20`).
2. Run `npm run dev` and open `http://192.168.1.20:5174/lastcall/` on both phones. Or use the built app: `npm run build && HOST=0.0.0.0 npm start`, then `http://192.168.1.20:8787/lastcall/` (`HOST` already defaults to `0.0.0.0`).
3. On the first phone: **Live Versus → Make a room**. Send the five-letter code or the invite link (`/lastcall/r/CODE`). The second phone joins by code (any case, spaces are fine) or by opening the link. Both tap **I'm ready**.
4. If the computer asks whether Node may accept incoming connections, allow it. Plain-HTTP LAN pages can't use the Clipboard API, so **Copy link** falls back to selecting the text.

**How Versus works.**
- **Server-owned clock.** The server owns the clock (`performance.now()`), word checking, each player's used words, speed points and reveals. Clients estimate the server's time from a few pings, only to draw the rail.
- **Speed points.** Beats settle 250 ms after each bell. The first accepted word on a beat earns +1, unless the two words arrived within 100 ms of each other.
- **What clients send.** Every submit carries the match ID, the beat and an attempt ID. A retried attempt gets its original answer, so a flaky connection can't score twice. Snapshots carry an increasing revision, and clients drop stale ones.
- **Grace.** If your latest draft for a beat reached the server before its bell, and it is at least two letters you could spell on that board, you get 250 ms after the bell to finish that same word. Starting a word on the new board, clearing the field, or reconnecting gives that up.
- **Reconnects.** A refresh keeps your seat through a token in `sessionStorage`. The clock keeps running through a disconnect, and a missed beat scores 0. Leaving on purpose clears the token.
- **Rematch.** Both players must agree. A rematch gets a new match ID, a different run in the same tier, and fresh word lists.
- **Rooms are in memory: restarting the server closes live rooms.** A lobby or finished room expires after 30 minutes idle. Its code then says "expired" for 6 hours.

**Code.**
- `shared/lastcall.ts`: rules, scoring, tile allocation, Daily calendar, best missed word.
- `shared/lastcall-match.ts`: the beat, bell, grace, lock, speed and settle reducer, used by Solo and by the server.
- `shared/lastcall-proto.ts`: the socket messages.
- `server/lastcall.ts`: rooms over `/lastcall/ws`.
- `site/src/lastcall/`: the app.
- `e2e/lastcall.spec.ts`: browser tests.

**Daily calendar.** Pinned to v1. Each tier is sorted by ID, then dealt into 50 blocks of `E M E M H E M E M H E M`. Day *n* after 2026-12-19 (UTC) plays `cycle[n mod 600]`. The date, run and pack version are fixed when the Daily page opens, so a game that crosses midnight keeps its run. The first finished Daily per date and the best score per tier are kept in `localStorage` (`lastcall.v1`). Replays are labelled and not recorded.

### Known limitations

- The tier labels describe content density, the number of familiar words on each board. They are not measured difficulty yet; collect playtest feedback before treating them that way.
- Results stay in the browser. There are no accounts or leaderboards for Last Call.
- Versus needs both players online at the start. There are no bots, by design.
- No sound in v1.

## Excuse Me (`/excuse/`)

Cross a busy station to the open gate, steering with a thumb stick below the station (touch anywhere to use it; arrow keys work too), without bumping into anyone. Every crossing you finish is recorded and joins the crowd, pacing back and forth for the rest of the run, so each one is harder. There is no clock. A bump costs one of three lives and sends you back to the edge you started from; the score is the number of crossings.

- **Who's in the station.** Every run starts with four people: friends' latest walks first, then regulars picked at random from the eight in `CHARACTERS` (`shared/excuse.ts`). Signed-out players and offline first visits meet only the regulars.
- **Two players.** One phone, taking turns in the same crowd. Three lives each; the first to run out loses.
- **What's kept.** The best score on the phone. When signed in: each player's latest solo walk (`excuse_walks`), how often it stopped a friend, and scores through `/glint/api/activity`.
- **Code.** `shared/excuse.ts` (rules, no DOM), `server/excuse.ts` (`/excuse/api/station`, `/excuse/api/run`), `site/src/excuse/`, `e2e/excuse.spec.ts`.

## Color Stack (`/stack/`)

Sort five rows of mixed-up hoops until every colour has a post to itself. No timer.

- **Rules.** `shared/stack/game.ts`. The top hoop, and matching ones under it, go onto the same colour or an empty post. A colour can finish on any post and then stays put. Easy is 5 colours, Medium 6, Hard 8, each with 2 empty posts.
- **Boards.** Dealt from a seed, so board 12 is the same on every phone. `solve()` (a beam search, about 30 ms) proves each one can be sorted, sets the target, and gives the hints. Changing `solve`, `deal`, `numbered` or `LEVEL` can change the numbered boards.
- **Drawing.** `hoops.ts` traces each hoop as a real torus once per size and colour, in plain JavaScript, so there are no image files and no WebGL. `stage.ts` copies those pictures to a canvas and moves them: up the post, across, down, each hoop following the last. The buttons over the posts are what taps, keyboards and tests use.
- **Old phones.** Sizes are worked out in JavaScript. The first version used CSS container units, which Android browsers before Chrome 105 don't have, and the board vanished there. Keep container units and `:has()` out of `stack.css`.
- **Two players.** The same board for both, first to sort it wins. On one phone each player has an end (`Table.tsx`); on two, rooms over `/stack/ws` joined by code or link (`/stack/r/CODE`). The server deals and checks every move, and either player can pick the level and start.
- **What's kept.** On the phone: boards sorted per level (`stack.done.easy` and so on) and the unfinished board. When signed in, results go through `/glint/api/activity` to the High scores page.
- **Code.** `shared/stack/`, `server/stack.ts`, `site/src/stack/`, `e2e/stack.spec.ts`.

## The Long Innings (`/innings/`)

A long cricket career game. It is private: only the host and people let in from the admin page can open it, and only they see it on the hub.

- **Ways in:** make a player, take over a real one in any year, captain a country, play one tour or cup, one match, or a famous match from the moment that mattered. Five saved games per person, saved after every ball on the phone and the account.
- **Careers** (`career.ts`): five stages, from domestic cricket to the Hall of Fame, about 80 hours in all. You move up on what you've done, never on time served. Between matches there is training (`training.ts`: skills only grow by playing their mini-game), injuries, staff, money, sponsors and the franchise auction.
- **Matches** (`match.ts`, `simulate.ts`, `middle.ts`): `match.ts` is the scorebook, as plain data that can be saved after any ball. `simulate.ts` plays the balls you don't. `middle.ts` is where a ball played by hand meets the match, and `seat.ts` decides which ones are yours. `factors.ts` holds everything else that tips a ball: strengths and weaknesses, nerves, tiredness, rhythm, wind and footmarks.
- **Famous matches** (`famous.ts`): `server/cricket-data/famous.txt` lists the matches, whose shoes you're in and where each starts. `8-famous.py` works out the exact state from the ball-by-ball record.
- **Playing:** one thumb. Flick where the ball should go, just before it arrives; hold first to hit it in the air; tap to block; do nothing to leave it. After a hit, tap to run and swipe down to send them back. Arrow keys, Shift and Space do the same.
- **Bowling:** hold and slide to move the mark, let go as the ring closes, and flick at the end for something different. On a keyboard: arrows, Space, and A, D, W or S for the flick. A skied hit is yours to catch.
- **Fielding:** slip catches, high catches and run outs, ten at a time.
- **The engine** is in `shared/innings/`: the ball's flight, swing, bounce and turn (`flight.ts`), who bowls what (`bowling.ts`), shots and timing (`batting.ts`), fielding (`field.ts`), running (`running.ts`), catches and throws (`catching.ts`), the computer's batters (`robot.ts`), and a session with the bat (`nets.ts`) or the ball (`spell.ts`). Challenge targets are in `targets.ts`. It runs at 240 steps a second and the same seed always bowls the same balls.
- **The player library** (Players and teams) covers everyone who played from 2000 to 2027: careers, yearly ratings and squads. It is private: `server/innings.ts` answers only the host and people the host has let in from the admin page. The data is about real players, lives in `server/cricket-data/` and is never committed.
- **Rebuilding it:** put Cricsheet's `all_male_json.zip` (as `male.zip`) and `people.csv` and a Wikidata list of ESPNcricinfo IDs (`wikidata.csv`) in `server/cricket-data/raw/`, then run `scripts/cricket/1-matches.py` to `9-ratings.py` in order, each with `server/cricket-data`. The second fetches Wikipedia slowly and picks up where it left off. Only `library.db` goes to the server. Match data is from [Cricsheet](https://cricsheet.org); career figures are from Wikipedia (CC BY-SA).
- **Ratings** weigh each year most, fade either side, count runs and wickets for less against weaker sides, compare scoring with that year's, and lean on the career average when there's little to go on. Those with hardly any ball-by-ball are marked as estimates.
- **The picture** is in `site/src/innings/`: `figure.ts` builds a player from a body, a face and painted kit, `rig.ts` poses the skeleton, `moves.ts` holds the batting and bowling movements, and `view.ts` puts it all in the ground.
- **Players** come from Microsoft's [Rocketbox avatars](https://github.com/microsoft/Microsoft-Rocketbox) (MIT licence). `scripts/build-players.mjs` and `scripts/build-player-textures.py` turn the originals into the small files in `site/src/innings/models/`.

## Love All (`/loveall/`)

Cartoon tennis with one thumb. While the ball is coming, hold and slide to aim, and let go as the ring closes. Flick up at the end for power, pull back first for topspin, flick down for slice. While it is going away a drag moves you. On a keyboard: arrows, space, 1 to 3 for the flicks and 4 for the star.

- **Physics.** `shared/loveall/physics.ts`: gravity, drag (0.51, as measured for new balls), lift from spin, and a bounce that trades spin for speed through the court's grip. It runs at 120 steps a second with no chance in it. Clay, hard and grass differ only in bounce and grip; those numbers are tuned by feel, not measured.
- **Shots.** `flickOf()` in `gesture.ts` reads how a touch ended; the target is whatever was aimed at before the flick. `SHOTS` in `match.ts` sets the pace, spin and risk of each. `solve()` picks the lowest climb that reaches the target and clears the net, easing off if the ball would go long.
- **Characters.** Two heroes and nine rivals in `people.ts`, all our own. Each has a kind (`KINDS`: legs, pace, accuracy, how fast the star fills) and a power shot. A beaten rival can be played.
- **Power shots.** `powers.ts`. Clean hits fill the star; tapping it (`arm`) makes you dash to the next ball and hit yours. `unleash()` corrects the aim so it always lands in, whatever it does in the air, and `flight()` applies its trick at the first bounce. Rivals use theirs as soon as they can. The long rally has none, so its scores stay comparable.
- **Story.** `story.ts`: an introduction, then a few lines before and after each of the nine matches, in three cups. Shown by `Story.tsx`; every scene can be skipped.
- **Opponents.** They hit with the same physics as you, each with their own habits. They miss mostly when stretched, rushed or tired, and attack soft balls down the middle. Beat one to meet the next; past the ninth they come round again, steadier and faster. A match is first to 7, by two.
- **Long rally.** Count the shots you land before three misses, against a partner who asks for a little more each time.
- **What's kept.** On the phone: `loveall.ladder` (opponents beaten), `loveall.rally`, `loveall.hero` and `loveall.intro`. When signed in, results go through `/glint/api/activity` to the High scores page.
- **Aiming.** `circle()` is everywhere a shot can land: on time it lands in the middle, early or late towards the edge (`strayOf`), and nothing else moves it. Power, fast or awkward balls and stretching widen it; holding early narrows it. The part outside the court is red. Short is a drop shot, over someone at the net is a lob. After the hit the circle stays, with the real landing spot (`landing`) in it.
- **Timing.** The racket takes `LAG` steps to come through, so the ring closes that long before the ball arrives. Early costs about half what late does.
- **Look.** three.js, loaded after the menu. `stage.ts` paints the court and stadium, `athlete.ts` builds a player on the skeleton, `toon.ts` turns them into a cartoon (big head, hands and feet, a hat and a face), `portraits.ts` photographs them for the menu, `strokes.ts` holds the key poses of each stroke, and `rig.ts` moves the body: planted feet, turning trunk, and arms solved so the strings are on the ball at contact. Slow phones get a lower resolution, then no shadows. Without a graphics chip, or when even that is too slow, `draw.ts` shows a flat court.
- **Players.** `site/src/loveall/models/*.bin` come from `scripts/build-athletes.py`, which needs numpy and a checkout of [MakeHuman](https://github.com/makehumancommunity/makehuman). Its body, skeleton and weights are CC0.
- **Code.** `shared/loveall/match.ts` (rules, movement, opponents; no DOM), `site/src/loveall/`, `e2e/loveall.spec.ts`.

## High scores (`/scores/`)

One page with a tab per game (`/scores/#lastcall`), for signed-in players. `server/scores.ts` defines every board; `shared/scores.ts` has the shapes. Glint, Word Handoff and Case Closed? are scored from what the server already keeps, the phone games from reported plays plus `phone_bests`: bests a phone held before it reported plays, sent when its player opens the hub or this page. A phone's old bests go to the first account that syncs it (`scores.owner` in localStorage).

## Badly Put (`/badly/`)

Guess the film from a terrible description, from four titles. Solo is a challenge: as many films as you can in 60 seconds or 2 minutes. No film has its own time limit; ask for up to two better clues whenever you like. A wrong guess costs five seconds.

- **Films.** `shared/badly/{english,hindi,tamil,malayalam}.ts`, one line each: `Title | year | worst clue | better clue | nearly fair clue`. Clues are our own words, at most 90 characters, and never use a word from the title; `shared/badly/badly.test.ts` checks that. Check a new film's clues against its plot before adding it.
- **Wrong answers** are films in the same language from about the same time. Films already asked on a phone wait until the unseen ones run out.
- **With friends.** Rooms of up to eight over `/badly/ws`, joined by code or link (`/badly/r/CODE`): ten films, one guess each per film, first right guess wins 3, 2 or 1 points depending on how many clues are up. There is no time limit: a new clue comes every ten seconds, and the film stays up until someone gets it, everyone has guessed, or the host shows the answer. Rooms live in memory, so a deploy closes them.
- **What's kept.** On the phone: best score per challenge (`badly.best.60`, `badly.best.120`), languages, films seen. When signed in, scores and wins go through `/glint/api/activity` to the High scores page.
- **Code.** `shared/badly/game.ts` (rules), `shared/badly/proto.ts` (messages), `server/badly.ts`, `site/src/badly/`, `e2e/badly.spec.ts`.
