# Word Handoff: one board, words hidden until asked for

## Why
Opening one row at a time and tapping back to earlier rows felt like click-click-go and confused the owner.
A word bank that's always on screen made the game feel like multiple choice, including in ranked play.

## Approaches considered
- **A. One board, bank always visible.** Easiest change, but it still feels like picking from options.
- **B. One board, type first; the bank is hidden behind "Show words" (chosen).** Ranked dailies and duels add a 15-second penalty; practice shows it for free.
- **C. No bank at all.** Rejected. The pack only proves one route against each puzzle's bank, and its phrase list only covers bank words, so real phrases would be wrongly rejected and uniqueness would be lost.

## Design
- **Board:** every row is on screen at once: `LEFT [ box ] RIGHT`, top to bottom.
  - Filled rows show their word and both phrases.
  - The current row's box is the input.
  - Future rows show `?` on the left until reached.
  - Tapping a filled box edits that row in place, with Escape or Cancel to back out. Later rows stay visible but dimmed until a different word fits.
  - The separate clue strip goes; the right-hand column is the clue list.
- **Bank:** hidden at the start in every mode.
  - "Show words" reveals it for the rest of the run. Tapping a word fills the active box.
  - Ranked daily and duel: +15 s on the adjusted time, applied once.
  - Practice and tutorial: free.
  - Typing a word that isn't in the bank stays free. The game says "That's not one of this puzzle's words."
- **Server:**
  - Add a `bank_shown` column to `wh_runs`.
  - New endpoint: `POST /runs/:id/bank`.
  - `RunView` sends the bank only once it's shown, plus `bankSize` before that.
  - `score()` takes the flag: adjusted = time + 5 s × extra attempts + 15 s if shown in ranked play.
- **Results, duels and boards** show the words penalty next to extra attempts.

## Unchanged
Rules, attempt counting, idempotency, rollover, duels, leaderboards ordering.
