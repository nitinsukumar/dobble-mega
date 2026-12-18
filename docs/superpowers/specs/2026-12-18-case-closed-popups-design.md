# Case Closed?: popups, a visible notebook, and a how-to-play guide

## Why
Playing on a phone, everything the player taps (a phrase in a report, a detail in a picture, an
interview question, a piece of evidence, a hint) answers *below* what was tapped, usually off
screen, and the fixed Notebook bar at the bottom covers part of it. The owner kept missing what
the game told them. The Notebook is easy to overlook, and nothing explains how to play.

## Goals
- Nothing the game says in reply to a tap can be missed: it opens as a popup over the page.
- The Notebook is always visible at the top, and it's obvious when something new goes in.
- A first-time guide explains where things are; it can be reopened anytime.

## Non-goals / anti-goals
- No change to the story, puzzles, rules, hints' cost, ratings, or saved progress.
- Don't turn the main content of a step (the report, the picture, the question list) into a popup;
  only the *responses* to taps are popups.
- Don't block the player with a popup they didn't cause.

## Approaches
1. **Popup card over the page (chosen).** One shared popup for replies and evidence; dismissed with
   "Got it", a tap outside, or Escape. Works the same in every step.
2. Scroll the reply into view instead. Rejected: on a phone the report/picture fills the screen,
   so the reply is still separated from what was tapped, and the bottom bar still covers it.
3. Bottom sheet. Similar to 1; a centred card reads better for short replies and keeps the
   tapped thing partly visible above.

## Design (as approved)
- **Popup** (`cc-pop`, a `role="dialog"` card over a dimmed page): shows a reply (tone ok / no /
  neutral), a piece of evidence, or a hint. When the tap added something to the notebook, the
  popup says so ("Added to notebook" with the note or the evidence titles). Closing it never
  undoes anything.
  - Report phrase taps, picture details (both modes), connect/highlight/timeline/choose replies,
    evidence "Look"/chips, ask options, interview answers (with any evidence given), hints, and a
    wrong accusation all open the popup.
  - In picture "link" mode the popup after tapping a detail says "Now tap the record it agrees
    with"; the detail stays selected after closing.
  - The solved/"success" message is shown in the popup; after closing, the Continue button is there.
- **Notebook in the header**: a "Notebook" button with a count of findings + evidence; it pulses
  once when the count goes up. Opens the existing notebook (findings, evidence); evidence opens in
  the popup. The bottom Notebook bar is removed.
- **Guide**: on the first chapter the player opens (remembered on the device), four short screens:
  read the file; tap anything that looks wrong or worth a closer look; everything you learn goes in
  the Notebook (top right); stuck? use Hint (costs a little of your rating) or Skip. A "?" button in
  the header reopens it.

## Left to the builder
Exact copy of the guide screens, animation, and styling within the current Case Closed? look.
