# Pocket Letter — implementation plan

**Spec:** `private/pocket-build-spec.md` (gitignored: it names a daily route) (the owner's build prompt, binding). Reference checker and pack: `server/pocket-data/pocket_letter_check.py`, `server/pocket-data/pocket_letter_puzzles.json` (gitignored, see Global Constraints).

**Goal:** Pocket Letter is the fourth game on nitinsugu.io, at `/pocket/`. It has the bakery tutorial, the animals example, a UTC daily with an archive, solo persistence, hints and share, and a server-authoritative two-player "Bid & Prove" duel over WebSockets. It reuses the existing stack: Node 22 runs TypeScript directly, Fastify + @fastify/websocket, node:sqlite, React 19 + Vite + wouter.

## Global Constraints (every task)

- **Public repo, hidden content.** The pack has every answer and route. It lives only in `server/pocket-data/`, which Task 2 adds to `.gitignore`. Never write a daily or duel board's words, solution, theme answer list or par into a tracked file (code, tests, fixtures, docs, hub art). Tests read the pack from disk at runtime and skip with a clear message if it is missing. The two examples (`tutorial`: FAKE·LOAN·BUGS / C, bakery; `animals-demo`: HEAL·CARE·FALL / S, animals) are public and may appear in tracked files.
- **Node:** run everything under Node 22: `source ~/.nvm/nvm.sh && nvm use >/dev/null` first (the default `node` is 19). Run tests with `LOG_LEVEL` unset: `env -u LOG_LEVEL npm test`. The baseline is 72 passing tests, and they must stay green.
- **Typecheck:** `npm run typecheck` must pass.
- **Rules are the checker's rules.** A state is `[w0, w1, w2, pocket]`. Tapping (row, col) puts the pocket letter at col of that row. The displaced letter becomes the pocket. The move is legal only if the word changes and the new word is in the pack dictionary. A row fits when its word is in the theme's `accepted` set. Win when all three fit, in any order, with any pocket and no distinct-word rule. Par = BFS minimum to any accepted finish. Never use the stored solution as a move whitelist.
- **Day boundary is UTC.** Day 1 = `daily[0]` = the season start date (`PL_SEASON_START`, YYYY-MM-DD UTC). Compare dates as UTC day ordinals (`Math.floor(ms / 86_400_000)`). Do not reuse Handoff's `istDay`.
- **Spoilers:** before a finish, the client never receives par, the solution, `legalOpenings` or `optimalOpenings`, and it never receives a future daily. Theme answers reach the client only as salted hashes: `fitHash(salt, word)` from the engine. During duel bidding, payloads carry only the board, theme name and clue.
- **Guests:** no account is needed. A signed-in site user's display name is the default duel name, but nothing requires sign-in.
- **Feel: this is the fourth game, so match the site's pace.** Glint is a fast reaction game, so every tap answers within one frame:
  - **Swap:** the tapped tile flips to the new letter (~180 ms) while the old letter arcs into the pocket.
  - **Row fits:** a check pops in, with a short chime and haptic.
  - **Invalid tap:** the tile shakes, with a low buzz and the reason line.
  - **Win:** the rows cascade-bounce and the player's pocket letters burst out.
  - **Duels:** a flip-card bid reveal, a "3-2-1 Prove it" overlay, a ring timer that turns warm red under 10 s with ticks for the last 5 s, and the bid limit shown as pips that empty with each swap.
  - Reuse `web/src/sound.ts` (`sfx`, `isMuted`/`setMuted`) for sound and haptics, and add new cues there only if needed.
  - Everything respects `prefers-reduced-motion`: no transforms then, just instant state changes.
- **Look:** a quiet paper background, dark ink and one warm accent (`--pl-accent: #e2572b`). Fit uses a check mark and text as well as colour. Tiles are real `<button>`s, at least 44 px square on a 320 px viewport. The pocket tile is oversized and visibly different (stitched dashed border, "pocket" label). Use the site fonts already installed: Unbounded for tile letters, Figtree for text. No external artwork.
- **Don't touch** `site/src/case/*` or other games' behaviour, apart from the wiring lines Task 3 adds.
- **No deploy, push or VPS action.**

## File map

| File | Owner task | Responsibility |
|---|---|---|
| `shared/pocket.ts` | 1 | pure engine: types, step, fits/won, BFS shortest, openingCounts, validatePack, UTC day maths, fitHash, announce text, share text |
| `shared/pocket.test.ts` | 1 | engine tests, including the whole pack read at runtime |
| `server/pocket-content.ts` | 2 | load and validate every pack version from `server/pocket-data/`, build projections |
| `server/pocket.ts` | 2 | `/pocket/api` REST routes (registerPocket) |
| `shared/pocket-api.ts` | 2 | REST payload types shared with the client |
| `server/pocket.test.ts` | 2 | API tests with a fake clock |
| `site/pocket/index.html`, `site/src/pocket/*` | 3, 4, 6 | client |
| `server/pocket-duel.ts`, `shared/pocket-duel.ts`, `server/pocket-duel.test.ts` | 5 | duel server, protocol types, tests over real WebSockets |
| `e2e/pocket.spec.ts`, `playwright.config.ts` | 7 | Playwright |

---

## Task 1: Pure engine

Create `shared/pocket.ts` (no Node or DOM imports, so it runs in the server, the browser and a Web Worker) and `shared/pocket.test.ts` (`node:test`, picked up by `npm test`).

Exports, with these exact names:

```ts
export type State = readonly [string, string, string, string]; // three words + pocket letter
export interface Move { row: number; col: number; from: string; to: string; in: string; out: string }
export interface Tap { row: number; col: number }
export interface Theme { id: string; name: string; clue: string; accepted: string[] }
export type Difficulty = 'easy' | 'medium' | 'hard';
export interface Puzzle { id: string; theme: string; words: string[]; pocket: string; par: number; solution: Move[]; difficulty?: Difficulty; legalOpenings?: number; optimalOpenings?: number }
export interface Pack { version: number; dictionary: string[]; themes: Theme[]; examples: Puzzle[]; daily: Puzzle[]; duels: Puzzle[] }
export type Lexicon = ReadonlySet<string>;
export type IsFit = (word: string) => boolean;

normalizePack(raw: unknown): Pack            // uppercase words/letters/moves, throw on wrong shape
startOf(p: Pick<Puzzle,'words'|'pocket'>): State
step(s: State, row: number, col: number, lex: Lexicon):
  | { ok: true; state: State; move: Move }
  | { ok: false; reason: 'outside' | 'unchanged' | 'not-a-word'; candidate?: string }  // candidate = the word the tap would have made
fits(s: State, isFit: IsFit): [boolean, boolean, boolean]
won(s: State, isFit: IsFit): boolean
neighbors(s: State, lex: Lexicon): Generator<{ tap: Tap; state: State; move: Move }>
shortest(s: State, isFit: IsFit, lex: Lexicon): Tap[] | null   // BFS, [] if already won; same neighbour order as the checker (row 0..2, col 0..3)
openingCounts(start: State, accepted: string[], lex: Lexicon, par: number): { legal: number; optimal: number }  // port of the checker's bounded flat-board search
difficultyOf(par: number): Difficulty      // 3–4 easy, 5–6 medium, 7–9 hard, otherwise throw
validatePack(pack: Pack): string[]         // every check validate() in the checker makes, as problem strings; [] = clean
replay(start: State, taps: Tap[], lex: Lexicon): { state: State; moves: Move[] } | null  // null if any tap is illegal
sameLetters(a: State, b: State): boolean   // multiset equality over all 13 letters
dayOrdinal(isoDate: string): number        // UTC 'YYYY-MM-DD' → days since epoch; throw on invalid
isoOfOrdinal(n: number): string
utcToday(nowMs: number): string
seasonDay(seasonStart: string, nowMs: number): number   // 1-based; ≤0 before launch
fitHash(salt: string, word: string): string             // 16 lowercase hex chars: two independent 32-bit FNV-1a variants over `${salt}\u0000${word}`
announce(before: State, move: Move): string             // "LOAN became LOAF. F went in. N is in your pocket."
rejectText(r: { reason: string; candidate?: string }): string  // "LOAC isn't in the play dictionary" / "That wouldn't change the word"
shareText(o: { id: string; swaps: number; par: number; assisted: boolean; url?: string }): string  // spoiler-free, e.g. "Pocket Letter PL-012\nSolved in 5 · Best possible 4\n🟧🟧🟧🟧🟧\nnitinsugu.io/pocket"; add "· with help" when assisted. No words or letters.
```

Tests (TDD; write them first):
- The examples, from the spec's reference table: the bakery steps FAKE→CAKE (pocket F), LOAN→LOAF (N), BUGS→BUNS (G), then won. The animals board: HEAL→SEAL, CARE→HARE, FALL→CALL, then tapping col 3 of CALL gives CALF, while col 2 gives CAFL, which is rejected with candidate `CAFL`. Par 3 and par 4 via `shortest`.
- Rejected taps return `ok:false` and leave the input unchanged; a no-op (same letter) returns `unchanged`; letter conservation and reversibility (stepping the same tile again restores the previous state) hold on every solution step; a themed word leaving its theme clears that row's fit; a fixture board with repeated letters, built from dictionary words in the examples (e.g. CALL with pocket L).
- **Whole pack, read at runtime** from `server/pocket-data/pocket_letter_puzzles.json` (skip the test with a message if the file is absent):
  - `validatePack` returns `[]`;
  - for all 614 boards, `shortest().length === par`, and every solution replays to a win;
  - for all 600 dailies, `openingCounts` equals the stored `legalOpenings`/`optimalOpenings`;
  - the quotas are 250/250/100, with par counts `{3:145,4:105}` easy, `{5:135,6:115}` medium, `{7:40,8:35,9:25}` hard.
  - Mutating a copy (wrong par, a broken trace) makes `validatePack` report a problem.
- **Alternate finish (PL-038), without committing its words.** Load PL-038 from the pack and get the stored route's final state. Then search for a different won state reachable in exactly `par` moves: BFS layers up to depth `par`, collecting the won states. Assert there is at least one won state whose word multiset differs from the stored finish, that `replay` of a path to it has length `par`, and that `won` is true. This proves the engine accepts finishes other than the stored one.
- UTC: `seasonDay('2027-01-01', Date.UTC(2027,0,1,0,0))===1`, 23:59:59.999 is still day 1, the next ms is day 2, and the day before the start is 0. `fitHash` is deterministic and 16 hex chars, and differs for a different salt.

Performance: the whole-pack test must finish in under 30 s. Port `opening_counts` faithfully: its memoised `reachable(board, remaining)` with the row-distance lower bound, and caches cleared per board.

Commit: `Pocket Letter: pure rules engine with pack-wide par checks`.

## Task 2: Content loading and the daily REST API

Add `server/pocket-data/` to `.gitignore` under a comment `# Pocket Letter puzzle pack (solutions; never commit)`.

`server/pocket-content.ts`:
- `loadPacks(dir = resolve(import.meta.dirname, 'pocket-data')): PackStore`. Read every `*.json` in the folder whose top level has `version`, `dictionary` and `daily`, then `normalizePack` and `validatePack` each one. A pack with problems is logged and skipped. Key packs by `version`. The highest version is `current`; older versions stay available to finish pinned games. Return an empty store if the folder is missing (the server still boots; routes answer 503 `{error:'no-content'}`).
- `PackStore`: `current`, `get(version)`, `theme(pack,id)`, `lexicon(pack)` (cached Set), `find(pack, id)` (examples ∪ daily ∪ duels).
- Projections (types in `shared/pocket-api.ts`):
  - `BoardView = { id, version, kind:'example'|'daily'|'duel', theme:{id,name,clue}, words, pocket, difficulty?, day?, date?, fit:{ salt, hashes } }`, with `salt = ${version}:${id}`. `hashes` are the sorted `fitHash`es of the theme's accepted words. No par, solution or opening counts.
  - At load, check that no non-accepted dictionary word collides with an accepted hash for that salt; log and fail the board if one does.
  - `ExampleView = BoardView & { par, solution }` for the two examples only.
  - `Reveal = { id, version, par, solution, legalOpenings?, optimalOpenings?, accepted: string[], yourSwaps, best: boolean }`.

`server/pocket.ts`, `registerPocket(app, db, opts: PocketOptions = {})` with `PocketOptions = { now?: () => number; seasonStart?: string | null; packs?: PackStore }`. Routes under `/pocket/api`, all `config: { open: true }` (no sign-in; see `server/index.ts`'s `open` flag):
- `GET /pocket/api/season` → `{ version, start, today, day, total: 600, status: 'before'|'live'|'complete' }`. `start` = `opts.seasonStart ?? process.env.PL_SEASON_START`; otherwise the first boot stores today's UTC date in a `pl_meta(key TEXT PRIMARY KEY, value TEXT)` table, which the module creates itself with `CREATE TABLE IF NOT EXISTS` (don't edit `db.ts` migrations).
- `GET /pocket/api/dictionary?v=N` → `{ version, words }` with `Cache-Control: public, max-age=86400`.
- `GET /pocket/api/examples/:id` → `ExampleView` (`tutorial`, `animals-demo`).
- `GET /pocket/api/daily` → today's `BoardView`, or `{ status:'before', start }` / `{ status:'complete' }`.
- `GET /pocket/api/daily/:date` → `BoardView` for a released date (`start ≤ date ≤ today`, within 600 days); otherwise 404 (never reveal future boards, even with a valid date). Optional `?v=` serves an older pack version for pinned games.
- `GET /pocket/api/archive?difficulty=easy|medium|hard` → released dailies, newest first: `[{ id, day, date, difficulty, theme: name }]`.
- `POST /pocket/api/reveal` body `{ id, version, taps: Tap[] }` → replays the taps from the board's start with the engine. Return `Reveal` only if the final state wins and the board is released (an example, or a daily dated ≤ today; never a duel or future board); otherwise 403 `{error:'not-solved'}`. `best` = `taps.length === par`. Limit `taps` to ≤ 500.
- Register in `server/index.ts` next to `registerHandoff` and add `pocket?: PocketOptions` to `ServerOptions`. Serve `site/pocket/index.html` for `/pocket/*` exactly as `/handoff/*` is served (no-cache shell, `/pocket` → `/pocket/` redirect).

Tests (`server/pocket.test.ts`; follow `server/handoff.test.ts` for building the server in tests, and read the pack at runtime):
- season before, live and complete via the fake clock;
- the UTC rollover at 23:59:59.999 → 00:00;
- the future-date 404;
- archive filtering and the absence of future entries;
- `BoardView` has no `par`/`solution`/`Openings` keys, checked with a deep key scan;
- the fit hashes match the accepted words;
- reveal rejects an unsolved replay and a future board, and accepts any won route (use the engine's BFS to build a route that differs from the stored solution where possible);
- the missing-pack 503.

Commit: `Pocket Letter: content store and daily API`.

## Task 3: Client shell, board, tutorial, examples and Help

Wiring:
- `site/pocket/index.html`, modelled on `site/handoff/index.html`: `body class="pocket"`, theme-color paper, title "Pocket Letter", favicon `/pocket-favicon.svg`, which you create as a tiny SVG of a pocket tile.
- The `pocket` input and `'/pocket/api'` proxy in `vite.site.config.ts`, plus a `/pocket/ws` proxy with `ws: true` for Task 6.
- In `site/public/sw.js`: add `'/pocket/'` to `SHELLS`, `pocket` to the API regex, and the `/pocket` shell mapping.
- A fourth hub tile in `site/src/hub/main.tsx`: `PocketArt` SVG using the public tutorial words only, with the copy "Three words. One letter in your pocket. Make all three fit the theme.", status "A new board every day · duel a friend", CTA "Play today’s board". Change the hub heading from "Three games" to "Four games".

App: `site/src/pocket/main.tsx` uses `wouter` `<Router base="/pocket">`, with routes `/` (Today), `/learn` (tutorial), `/example/animals`, `/archive`, `/play/:date`, `/help`, and `/duel` + `/duel/:code` (placeholders that Task 6 fills). Add `site/src/pocket/api.ts` (fetch helpers using the `shared/pocket-api.ts` types) and `site/src/pocket/pocket.css`.

`Board.tsx`, the reusable board, used by tutorial, daily and duel:
- **Props:** `{ state, fit: [b,b,b], onTap(row,col), disabled?, highlightRow?, coach?: {row,col} | null, lastMove?: Move | null, shake?: {row,col,n} | null, label? }`.
- **Layout:** three rows of four `<button>`s, at least 44×44 px at 320 px wide with gaps. The aria-label is e.g. "Row 2, letter 4, N. Swap with pocket C". A fit row shows ✓ plus the visually-hidden text "fits", and stays playable.
- **The pocket tile:** sits directly under the board, oversized (≥ 64 px), with a stitched dashed accent border and the label "pocket". It is not a button.
- **Keyboard:** arrow keys move focus across the 3×4 grid (roving tabindex), Enter or Space swaps, and focus is always visible.
- **Live region:** `aria-live="polite"` announces `announce()` text after each swap and `rejectText()` after a rejected tap.
- **Motion:** use the animations from Global Constraints (flip, arc into pocket, check pop, shake, win cascade), driven by `lastMove`/`shake` props with CSS keyframes, and all disabled under `prefers-reduced-motion`.
- **Atomic swaps:** a `usePocketGame` hook (`site/src/pocket/useGame.ts`) owns the state and applies taps synchronously through a ref, so two taps within one frame are processed one after the other and never interleave. It exposes `{ state, moves, fit, won, tap(row,col) → result, undo(), reset() }`. Fit comes from the hashes: `isFit = w => hashes.has(fitHash(salt, w))`.

Tutorial (`/learn`, also the first-launch screen: no `pocket.tutorialSeen` in localStorage sends `/` to `/learn`):
- Show "At the bakery", the three words and the pocket C.
- Step 1 coach mark on F of FAKE: "Tap the F in FAKE to trade it for C." Only that tile is enabled.
- After the tap, C lands, F travels to the pocket, and the prompt reads "Where could that F go?". All tiles are enabled, and a wrong legal or illegal tap shows the normal feedback.
- When the player makes LOAF, step 3 has no instruction text, only a subtle "One more row" line.
- On the win, celebrate, then show one primary button "Play today's puzzle" and a secondary "Try the animals example".
- "Skip tutorial" is always visible and sets `tutorialSeen`. Help has "Replay tutorial".

`/example/animals`: the animals board with no coaching. A small footer note appears after the first move: "Count positions from the left — CALL → CALF needs the last L." The win screen shows par 4.

Help (`/help`): the rules, the bounded play dictionary ("words come from a fixed list of about 2,000 common four-letter words; if a real word is missing, report it from the result screen"), check marks, the hint and undo cost (assisted), duels in brief, the mute toggle and "Replay tutorial".

Today (`/`) in this task: a simple placeholder card that links to `/learn` and the archive. Task 4 builds the daily flow.

Build check: `npm run build` succeeds; manual smoke via `npm run build && npm start`, then fetch `/pocket/` and `/pocket/learn` (200 HTML).

Commit: `Pocket Letter: board, tutorial, example and help`.

## Task 4: Daily, archive, persistence, hint and result

All solo, client-side, under `site/src/pocket/`.

**Today (`/`):**
- `GET /season` decides what shows.
  - **before:** "Pocket Letter opens on <date>" with practice links (tutorial, animals).
  - **complete:** "Season complete" with the archive.
  - **live:** the daily board, with a header showing the theme name, the clue, a difficulty chip (Easy / Medium / Hard), day N, a move count, Hint and Undo buttons and a "…" menu (Restart, Help).
- Fetch and cache the dictionary by version.

**Saves:**
- localStorage key `pocket.save.v2.<id>`, value `{ schema: 2, version, id, date, taps: Tap[], assisted: boolean, practice: boolean, finishedAt?: number }`.
- Save after every legal move.
- On load, replay `taps` against the board for that save's `version` (fetch `/daily/:date?v=` if the version differs from the current pack). If the replay fails, or the board's start differs, discard the save quietly and show "Couldn't restore your last game — starting fresh".
- **v1 saves:** also read the legacy key `pocket-letter:<id>` (`{ moves: [{row,col}] }`) and migrate it to v2 when it replays. Test this with a synthesised save.
- An attempt stays bound to its date, so a game started before midnight UTC finishes as that day's attempt.

**Undo:** restores the previous state and pocket and marks the attempt `assisted`.

**Restart:** after at least one legal move, the new attempt is `practice: true`.

**Hint:** one per attempt, confirmed first ("Mark a row that helps? This marks the result as assisted.").
- A Web Worker (`site/src/pocket/hint.worker.ts`, a Vite `new Worker(new URL(...), { type: 'module' })`) runs `shortest(current, isFit, lex)` from the CURRENT state and returns the first move's row.
- That row gets a pulsing outline until the next move.
- If the board is already won or has no route, show "No hint needed".

**Stats:** localStorage `pocket.stats.v1` holds `{ completed: { [date]: { firstFinishAt, swaps, assisted } }, bestUnassisted: { [id]: number }, streak: { current, best, lastDate } }`.
- Record a completion once per date, for the first non-practice finish only.
- Replays and practice never count.
- The streak counts consecutive UTC dates with a completion.
- Before the first daily finish, show no streak or notification prompts.

**Result** (after the win animation, ~900 ms):
- Fetch `/reveal` with the taps and show "Solved in N · Best possible P".
- If assisted, add "Used help"; if `best`, add "Perfect".
- An optional "Replay my pockets" button animates the sequence of pocket letters (reduced motion: a static list).
- Show the other accepted answers for the theme.
- Share button: `navigator.share` → `navigator.clipboard.writeText` → a selectable textarea fallback, using `shareText`.
- "Report a word": a small form with word + note that copies `Pocket Letter report · <id> · theme <name> · word <WORD> · <note>` to the clipboard, with a "Copied" toast.
- "Play again" (replay from the original board, `practice: true`, does not recount the completion) and "Archive".
- If the reveal fails while offline, show "Solved in N" and "par shows when you're online".

**Archive (`/archive`):** a list of released boards with difficulty filter chips (All / Easy / Medium / Hard), each marked done (✓) or in progress. `/play/:date` plays an archive board with the same flow. Archive finishes don't touch the streak, but do record `bestUnassisted`.

Tests: put pure logic (save replay and validation, the stats/streak reducer, v1 migration) in `site/src/pocket/save.ts` + `stats.ts` with `shared`-style tests at `site/src/pocket/save.test.ts`. Extend the `npm test` script glob to include `'site/src/pocket/*.test.ts'`.

Commit: `Pocket Letter: daily play, saves, hints, results and archive`.

## Task 5: Duel server (Bid & Prove)

`shared/pocket-duel.ts` (protocol types) and `server/pocket-duel.ts` with `registerPocketDuel(app, db, packs, opts: { now?: () => number; bidMs?: number; proveMs?: number; breakMs?: number; setTimer?: ... })`. Read `server/rooms.ts` and how `server/index.ts` mounts the Glint WebSocket first, and follow that pattern. Mount the WebSocket at `/pocket/ws` and the REST routes under `/pocket/api/duel`.

**REST:**
- `POST /pocket/api/duel` `{ name }` → `{ code, seatToken }` creates a room. The code is 5 characters from `CODE_ALPHABET` (as in handoff.ts).
- `POST /pocket/api/duel/:code/join` `{ name, seatToken? }` → `{ seatToken, seat }`. It returns the same seat for a known token, the free seat otherwise, and 409 `{error:'full'}` / 404 / 410 `{error:'expired'}`.
- Names: trimmed to 1–16 chars, letters, digits, space, `.`, `_`, `-`.

**Socket:**
- The client connects to `/pocket/ws?code=&token=`.
- If a second socket presents the same token, the newer one wins and the older gets `{t:'taken'}` and is closed.
- On every connect, the server sends `{t:'view', view}`.

**Room state machine** (server-authoritative; all times are absolute ms deadlines from `now()`):
- `lobby` → once both seats have joined, round 0 `bidding` begins.
- **bidding** (`bidMs` default 45 000): `{t:'bid', roundId, actionId, bid}` with an integer 1–12. A bid is final once acknowledged (`{t:'ack', actionId}`). The view shows `opponentBid: 'hidden'|'submitted'`, never the value, until both bids are in or the deadline passes. On the deadline, the sole bidder scores 1; if neither bid, both score 0. Either way the round goes to `roundEnd`.
- **proving** (`proveMs` default 30 000; the deadline is set once and never reset):
  - **Unequal bids:** the lower bidder proves on the round board with `limit = bid`. The watcher's view includes each committed move as it lands.
  - **Equal bids:** each player gets an independent copy with `limit = bid`. The views hide the other player's board and moves until `roundEnd`, showing only `opponentDone: boolean`.
  - **Taps:** `{t:'tap', roundId, actionId, row, col}` goes through the engine `step`.
    - An invalid tap → `{t:'reject', actionId, reason, candidate}`, with no swap counted and the clock still running.
    - A legal tap is committed. A solve on the final allowed swap counts. Swaps reaching `limit` unsolved means exhausted.
  - `{t:'concede', roundId, actionId}`.
  - **Scoring, unequal bids:** a success scores 1 for the bidder; a timeout, exhausted swaps or a concession scores 1 for the opponent.
  - **Scoring, equal bids:** each successful player scores 1; neither scores if neither solves. The round ends when both are finished or at the deadline.
- `roundEnd` (`breakMs` default 5 000) shows both bids, routes and scores, then the next round's bidding starts. After round 3 the room is `finished`, with the totals and the winner or a draw.
- **Rematch:** `{t:'rematch', actionId}` creates a fresh room, moves the requester's seat there, and sets `rematch: code` in the old room's view, so the other player sees "<name> wants a rematch — Join".
- **Boards:** three distinct boards drawn without replacement from `pack.duels` (never daily or examples), using a seeded shuffle of the room code, stored in the room at creation.
- **Reliability:**
  - Each room is one row in `pl_rooms(code PRIMARY KEY, state TEXT JSON, version INTEGER, updated_at, expires_at)`, plus `pl_actions(code, seat, action_id, PRIMARY KEY(code, seat, action_id))`, both created by this module.
  - Every accepted action inserts its action id and writes the new state in one `BEGIN IMMEDIATE` transaction. A duplicate action id → `{t:'ack', actionId, duplicate:true}` with no change. A stale or unknown `roundId` or an out-of-turn action → `{t:'error', code:'stale'|'not-your-turn', actionId}`.
  - On boot, load the unexpired rooms and re-arm their deadline timers. A deadline that passed while the server was down resolves immediately.
  - Rooms expire 2 h after the last action (lobby and active) or 24 h after finishing. An expired room answers `{t:'expired'}`.
  - A reconnecting player gets their current permitted view, with `deadline` and `serverNow` so the client can compute the time remaining.
- **What views never contain:** par, solution, the other seat's token, the other player's bid value before reveal, the other copy's moves in equal-bid rounds before `roundEnd`, or any future round's board. The current round's board is sent only from `bidding` on.

**Tests** (`server/pocket-duel.test.ts`, over real WebSockets like `server/rooms.test.ts`, with a fake clock and short timers driven manually):
- unequal bids with a successful prove;
- a solve on the last allowed swap;
- exhausted swaps;
- a prove timeout;
- a concession;
- equal bids: both solve, one solves, neither solves, and the opponent's moves stay hidden until roundEnd;
- the bid-timeout variants;
- a duplicate actionId;
- a stale roundId;
- an out-of-turn tap from the watcher;
- a reconnect mid-prove that keeps the deadline;
- a second tab taking the seat;
- a server restart mid-round: build a new server on the same DB file, resolve an overdue deadline, and check the room continues;
- three rounds scoring exactly once, then finished;
- a rematch into a fresh room;
- the three boards being distinct and drawn from duels only;
- a deep scan of every view for forbidden keys.

Commit: `Pocket Letter: Bid & Prove duel server`.

## Task 6: Duel client

`site/src/pocket/Duel.tsx` (+ small components), at routes `/duel` and `/duel/:code`.
- **Lobby.**
  - Name field (prefilled from the site session name or `pocket.name`).
  - "Create a duel" shows the code, a copyable invite link `/pocket/duel/<code>` and "Waiting for a friend…".
  - "Join with code" uses a 5-character input.
  - Store `seatToken` per code in localStorage. Reconnect with exponential backoff and a visible "Reconnecting…" badge.
- **Bidding.**
  - The untouched board (Board disabled) with the theme and clue.
  - A big stepper 1–12, with a large "Lock bid" button that leads to a "Locked" state.
  - The opponent shows "thinking…" then "locked ✓".
  - The 45 s ring timer.
  - No hint, par, undo or validity preview.
- **Reveal.** Both bids flip over. Then a "3-2-1 Prove it!" overlay, or "Same bid — race on your own boards!".
- **Proving.**
  - **Prover:** the live Board, the ring timer (red under 10 s, ticks for the last 5 s), and the swap pips (`limit` pips that empty). Rejected taps shake and show the reason, and the clock keeps going. Plus a Concede button with confirm.
  - **Watcher:** the prover's board updating with each committed move, the same animations, and "They have N swaps left".
  - **Equal mode:** each player plays their own board, and the opponent shows only "still playing / finished".
- **Round end.** The bids, both routes (as word lists), the points awarded with a short reason ("Ana proved it in 4", "Out of time", "Conceded"), and the running score.
- **Finished.** "You win / You lose / Draw", the score, "Rematch" and "Home". A rematch invitation from the opponent shows a Join button.
- **Server time.** All countdowns use `deadline - (serverNow + (performance.now() - receivedAt))`.
- **Sounds:** `sfx` for lock, reveal, a tick for the last 5 s, a valid swap, a rejected swap, a round won and a round lost.

Build passes. Commit: `Pocket Letter: duel client`.

## Task 7: Playwright, docs and handoff

- Add the devDependency `@playwright/test@1.58` (browsers chromium-1208 and webkit-2248 are already cached in `~/Library/Caches/ms-playwright`; don't download browsers). Add `playwright.config.ts` with a `webServer` that runs `npm run build && PORT=8799 DB_FILE=<tmp> PL_SEASON_START=<today UTC> npm start` and projects chromium plus webkit at 390×844. Add an `e2e` script. Keep e2e out of `npm test`.
- To test UTC rollover without waiting, the server reads `PL_FAKE_NOW` (ms) only when `NODE_ENV !== 'production'`. Wire this in `server/pocket.ts` / `pocket-duel.ts` options from `server/index.ts`. Client tests use `page.clock` for the client side.
- `e2e/pocket.spec.ts` covers:
  - the bakery tutorial end to end;
  - the four-swap animals example, including the CAFL rejection;
  - a reload after move two of the daily, which restores the board;
  - UTC rollover (an attempt started before midnight stays bound to its date; the next day shows the new board);
  - a replay after a finish without a duplicate completion (stats show 1);
  - solo assistance (undo → "Used help" on the result);
  - keyboard-only play of the tutorial;
  - 320, 390 and 430 px portrait, where every tile is ≥ 44 px and the page doesn't scroll horizontally.
- Duel cases, each in two isolated browser contexts:
  - unequal bids;
  - equal bids with independent boards that hide each other;
  - a last-swap solve;
  - a timeout (start the server with `PL_DUEL_PROVE_MS=4000`, `PL_DUEL_BID_MS=6000`, `PL_DUEL_BREAK_MS=1500`, honoured only outside production);
  - a reconnect (reload mid-prove; the remaining time keeps falling);
  - a duplicate action (send the same actionId twice through `page.evaluate` on the socket hook; the state changes once);
  - all three rounds scoring exactly once.
- The tests get daily-board routes by calling the engine's `shortest` in the test process against the pack on disk. No answers in tracked files.
- README: add a "Pocket Letter (`/pocket/`)" section covering:
  - the rules in brief;
  - where the pack goes (`server/pocket-data/`, gitignored);
  - `PL_SEASON_START`;
  - one-command setup (`npm install && npm run build && npm start`);
  - `npm test`, `npm run e2e`, and running the reference checker (`python3 server/pocket-data/pocket_letter_check.py`);
  - the content-versioning procedure: a new file with `version: 3` alongside the old one, so older versions keep serving pinned games;
  - how to extend a season: append a verified batch and run the checker plus `npm test`;
  - the known limitation that the accepted sets reach the client hashed, which a determined player can brute-force against the public dictionary.
- Add `.env.example` with `PL_SEASON_START=`, alongside any existing variables.
- Add `server/pocket-data/` to `.dockerignore`? **No.** It must ship in the image, like `handoff-data`. Leave `.dockerignore` alone.

Commit: `Pocket Letter: Playwright coverage and docs`.
