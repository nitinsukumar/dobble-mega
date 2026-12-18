# Case Closed? Popups, Header Notebook and Guide Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every reply to a tap in Case Closed? opens as a popup, the Notebook lives in the header with a pulsing count, and a first-time guide explains how to play.

**Architecture:** `Ctx` gains `pop(p: Pop)`; `Player` owns one current popup and renders `<Popup>` over the page. Steps call `ctx.pop(...)` where they used to set inline `msg`/`peek`/`open` state. The header gets the Notebook button and a "?" that opens `<Guide>`; the bottom notebook bar goes.

**Tech Stack:** React 19, Vite, existing `site/src/case/case.css` tokens; Playwright (playwright-core) script for browser checks.

**Spec:** docs/superpowers/specs/2026-12-18-case-closed-popups-design.md

## Global Constraints
- No change to story, puzzles, hint/skip costs, ratings, saved progress shape (`StepState`) or server.
- Only *responses* to taps become popups; a step's own content (report, picture, question list, story card) stays on the page.
- Closing a popup never undoes anything.
- Guide shown once per device: localStorage key `cc.guide.seen` = `"1"`.
- Popup copy: close button "Got it"; added-to-notebook line starts "Added to notebook".
- Must work at 360×640 and 390×844, Chromium and WebKit.

## Review Focus
1. A long evidence card (message logs, statements) in a popup at 360×640 — the popup scrolls inside itself and "Got it" stays reachable.
2. Evidence opened from inside the Notebook — the popup sits above the notebook dialog, and closing it returns to the notebook.
3. Picture "link" mode — after closing the detail popup the detail stays picked, so the next record tap links it.
4. Escape / tap outside closes only the top popup; focus lands on "Got it" when it opens.
5. Resuming a saved chapter mid-step (no popup open, notebook count correct, guide not shown again).

---

### Task 1: Popup, header Notebook, Guide (Player shell)

**Files:**
- Create: `site/src/case/Popup.tsx`, `site/src/case/Guide.tsx`
- Modify: `site/src/case/Player.tsx` (Ctx, header, remove footer), `site/src/case/case.css`
- Test: `/private/tmp/claude-501/s/368701958245/scratchpad/pw/case-ui.mjs` (browser checks)

**Interfaces:**
- Produces, in `Popup.tsx`:
  ```ts
  export interface Pop { tone?: 'ok' | 'no' | 'neutral'; title?: string; text?: string; cards?: string[]; added?: string[]; after?: string }
  export function Popup(props: { pop: Pop; card(id: string): Card; onClose(): void }): JSX.Element
  ```
  `text` = reply prose; `cards` = evidence shown in full (`CardView`); `added` = lines listed under "Added to notebook"; `after` = a short instruction under the reply (e.g. "Now tap the record it agrees with."). Renders `role="dialog" aria-modal="true" className="cc-pop"` inside `.cc-pop-back`; body scrolls (`max-height: 85dvh; overflow:auto`), "Got it" button autofocused, Escape and backdrop close.
- Produces on `Ctx`: `pop(p: Pop): void`.
- Produces in `Guide.tsx`: `export function Guide({ onClose }: { onClose(): void })` — 4 screens, "Next" then "Start playing" on the last; class `cc-guide`.
- Player header: `.cc-bar` gets `button.cc-nb-btn` (text "Notebook", `.cc-nb-count` = findings + cards, class `pulse` for 1.2 s after the count rises; disabled when 0) and `button.cc-help` (aria-label "How to play"). `footer.cc-notebook` removed. Notebook evidence chips call `pop({ cards: [id] })` (popup renders above the notebook: higher z-index).

- [ ] **Step 1: Write the browser checks** in `case-ui.mjs` (fresh DB, signed-in host, 390×844, then 360×640; `ENGINE=webkit` switch):
  - `guideOnFirstOpen`: `.cc-guide` visible on first open; clicking "Next" ×3 then "Start playing" closes it; after reload it is not shown; `.cc-help` reopens it.
  - `notebookInHeader`: `.cc-bar .cc-nb-btn` exists and `footer.cc-notebook` count is 0.
  - `reportTapPops`: tapping the first highlighted phrase shows `.cc-pop[role=dialog]` whose bounding box is inside the viewport, contains "Added to notebook"; `.cc-nb-count` reads 1 and has class `pulse`.
  - `popCloses`: "Got it" closes it; reopen by tapping the second phrase and Escape closes it.
  - `noInlineReplies`: `.cc-main .cc-reply` count is 0 after each tap.
- [ ] **Step 2: Run** `node case-ui.mjs` — Expected: guide/header/popup checks false (no `.cc-guide`, footer present).
- [ ] **Step 3: Implement** Popup, Guide, `ctx.pop`, header Notebook + help, remove the footer; in `ReportView` replace the inline reply/note with `ctx.pop({ text: tap.reply, added: tap.note ? [tap.note] : undefined })`. Guide copy (4 screens): "Read the file" / "Tap what doesn't sit right" / "Your Notebook (top right) keeps everything you find" / "Stuck? Hint costs a little of your rating; Skip shows the answer".
- [ ] **Step 4: Run** `node case-ui.mjs` (Chromium and WebKit) and `npm run typecheck` — Expected: all Task 1 checks true, typecheck clean.

### Task 2: Every step answers in the popup

**Files:**
- Modify: `site/src/case/steps.tsx`, `site/src/case/case.css`
- Test: `case-ui.mjs`

**Interfaces:**
- Consumes: `ctx.pop(p: Pop)` from Task 1.
- Inline `Reply` stays only for the accusation *result* screen (main content of that step). Everywhere else replies, hints, evidence peeks, ask options and interview answers go through `ctx.pop`:
  - Scene tap mode: `pop({ text, tone })`; link mode detail: `pop({ text, after: 'Now tap the record it agrees with.' })`, `pick` kept; record result `pop({ text, tone })`.
  - Ask option: `pop({ cards: [o.card], added: [card title] })` (only list as added the first time).
  - Interview: `pop({ title: question, text: q.a, cards: q.give, added: newly given titles })`; the question button no longer expands.
  - Connect/Timeline/Choose "Look"/chips: `pop({ cards: [id] })`; their verdicts `pop({ text, tone })`.
  - Highlight verdict: `pop({ text, tone })`.
  - Hint: `pop({ title: 'Hint N', text })` and keep the used hints listed inline (small) as now.
  - Skip: `pop({ text: success, tone: 'ok' })`.
  - Wrong accusation: `pop({ text: res.feedback, tone: 'no' })` (the correct-result screen stays inline).
  - When a step becomes solved, the success popup shows; after closing, the Continue button is visible (scroll it into view).

- [ ] **Step 1: Extend `case-ui.mjs`** with `chapterOneThrough`: walk chapter 1 steps; at each step tap the first interactive item (phrase, hotspot, option, question, Look, sentence) and use "Hint" once; assert after every tap that `.cc-pop` is open and in viewport (`everyTapPops`), `.cc-main .cc-reply` and `.cc-main .cc-answer` and `.cc-main > section > .cc-card` (outside story steps) are 0 (`noInlineAnswers`), then close and Skip/Continue to advance; finish on the chapter's last step. Also `longCardScrolls`: the tallest popup at 360×640 has "Got it" reachable (scroll the popup body, button within viewport). `notebookEvidencePops`: open Notebook, tap an evidence chip, `.cc-pop` above `.cc-book` (both visible, pop has higher z-index), close returns to notebook.
- [ ] **Step 2: Run** — Expected: `everyTapPops`/`noInlineAnswers` false on scene/ask/interview steps.
- [ ] **Step 3: Implement** the replacements listed above in `steps.tsx`; delete now-unused inline state and CSS (`.cc-answer`, `.cc-note` inline use).
- [ ] **Step 4: Run** `case-ui.mjs` in Chromium and WebKit at both sizes, `npm run typecheck`, `npm test`, `npm run build` — Expected: all checks true, 72/72, builds ok.
