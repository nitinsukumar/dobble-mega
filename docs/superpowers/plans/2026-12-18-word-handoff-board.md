# Word Handoff Board + Hidden Bank Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the whole chain as one board and hide the word bank until the player asks for it. Showing it costs +15 s in ranked dailies and duels.

**Architecture:**
- The server owns the `bank_shown` flag and the penalty, so ranked play stays authoritative.
- `RunView` stops sending the bank until it's shown.
- The client's `Play` component is rewritten as a single board. Results, duels and boards show the penalty.

**Tech Stack:** Node 22 TypeScript, Fastify, node:sqlite, React 19, Vite, node:test, Playwright (scratchpad).

**Spec:** `docs/superpowers/specs/2026-12-18-word-handoff-board-design.md`

## Global Constraints
- Penalty: `BANK_TENTHS = 150` (15 s). Applied once per run, only when `ranked || kind === 'duel'` at the moment the bank is shown.
- Copy for a typed word outside the bank: "That’s not one of this puzzle’s words." It doesn't count as an attempt.
- No puzzle answers in tracked files (the repo is public).
- Don't commit or deploy unless the user asks.

## Review Focus
1. **Two tabs, one shows the bank.** The other tab's next Check still works: `/bank` doesn't bump the revision. Test: the bank call followed by a Check with the old revision → 200.
2. **Showing the bank twice.** The penalty is applied once. Test: two `/bank` calls → `score.bank === 150` after finishing.
3. **Showing the bank in practice, then the run rolls over or is unranked.** No penalty. Test: practice `/bank` → finished `score.bank === 0`.
4. **Refresh after showing.** The bank is still shown: `RunView.wordBank` is present after GET. Covered by the test in item 2.
5. **Hard board at 360×420 with the keyboard open.** The active row stays in view. The Playwright `keyboard.mjs` check runs on Hard too.

---

### Task 1: Score and server flag

**Files:**
- Modify: `shared/handoff.ts`: `score()`, `Score`.
- Modify: `server/db.ts`: a new migration step, `ALTER TABLE wh_runs ADD COLUMN bank_shown INTEGER NOT NULL DEFAULT 0;`
- Modify: `server/handoff.ts`: `view()`, the finish in `check`, `puzzleStandings`, and a new route.
- Modify: `shared/handoff-api.ts`: `RunView.wordBank: string[] | null`, `RunView.bankSize: number`, `RunView.bankShown: boolean`.
- Tests: `shared/handoff.test.ts`, `server/handoff.test.ts`.

**Interfaces:**
- Produces:
  - `score(elapsedMs, attempts, links, bankPenalty = false): Score`, where `Score = { tenths, extra, bank: 0 | 150, adjusted }`.
  - `POST /handoff/api/runs/:id/bank → RunView`.
  - `wh.showBank(id: number): Promise<RunView>`.
- The penalty is stored as `bank_shown = 2` when it's penalised and `1` when it's free, so `score()` gets `bank_shown === 2`.

- [ ] Engine test: `score(40_000, 4, 3, true)` deepEquals `{ tenths: 400, extra: 1, bank: 150, adjusted: 600 }`. Update the existing score assertions to include `bank: 0`.
- [ ] Server tests:
  - (a) A daily start has `wordBank === null` and `bankSize === 6`.
  - (b) `/bank` twice, then finish in 3 attempts at 10 s → `score` is `{ tenths: 100, extra: 0, bank: 150, adjusted: 250 }`, and the board row total is 250.
  - (c) Practice `/bank` → finished `score.bank === 0`.
  - (d) A Check after `/bank` with the pre-bank revision → 200.
  - (e) A typed "banana" → `ignored`, and attempts are unchanged.
  - Update the existing assertions that read `run.body.wordBank` at start.
- [ ] Run `npm test`. The new tests fail.
- [ ] Implement it. `view()` sends `wordBank` only when `bank_shown > 0`. The finish computes `adjusted` with the flag. `puzzleStandings` selects `bank_shown`. The not-in-bank message comes from the client.
- [ ] Run `npm test && npm run typecheck`. Everything passes.

### Task 2: One-board UI

**Files:**
- Modify: `site/src/handoff/Play.tsx` (rewrite the render; keep `sendCheck`, the retry logic, `askHint` and `quit`).
- Modify: `site/src/handoff/handoff.css` (board styles; remove `.wh-clues` and `.wh-history`).
- Modify: `site/src/handoff/api.ts` (`showBank`).
- Modify: `site/src/handoff/Results.tsx`, `Duels.tsx`, `Boards.tsx`, `PuzzlePage.tsx` (penalty display and start-screen copy).
- Test: scratchpad `pw/handoff.mjs` and `pw/keyboard.mjs`.

**Interfaces:**
- Consumes: Task 1's `RunView.wordBank | bankSize | bankShown`, `Score.bank` and `wh.showBank`.

- [ ] Board: an `<ol className="wh-board">` with one `<li>` per row `i < links`.
  - Columns: left word (`?` if `i > path.length`), box, right clue.
  - A box is the `<input id="wh-guess">` when `i === activeRow`. A filled box is a button labelled "Row N: WORD, tap to change". A future box is an empty dashed slot.
  - A filled row shows its two phrases underneath.
  - Rows after the one being edited get `.later`, which dims them.
- [ ] Below the board: the feedback line (fixed min-height, `aria-live`), Check, and a "Show words" button. In ranked play its label is "Show words (+15s)".
  - Once the words are shown, the bank tiles render, and tapping one fills the active box.
  - Practice keeps "First letter" and "Show solution".
- [ ] A typed word outside the bank shows: "That’s not one of this puzzle’s words."
- [ ] Results score boxes: Time, Extra attempts, Words shown (only if `bank > 0`), Adjusted time.
  - Duel verdict: the small line adds ", words shown" when `bank > 0`.
  - Puzzle board's Extra column: append " + words".
- [ ] Start-screen ranked copy: "Each extra attempt adds 5 seconds. Showing the word bank adds 15."
- [ ] Update `pw/handoff.mjs`: type answers instead of tapping tiles, and add one ranked "Show words" step that checks the penalty appears.
  - Run it in Chromium and WebKit. All checks true, no errors.
  - Run `keyboard.mjs` with a Hard puzzle added.
- [ ] Run `npm run build`, `npm test`, and `rg -l "sunflower" dist-site` (should find nothing). All clean.
