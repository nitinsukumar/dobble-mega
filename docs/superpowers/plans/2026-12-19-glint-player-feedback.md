# Glint Player Feedback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Glint play full screen with big cards and spread-out, dark-outlined Indian symbols, and make a wrong tap cost one second.

**Architecture:**
- **Symbols.** The 133-symbol list and each glyph's measured content radius are generated data in `shared/symbols.ts`. The radii are measured once with Playwright and committed, so builds and Docker never need a browser.
- **Layout.** `shared/layout.ts` swaps rejection sampling for a ring-and-relax layout driven by those radii.
- **Rendering.** `Card.tsx` draws each glyph over an outline underlay.
- **Rules.** The penalty rules live in the pure engines (`shared/game.ts`, `hattrick.ts`, `oddone.ts`, `shrink.ts`).
- **Screens.** The screens get one top bar and cards sized from their container.

**Tech Stack:** Node 22 type-stripping TypeScript, React 19, Vite, Fastify, node:sqlite, node:test, Playwright 1.58.

**Spec:** `docs/superpowers/specs/2026-12-19-glint-player-feedback-design.md`. Read it before any task; it holds the full symbol list, the reasons and the calls made.

## Global Constraints

**Environment**
- Node 22 is required. Run `source ~/.nvm/nvm.sh && nvm use` first in every shell; the default node is 19.
- Always run the server and tests with `env -u LOG_LEVEL`, because an ambient LOG_LEVEL breaks pino.
- TypeScript must be erasable syntax only (no enums, no namespaces, no parameter properties). Imports use `.ts` extensions.

**Checks and git**
- Unit tests: `npm test`. Typecheck: `npm run typecheck`. Browser tests: `npm run e2e`, which builds first.
- The repo is public: commit no secrets, IPs or pack answers.
- Don't push and don't deploy. The controller does that after the final review.

**Symbols and layout**
- Symbol art: Fluent Emoji Flat from `@iconify-json/fluent-emoji-flat`, MIT. The list is exactly the 133 names, in the order given in spec section 1.
- Symbol order: Easy uses the first 31, Classic the first 57, Mega the first 91, Insane all 133.
- Layout must be deterministic for `(symbols, seed, chaos)` and must never throw.
- Turning stays a uniform 0–360°.

**Look**
- Outline colour `#1b1f3b`. Outline width about 1.5 units of the 200-unit card on a mid-size glyph, never under 0.8 units.
- Shadow `#141a55` at about 30% opacity, about 1.8 units down, blur about 1.6.
- No white sticker border.

**Penalty**
- `WRONG_PENALTY_MS = 1000`: every wrong-tap lock becomes 1,000 ms.
- Clocks lose 1,000 ms only in single-human timed games: solo Sprint, the Daily, Hat-trick, Odd one out, and Shrink's per-card timer.
- Multiplayer Sprint's shared clock is never touched.
- A clock never goes below now.

**Data**
- Leaderboards, bests, ratings and past Dailies are kept. No reset.
- `SYMBOL_SET = 2` for the new set. Old `rounds` rows are set 1.

## Review Focus

1. **Mono (greyscale) modifier:** with the outline, symbols show one clean dark outline, not a doubled or blurred one. Owned by Task 3.
2. **Flash modifier:** the centre card is face down and the slot labels are gone, but the player must still be told to find its match. Owned by Task 6.
3. **Small and odd screens:** 320×568 portrait, 844×390 landscape phone, and an 8-player room with compact chips. The top bar doesn't wrap into two lines and the cards still don't overlap each other or the bar. Owned by Task 6, with an e2e check in Task 8.
4. **Wrong tap with under a second left** in Hat-trick or Odd one out: the clock drops to now, the game ends on the next tick, and the result is saved once. Owned by Task 5.
5. **Reload or rejoin mid-game in a room:** full screen is gone after a reload, so the top bar offers a full-screen button whenever the browser supports it and the page isn't full screen. Owned by Task 8.

---

### Task 1: New symbol set with measured outlines

**Files:**
- Modify: `scripts/symbols.list.mjs` (the new 133 entries from spec section 1, as `[iconifyName, label]`)
- Create: `scripts/measure-symbols.mjs` (Playwright; writes `scripts/symbol-radii.json`)
- Create: `scripts/symbol-radii.json` (generated, committed)
- Modify: `scripts/build-symbols.mjs` (reads the radii and emits them)
- Regenerate: `shared/symbols.ts`, `web/src/generated/symbols.svg`
- Modify: `package.json` (add `"symbols:measure": "node scripts/measure-symbols.mjs"`)
- Test: `shared/symbols.test.ts`

**Interfaces:**
- Produces, from `shared/symbols.ts`:
  - `SYMBOL_LABELS: readonly string[]` (133 entries)
  - `SYMBOL_RADII: readonly number[]` (133 entries): the farthest painted pixel from the glyph box centre, as a fraction of half the box side, with alpha above 60/255 counting as painted.
  - `SYMBOL_SET = 2`

- [ ] **Step 1: Write the failing test** `shared/symbols.test.ts`
  - `SYMBOL_LABELS.length === 133`, and the labels are unique.
  - `SYMBOL_RADII.length === 133`, and every value is in `[0.6, 1.5]`.
  - `SYMBOL_SET === 2`.
  - The first three labels are `Auto rickshaw`, `Chai` and `Cricket bat`. The last is `Tent`.
- [ ] **Step 2: Run** `env -u LOG_LEVEL node --test shared/symbols.test.ts`. Expected: FAIL, with no `SYMBOL_RADII` export.
- [ ] **Step 3: Replace the list** in `scripts/symbols.list.mjs` with spec section 1's list. Use the iconify name, and the bracketed label where one is given; otherwise use the capitalised name with dashes turned into spaces. Update the header comment: Indian everyday set, familiar first.
- [ ] **Step 4: Write `scripts/measure-symbols.mjs`.**
  - It builds a standalone SVG per glyph from the iconify set, the same body rewriting as `build-symbols.mjs`, and renders it at 128×128 in headless Chromium.
  - It reads the alpha channel and writes `{ "<iconifyName>": radius }`, rounded to 3 decimals, to `scripts/symbol-radii.json`.
  - Run it with `npm run symbols:measure`.
- [ ] **Step 5: Extend `scripts/build-symbols.mjs`.**
  - It reads `scripts/symbol-radii.json` and throws if any listed name is missing a radius.
  - It emits `SYMBOL_RADII` and `export const SYMBOL_SET = 2;` into `shared/symbols.ts`.
  - It also throws on duplicate names.
- [ ] **Step 6: Run** `npm run symbols:measure && npm run symbols`, then the test from Step 2. Expected: PASS.
- [ ] **Step 7: Run** `npm test` and `npm run typecheck`. Expected: all pass.
  - Tests that hard-code old labels may fail, for example coach tests naming "Apple". Update them to labels in the new set; don't change what they assert.
- [ ] **Step 8: Commit.** `git add scripts shared/symbols.ts shared/symbols.test.ts web/src/generated/symbols.svg package.json` and commit with `Glint: Indian symbol set with measured glyph outlines`.

### Task 2: Spread-out layout

**Files:**
- Modify: `shared/layout.ts`
- Test: `shared/layout.test.ts` (create)

**Interfaces:**
- Consumes: `SYMBOL_RADII` from Task 1.
- Produces:
  - `layoutCard(symbols: readonly number[], seed: number, chaos: Chaos): Placed[]`, with the same signature as today.
  - `Placed` gains `half: number`, the glyph box half-side in unit-card space.
  - `Placed.r` stays the collision radius, equal to the content radius, so `coach.roundFeatures` keeps working unchanged.
  - `CHAOS` and `cardSeed` are unchanged.

- [ ] **Step 1: Write the failing tests** in `shared/layout.test.ts`. For every deck in `DECK_IDS`, every card, and seeds `[1, 2, 99]`:
  - `deterministic`: two calls are deep-equal.
  - `noTouching`: for every pair, `hypot(dx, dy) ≥ a.r + b.r + 0.05`. This is GAP 0.06 with the 0.92 tolerance, rounded down.
  - `insideCard`: `hypot(x, y) + r ≤ 1 − 0.04`.
  - `consistent`: `r ≈ half × SYMBOL_RADII[symbol]` (±1e-9). Every symbol on the card appears exactly once.
  - `fast`: all 133 Insane cards at seed 1 take under 300 ms. Keep the bound loose for CI noise; the spec's target is about 150 ms.
- [ ] **Step 2: Run** `env -u LOG_LEVEL node --test shared/layout.test.ts`. Expected: FAIL on `noTouching` and `half`.
- [ ] **Step 3: Implement the ring-and-relax layout** in `layoutCard`. Follow spec section 3 exactly:
  - Rings: `{6:[1,5], 8:[1,7], 10:[3,7], 12:[3,9]}`. Inner radius 0.27, or the centre when the ring holds one symbol; outer radius 0.64. Random start angles; jitter ±0.03.
  - Size weight `w = 1 − chaos × 0.32 × rand`; collision radius `R = w × k × SYMBOL_RADII[s]`.
  - Binary search for `k`: 14 steps over `[0.05, 0.6]`.
  - Relaxation: up to 90 passes, GAP 0.06, EDGE 0.05; final check at 0.92 × GAP.
  - `half = R / SYMBOL_RADII[s]`. Rotation `round(rand × 360)`.
  - Fallback: the smallest feasible `k`, then the old algorithm. Keep the old one as a private function.
  - Use the existing `rng` and `shuffle`, all from the one seeded stream, so results are reproducible.
- [ ] **Step 4: Run** the layout tests, then `npm test`. Expected: PASS.
  - `coach.test.ts` may assert specific `sizeRel` or `edge` numbers from the old layout. Update the expected values only if they're computed from layout output; keep the test's intent.
- [ ] **Step 5: Commit** with `Glint: spread-out card layout from real glyph outlines`.

### Task 3: Outlined symbols on every card

**Files:**
- Modify: `web/src/components/Card.tsx`, `web/src/styles.css`, `web/src/main.tsx` (the `glint-mono` filter)
- Create: `scripts/symbol-sheet.mjs` (a dev-only Playwright screenshot of all 133 outlined symbols, for the visual check)

**Interfaces:**
- Consumes: `Placed.half` and `Placed.r` from Task 2.
- Produces: `Card` props are unchanged.

- [ ] **Step 1: Size glyphs with `half`.** In `Card.tsx`, the glyph side becomes `p.half × INNER × 2 × scale` instead of using `GLYPH`.
  - The halo radius is the content radius: `p.r × INNER × scale`, plus 3.
  - The tap circle stays `max(r, full × 0.5)`.
- [ ] **Step 2: Add the outline underlay.** Inside the rotate group, render the same `<use>` twice.
  - First: `className="sym-ol"` with `stroke="#1b1f3b"`, `strokeWidth={w}`, `strokeLinejoin="round"`, `paintOrder="stroke"`.
  - `w` is in the symbol's own 32-unit viewBox. Work it out in card units first: `wCard = max(0.8, 1.5 × side / 40)`, where `side` is the glyph box side in card units (40 is about a mid-size glyph). Then convert: `w = wCard × 32 / side`.
  - Then the normal `<use>` on top.
- [ ] **Step 3: Add the shadow** with one CSS rule: `.card .face { filter: drop-shadow(0 1.8px 1.6px rgba(20,26,85,.3)) }` on the face group, applied once per card, not per glyph.
  - Check Safari: CSS `filter` on SVG elements is ignored there; see the comment in `main.tsx`. If it doesn't render, use one SVG `<filter id="glint-shadow">` on the face group instead.
- [ ] **Step 4: Fix the mono interaction.** Remove the `feMorphology` and flood edge from `#glint-mono` in `main.tsx`, because the underlay now draws the outline. Keep the greyscale and tone steps.
- [ ] **Step 5: Run the visual check.**
  - Write `scripts/symbol-sheet.mjs`. It builds the site, opens `/glint/` with a Classic, a Mega and an Insane card rendered through the real `Card` (use the hero demo or a dev query flag), and screenshots it to `test-results/symbol-sheet-*.png`.
  - Inspect them. Every glyph should have a clean dark edge, with no stroke artefacts inside holes that read as noise. Where a glyph does show inside-hole artefacts, list it in the report; don't special-case it yet.
  - Also screenshot with the mono modifier on.
- [ ] **Step 6: Run** `npm test && npm run typecheck && npm run build`. Expected: all pass.
- [ ] **Step 7: Commit** with `Glint: dark outlined symbols with a soft card shadow`.

### Task 4: Symbol-set history for the coach

**Files:**
- Modify: `server/db.ts` (new migration step; `recordGame` writes `symset`; `coachRows` returns it)
- Modify: `shared/coach.ts` (`RoundRow` gains `symset: number`; gating)
- Test: `shared/coach.test.ts`, `server/rooms.test.ts` (or a new `server/db.test.ts`)

**Interfaces:**
- Consumes: `SYMBOL_SET` from Task 1.
- Produces: `RoundRow.symset: number`. `Db.coachRows()` rows carry it.

- [ ] **Step 1: Write the failing tests.**
  - **Coach.** Given rows that mix `symset: 1` and `symset: SYMBOL_SET`:
    - `weakest`, `strongest`, `confusions`, `focus` and the `size` and `position` buckets are computed only from current-set rows.
    - `pace`, `trend`, `rounds` and `speedRounds` count all rows.
    - An all-old-set history gives empty symbol lists and `n: 0` buckets, and doesn't throw.
  - **DB.**
    - Opening a database that is at the previous `user_version`, with one old `rounds` row, migrates it to `symset = 1`.
    - A game recorded after the change stores `symset = 2`.
    - `coachRows` returns `symset`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Append a migration step: `ALTER TABLE rounds ADD COLUMN symset INTEGER NOT NULL DEFAULT 1;`.
  - The `INSERT INTO rounds` writes `SYMBOL_SET`, and `coachRows` selects the column.
  - In `coach.ts`, filter `speed` into `current = speed.filter(r => r.symset === SYMBOL_SET)` for the per-symbol scores and the buckets, and `rows` into current rows for the confusions.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** with `Glint: keep coach advice on the current symbol set`.

### Task 5: Wrong tap costs one second (engines)

**Files:**
- Modify: `shared/game.ts`, `shared/hattrick.ts`, `shared/oddone.ts`, `shared/shrink.ts`
- Test: `shared/game.test.ts`, `shared/hattrick.test.ts`, `shared/oddone.test.ts`, `shared/shrink.test.ts`

**Interfaces:**
- Produces:
  - `export const WRONG_PENALTY_MS = 1000` in `shared/game.ts`.
  - `WRONG_LOCK_MS`, `HATTRICK_LOCK_MS`, `ODDONE_LOCK_MS` and `SHRINK_LOCK_MS` all equal `WRONG_PENALTY_MS`.
  - `ClaimResult` wrong variant: `{ kind: 'wrong'; lockMs: number; penaltyMs: number }`, where `penaltyMs` is the clock time actually removed (0 when none).
  - `ShrinkState.penaltyMs: number`, reset to 0 on each deal. The card times out at `dealtAt + SHRINK_CARD_MS − penaltyMs`.
  - Hat-trick and Odd one out keep their return values; the UI reads `endsAt`.

- [ ] **Step 1: Write the failing tests.**
  - **Solo Sprint.** One human player, mid-game, `endsAt = now + 30_000`. A wrong `claim` returns `penaltyMs: 1000` and `lockMs: 1000`, and `endsAt` becomes `now + 29_000`.
  - **Solo Sprint, under a second left.** `endsAt = now + 400`. A wrong claim sets `endsAt = now` and `penaltyMs: 400`, and the next `tick` ends the game.
  - **Multiplayer Sprint.** Two human players. A wrong claim leaves `endsAt` unchanged and returns `penaltyMs: 0`.
  - **Rush and Training.** A wrong claim gives `penaltyMs: 0` and a 1,000 ms lock.
  - **Hat-trick.** A wrong tap moves `endsAt` back by 1,000 and locks for 1,000. With 300 ms left, `endsAt = now`, and the next `tickHatTrick` ends the game.
  - **Odd one out.** The same two cases as Hat-trick.
  - **Shrink.**
    - A wrong tap still costs a life and locks for 1,000. The current card now times out 1,000 ms earlier.
    - `matchTimes` still records `now − dealtAt`.
    - `penaltyMs` is 0 after the next deal.
    - A penalty past the card's remaining time times the card out on the next tick.
  - **Every engine.** A wrong tap during the countdown or the clear pause is ignored, and no penalty is applied.
- [ ] **Step 2: Run** the four test files. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Solo is `state.players.filter(p => !p.bot).length === 1`. Check the bot flag's actual field name on the player.
  - The Daily runs as solo Sprint, so it's covered.
  - Clamp `endsAt` with `Math.max(now, endsAt − WRONG_PENALTY_MS)`.
  - Server rooms call the same `claim`, so nothing else is needed server-side. Check that the room view sends the updated `endsAt`, which it already includes.
- [ ] **Step 4: Run** `npm test`. Expected: PASS, including `server/rooms.test.ts`.
- [ ] **Step 5: Commit** with `Glint: a wrong tap costs one second`.

### Task 6: Full-screen play layout

**Files:**
- Modify: `web/src/components/GameTable.tsx`, `web/src/pages/HatTrick.tsx`, `web/src/pages/OddOne.tsx`, `web/src/pages/Shrink.tsx`, `web/src/components/SideGame.tsx` (if shared bar pieces live there), `web/src/styles.css`

**Interfaces:**
- Consumes: none new.
- Produces: the CSS classes `.game-top` (the only bar), `.card.mine` (gold ring), `.mine-tag`, and `.table` as a size container. Task 7 and Task 8 add into `.game-top`.

- [ ] **Step 1: Make `.game-top` the only bar.**
  - Order: exit, player chips, round or clock, the Freeze button with streak dots (moved up from `.game-bottom`), mute.
  - Delete `.game-bottom` from `GameTable` and the three side pages; move their contents into the bar.
  - The bar's height is 52 px. Chips scroll sideways, as today, so the bar never wraps.
- [ ] **Step 2: Remove the slot labels.**
  - Delete the `.slot-label` elements.
  - Your own card gets `className` `mine`: `box-shadow: 0 0 0 5px var(--glint)` plus the existing shadow.
  - On the first deal of a game only, show `<span class="mine-tag">YOUR CARD</span>` under it, fading out after 3 s.
  - Flash modifier: while the centre card is face down, draw the hint "Find its match on your card" as text inside the card back.
- [ ] **Step 3: Size cards from their container.**
  - `.table { container-type: size }`.
  - Two-card tables:
    - landscape (`@container (min-aspect-ratio: 1/1)`): card width is `min((100cqw − gap)/2, 100cqh) − 12px`;
    - portrait: stacked, `min(100cqw, (100cqh − gap)/2) − 12px`.
  - Remove the `520px`, `460px`, `70vh − 120px` and `40dvh` caps.
  - Hat-trick (3 cards) and Odd one out (4 cards) keep their grid shapes, with each card sized to fill the same way: `min(column width, row height) − 12px`.
- [ ] **Step 4: Keep the overlays.** The feed, countdown, results, link-line SVG and frozen overlay still sit above the table. The `.links` SVG measures card positions from the DOM; check it still lines up after the resize.
- [ ] **Step 5: Visual check.** Write a throwaway Playwright script; don't commit it. It needs a seeded host, as in Task 8's setup. Screenshot solo Sprint, Hat-trick, Odd one out and Shrink at:
  - 390×844 and 320×568 portrait;
  - 844×390 landscape;
  - 1366×768 laptop;
  - an 8-player compact bar, using a room with bots or a faked view.

  Check:
  - no overlap between the cards and the bar;
  - no clipped gold ring;
  - on a 1366×768 laptop the two cards are at least 600 px wide.
- [ ] **Step 6: Run** `npm test && npm run typecheck && npm run build`. Expected: all pass.
- [ ] **Step 7: Commit** with `Glint: full-screen table, one top bar, bigger cards`.

### Task 7: "−1s" feedback and rule copy

**Files:**
- Modify: `web/src/components/GameTable.tsx`, `web/src/pages/HatTrick.tsx`, `web/src/pages/OddOne.tsx`, `web/src/pages/Shrink.tsx`, `web/src/styles.css`, `web/src/pages/Home.tsx` (rules copy), `README.md`

**Interfaces:**
- Consumes: `WRONG_PENALTY_MS` and the `penaltyMs` on the wrong claim result (Task 5). The `.game-top` clock (Task 6).

- [ ] **Step 1: Add the "−1s" pop.**
  - On every wrong tap in every mode, a red `−1s` appears at the tapped symbol and floats up and fades over 700 ms.
  - Use the `--flare` colour and `aria-hidden`; the existing wrong sound stays.
  - Under `prefers-reduced-motion`, it shows and fades without moving.
- [ ] **Step 2: Flash the clock.** In timed games where clock time was actually removed (`penaltyMs > 0`, or `endsAt` moved), the clock gets a `.hit` class for 600 ms, flashing red.
  - In multiplayer, a wrong tap arrives as a server event. Use the event's lock to trigger the pop. The clock doesn't flash there, because nothing was removed.
- [ ] **Step 3: Copy.**
  - Home's rules text gains: "Wrong tap? You lose a second."
  - README's Glint section notes the Indian symbol set, the outlined look, the spread layout and the penalty. Remove or replace the line about symbol order leaning on recognisable shapes.
- [ ] **Step 4: Run** `npm run typecheck && npm run build`. Expected: pass.
- [ ] **Step 5: Commit** with `Glint: show the one-second penalty`.

### Task 8: Real full screen, iPhone tip, and browser tests

**Files:**
- Create: `web/src/fullscreen.ts`
- Modify: `web/src/pages/Solo.tsx`, `web/src/pages/Room.tsx`, `web/src/components/GameTable.tsx`, `web/src/pages/HatTrick.tsx`, `web/src/pages/OddOne.tsx`, `web/src/pages/Shrink.tsx`, `web/src/styles.css`
- Modify: `playwright.config.ts` (add `SEED_USER=Host SEED_RECOVERY_CODE=host-code-1234` to the `main` server's env)
- Create: `e2e/glint.spec.ts`

**Interfaces:**
- Produces, from `web/src/fullscreen.ts`:
  - `canFullscreen(): boolean`: `document.fullscreenEnabled` and `requestFullscreen` exists.
  - `isFullscreen(): boolean`.
  - `enterFullscreen(): void`: synchronous call; it catches the rejected promise and ignores it.
  - `exitFullscreen(): void`: only if active.
  - `useIsFullscreen(): boolean`: a hook that listens to `fullscreenchange`.
  - `showHomeScreenTip(): boolean`: iOS Safari, not standalone (`navigator.standalone` or `display-mode: standalone`), and the `glint.fsTip` flag not set.

- [ ] **Step 1: Write the failing e2e** `e2e/glint.spec.ts`.
  - Sign in by POSTing `/glint/api/session` with `{name:'Host', recoveryCode:'host-code-1234'}`. Put the result in localStorage under `glint.session`, and set `glint.solo` to Sprint on the Classic deck.
  - **Phone, 390×844.** Press Start. After the countdown:
    - two `.card` elements, each at least 85% of `min(viewport width, (table height)/2)` wide;
    - no `.slot-label`;
    - the `.card.mine` ring is present.
  - **Wrong tap, phone.** Tap a symbol on your card that is not on the centre card; compute it from `data-sym` on both cards. A `−1s` element appears, and the clock reading drops by at least 1 within 500 ms.
  - **Laptop, 1366×768.** Each card is at least 600 px wide.
  - **Full screen, Chromium only.** After Start, `document.fullscreenElement` is not null. Leaving the game leaves full screen.
- [ ] **Step 2: Run** `npm run e2e -- e2e/glint.spec.ts`. Expected: FAIL on full screen. The layout checks should already pass after Task 6.
- [ ] **Step 3: Implement `fullscreen.ts`** and wire it in.
  - **Solo:** call `enterFullscreen()` as the first statement of `start()` in `Solo.tsx`, before any `await`, so the Daily's fetch doesn't lose the tap.
  - **Room:** the host's Start click calls it. Every player sees a "Full screen" button inside the countdown overlay of `GameTable`, when `canFullscreen() && !isFullscreen`.
  - **Top bar:** a full-screen icon button in `.game-top` whenever `canFullscreen() && !isFullscreen`. This covers reloads and rejoins.
  - **Leaving:** `GameTable` and the three side pages call `exitFullscreen()` on unmount.
- [ ] **Step 4: Add the iPhone tip** on the Solo setup screen and the Room lobby, when `showHomeScreenTip()` is true:
  - text: "Add Glint to your home screen for full-screen play: tap Share, then Add to Home Screen.";
  - a dismiss button that sets `glint.fsTip=1`.
- [ ] **Step 5: Run** `npm run e2e`. Expected: all pass, the new Glint tests and the existing 42, on Chromium and WebKit. On WebKit the full-screen assertion is skipped.
- [ ] **Step 6: Run** `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 7: Commit** with `Glint: real full screen on start, iPhone tip, browser tests`.
