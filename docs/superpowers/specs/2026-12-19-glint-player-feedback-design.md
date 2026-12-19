# Glint: player feedback round (full screen, spread layout, outlined Indian symbols, wrong-tap penalty)

Date: 2026-12-19. Approved picks came from the interactive proposal page (scratch prototype, not in the repo).

## Why

A group of mostly Indian players played Glint and sent four complaints, plus the owner added one rule:

1. During play the two cards aren't big enough. Other things on screen take space. Play should be full screen with the cards as large as possible.
2. Symbols crowd each other and look like they overlap, which confuses.
3. Symbols don't stand out from the white card: no clear borders, weak shadows. The printed cards look sharper.
4. Symbols should be everyday things people in India see, not gems, UFOs, croissants and the like.
5. New rule from the owner: a wrong tap costs one second, so mashing taps doesn't pay.

Success: players can find the match faster and with less confusion, especially on phones, and nobody wins by tapping everything.

## What was measured

- On a 1366×768 laptop the cards stop at 520 px (`.table .card` in `web/src/styles.css`), leaving about a third of the screen empty. On a phone each card is capped at `40dvh`, and the "Up for grabs"/"Your card" labels, player chips, streak dots and Freeze row take the rest.
- Overlap: `layoutCard` (`shared/layout.ts`) keeps each symbol's bounding *circle* apart, but `Card.tsx` draws the glyph as a square with side = circle diameter (`GLYPH = 1.0`), rotated through 360°. Measured content radius of the 133 Fluent glyphs: median 1.05 and max 1.24 times the half-side, so the art reaches past the collision circle. Over about 1,250 sampled cards, true pixel overlap is rare (1–3% of cards), but 88% (Easy) to 100% (Mega, Insane) of cards have at least two symbols touching or within 2% of the card width. Insane's largest symbol is about twice its smallest.
- There is no "3D" mode anywhere in the code. The owner's "3D levels" remark is read as complaint 3 (symbols don't pop), and they picked the outlined look.

## Decisions (made by the owner on the proposal page)

- **Layout:** spread out (rings like printed cards, relaxed apart using each glyph's real outline).
- **Look:** dark outline with a soft shadow. No white sticker border. ("I don't like the white part… the outline is still better.")
- **Turning:** any angle, as today and as on the printed cards.
- **Symbols:** the Indian set shown on the page, in Fluent Emoji Flat (same art style and MIT licence as today).
- **Full screen and bigger cards:** yes.
- **Wrong tap:** minus one second.

## Goals

1. Full-screen play with maximum card size, in every mode that shows cards: Rush, Sprint and Training (`GameTable`), Hat-trick, Odd one out, Shrink, Daily, and multiplayer rooms.
2. No two symbols on a card touch: a clear gap measured on the real artwork, not a bounding circle.
3. Every symbol has a dark outline and a soft drop shadow, readable on the cream card.
4. The 133-symbol set is replaced with the Indian set below.
5. A wrong tap costs one second, visibly.

## Non-goals

- No new game modes, scoring changes beyond the penalty, or bot changes (bots never tap wrong).
- No change to deck maths (projective planes), deck sizes or which decks exist.
- No change to the other games on the site (Case Closed?, Word Handoff, Pocket Letter).
- No custom-drawn art: the symbols stay Fluent Emoji Flat glyphs.

## Anti-goals (a failure even if it "works")

- Frame drops or tap lag on a mid-range Android phone because of heavy per-symbol image filters.
- Two players in the same room seeing different symbols. They may see slightly different layouts; that's harmless.
- The coach naming the wrong symbols because old history is read against the new set.
- A layout that sometimes fails and throws, leaving a blank card.

## Constraints

- The GitHub repo is public: no secrets. The symbol art is MIT, so it's fine to commit.
- Node 22 type-stripping TypeScript (erasable syntax only), React 19, Vite. The server is authoritative for multiplayer and rated games.
- iPhone Safari has no element Fullscreen API. Other browsers allow `requestFullscreen()` only inside a user gesture.
- `layoutCard` is deterministic from (card, seed, chaos), and `cardSeed` keeps one card looking the same within a game. Keep that property.

## Approaches considered

**Outline rendering**

- *A. SVG filter per glyph* (`feMorphology` dilate plus flood, as in the prototype and the existing `glint-mono` filter). It looks right, but 20–24 filtered glyphs per screen, re-rendered on every deal, is a known cost on low-end phones and in Safari.
- *B. Underlay copy (chosen).* Draw each glyph twice. First a copy with `stroke` set to the outline colour, a round `stroke-linejoin` and a stroke width proportional to the glyph size. Then the normal glyph on top. Only the stroke beyond the silhouette shows, so it reads as an outline. The shadow is one cheap blurred dark copy per glyph, or a single card-level filter if profiling shows that's cheaper. Choose whichever runs at 60 fps on a mid-range Android phone; B is the default.
  - Caveat: inherited stroke applies only to paths that don't set their own stroke.
  - Caveat: glyphs with holes (even-odd fills) may show a thin outline inside the hole. That's acceptable if it reads cleanly. If it doesn't, those few glyphs get the filter path.
- *C. Pre-baked outlined art at build time* (offsetting the vector paths). Rejected: robust path offsetting needs a heavy geometry dependency, for little gain over B.

**Glyph outline measurement for the layout**

- *Chosen:* precompute each symbol's content radius once, by rasterising each glyph with Playwright, which is already a dev dependency. Store it in the generated `shared/symbols.ts` next to the labels. The measurement is deterministic and the same on every device, and the layout code stays pure.
- *Rejected:* measuring in the browser at startup, as the prototype did. Results could differ slightly per device, and it adds work on load.

**Full screen**

- *Chosen:* request real full screen when play starts, wherever a tap triggered the start. Always fill the viewport in a play layout with one slim top bar. On iPhone the play layout fills the browser window, and the existing site manifest (`display: standalone`) gives an app-like screen when Glint is added to the home screen.
- *Rejected:* forcing landscape orientation or a fixed aspect ratio. Players hold phones upright.

## Design

### 1. Symbol set

Replace `scripts/symbols.list.mjs` with this ordered list of 133 Fluent Emoji Flat icon names, with display labels in brackets where they differ from the name. Order matters: Easy uses the first 31, Classic the first 57, Mega the first 91, and Insane all 133. The most familiar everyday things come first.

- **1–57, every deck (Easy uses the first 31, Classic all 57):** 1. `auto-rickshaw`, 2. `hot-beverage` (Chai), 3. `cricket-game` (Cricket bat), 4. `mango`, 5. `coconut`, 6. `motor-scooter` (Scooter), 7. `kite`, 8. `cow`, 9. `peacock`, 10. `lotus`, 11. `banana`, 12. `hot-pepper` (Chilli), 13. `onion`, 14. `umbrella`, 15. `bicycle` (Cycle), 16. `bus`, 17. `locomotive` (Train), 18. `airplane` (Aeroplane), 19. `mobile-phone` (Mobile), 20. `bucket`, 21. `broom`, 22. `scissors`, 23. `old-key` (Key), 24. `bell`, 25. `alarm-clock`, 26. `glasses` (Specs), 27. `thong-sandal` (Chappal), 28. `soccer-ball` (Football), 29. `game-die` (Ludo dice), 30. `parrot`, 31. `monkey`, 32. `tiger`, 33. `elephant`, 34. `dog`, 35. `rooster`, 36. `fish`, 37. `snake`, 38. `butterfly`, 39. `rose`, 40. `sunflower`, 41. `palm-tree` (Coconut tree), 42. `watermelon`, 43. `red-apple` (Apple), 44. `lemon` (Nimbu), 45. `eggplant` (Baingan), 46. `ear-of-corn` (Bhutta), 47. `glass-of-milk` (Milk), 48. `egg`, 49. `light-bulb` (Bulb), 50. `pencil`, 51. `open-book` (Book), 52. `envelope` (Letter), 53. `house`, 54. `crescent-moon` (Moon), 55. `sun`, 56. `star`, 57. `rainbow`
- **58–91, Mega adds:** 58. `fire`, 59. `droplet` (Water drop), 60. `tractor`, 61. `ship`, 62. `helicopter`, 63. `taxi`, 64. `ferris-wheel` (Giant wheel), 65. `balloon`, 66. `wrapped-gift` (Gift), 67. `trophy`, 68. `guitar`, 69. `long-drum` (Dholak), 70. `flute`, 71. `radio`, 72. `television` (TV), 73. `camera`, 74. `hammer`, 75. `magnet`, 76. `ladder`, 77. `lady-beetle` (Ladybird), 78. `honeybee` (Bee), 79. `ant`, 80. `mosquito`, 81. `lizard`, 82. `turtle`, 83. `frog`, 84. `owl`, 85. `crab`, 86. `grapes`, 87. `pineapple`, 88. `carrot`, 89. `strawberry`, 90. `cucumber`, 91. `garlic`
- **92–133, Insane adds:** 92. `peanuts`, 93. `curry-rice` (Rice and curry), 94. `dumpling` (Momo), 95. `soft-ice-cream` (Ice cream), 96. `candy` (Toffee), 97. `lollipop`, 98. `birthday-cake` (Cake), 99. `bread`, 100. `candle`, 101. `battery`, 102. `newspaper`, 103. `postbox` (Post box), 104. `money-bag`, 105. `coin`, 106. `handbag`, 107. `billed-cap` (Cap), 108. `t-shirt` (T-shirt), 109. `sari` (Saree), 110. `hut`, 111. `ring`, 112. `crown`, 113. `rabbit`, 114. `horse`, 115. `goat`, 116. `two-hump-camel` (Camel), 117. `duck`, 118. `spider`, 119. `dolphin`, 120. `badminton`, 121. `chess-pawn` (Chess piece), 122. `toothbrush`, 123. `soap`, 124. `basket`, 125. `stethoscope`, 126. `pill` (Tablet), 127. `shopping-cart` (Trolley), 128. `school`, 129. `ambulance`, 130. `laptop`, 131. `rocket`, 132. `anchor`, 133. `tent`

This is the 137 candidates on the proposal page, in page order, minus four. Cat goes because it looks like Dog, Roti because it looks like a biscuit, Tomato because it looks like Apple, and Potato because it's a brown blob next to Coconut and Onion. Diya stays out. The count is verified at 133 with no duplicates, and `build-symbols.mjs` already throws if the count isn't 133.

### 2. Symbol-set versioning (coach history)

The `rounds` table stores symbol indexes (`target`, `wrong`). After the swap, old indexes would name new symbols.

- Add `symset INTEGER NOT NULL DEFAULT 1` to `rounds` in a new DB migration. Old rows are set 1; new rows written after the change are set 2.
- Export `SYMBOL_SET = 2` from the generated `shared/symbols.ts`.
- The coach's per-symbol analysis ("weakest symbols", "mistaken for", drill list) only uses rows with the current set.
- The size and edge buckets are also limited to current-set rows. `sizeRel` and edge come from the layout, and the new layout spreads sizes differently and places symbols in rings, so old and new rows don't mean the same thing. Revisit the thresholds (small below 0.85, large above 1.1, the edge cut) once there is new data; until then keep the numbers. *(My call.)*
- Everything that depends on neither symbol nor layout keeps using all rows: overall speed, rating, and history counts.
- The **Training** drill must not pick symbols from old-set history.

### 3. Spread layout (`shared/layout.ts`)

Replace the rejection-sampling layout. Keep the signature (`layoutCard(symbols, seed, chaos): Placed[]`), keep it deterministic, and keep `Placed.r` meaning "collision radius in unit-card space" so the coach's `sizeRel` and edge metrics still work. Add a field for the glyph box half-size.

**Algorithm** (proven in the prototype):

1. Shuffle the symbols with the seeded RNG.
2. Place them in rings like the printed cards:

   | Symbols per card | Inner ring | Outer ring |
   |---|---|---|
   | 6 | 1 (centre) | 5 |
   | 8 | 1 (centre) | 7 |
   | 10 | 3 | 7 |
   | 12 | 3 | 9 |

   - Inner ring radius 0.27, or the centre if it holds one symbol. Outer ring radius 0.64.
   - Each ring gets a random start angle.
   - Each position gets a random jitter of ±0.03.
3. Give each symbol a size weight `w = 1 − chaos × 0.32 × rand`. Today's factor is 0.55; the size spread is gentler now.
4. Each symbol's collision radius is `R = w × k × contentRadius(symbol)`, with `contentRadius` from the precomputed table.
5. Binary-search the largest `k`, 14 steps between 0.05 and 0.6, for which a relaxation succeeds. For each `k`:
   - Run up to 90 passes. In each pass, push every overlapping pair apart until `distance ≥ Ra + Rb + GAP`, then clamp each symbol to `|p| ≤ 1 − EDGE − R`.
   - Then run a final check with a 0.92 × GAP tolerance.
   - Use GAP = 0.06 and EDGE = 0.05, in unit-card radius.
6. The glyph box half-size is `R / contentRadius`. Rotation is uniform over 0–360°.
7. Never throw. If no `k` works (it shouldn't happen), fall back to the smallest feasible layout, and as a last resort to today's algorithm.

**Tests:** for every card of every deck, at a few seeds:

- the layout is deterministic;
- no symbol touches another, using the real content radii;
- every symbol is inside the card;
- it never throws.

Also check performance: all 133 Insane cards in under ~150 ms on a laptop.

`Card.tsx` changes:

- Draw with the new half-size, not `GLYPH = 1.0`.
- Keep the halo and the tap circle. The tap circle radius stays at least half the full size.

### 4. Outline look (`Card.tsx`, `styles.css`)

Approach B above, for every card in every mode:

- **Outline:** colour `#1b1f3b`. Width about 1.5 units of the 200-unit card for a mid-size glyph; scale it with glyph size, but never thinner than 0.8 units on the smallest Insane symbol.
- **Shadow:** soft, `#141a55` at about 30% opacity, offset about 1.8 units down, blur about 1.6.
- **Mono (greyscale) modifier:** it must still work. The mono filter already adds a thin outline, so either drop that part of the filter or make sure the two don't double up.
- **Halo, hit and miss highlights:** they draw beneath the outline as they do today.

### 5. Full-screen play layout

Every game screen (`GameTable`, `HatTrickGame`, `OddOneGame`, `ShrinkGame`, and the room or daily wrappers that use them):

- **One slim top bar**, about 52 px:
  - exit button;
  - player chips (initials and score; compact when crowded, as today);
  - round, or the clock;
  - mute;
  - Freeze button with its streak dots. These move up from the bottom row.

  The `.game-bottom` row goes.
- **No slot labels.** The "Up for grabs"/"Your card" text goes. Your own card gets a gold ring (5 px, `--glint`), plus a small "YOUR CARD" tag on the first deal of a game that fades after a few seconds.
- **Card size:**
  - Landscape: each card is `min((W − gap)/2, H)`.
  - Portrait: stacked, each card is `min(W, (H − gap)/2)`.
  - Here W and H are the table area under the bar, minus a 12 px margin for the ring.
  - Remove the 520 px, 460 px and `40dvh` caps.
  - Hat-trick and Odd one out keep their own grids, but also grow to fill.
- **The room feed, countdown, results and coach overlays** keep working on top.

**Real full screen:**

- **Solo:** call `document.documentElement.requestFullscreen()` in the Start button's click handler. This covers every solo mode and the Daily. Catch and ignore refusals. Some starts may run after an async step, such as the Daily start fetch, and lose the user gesture. Call `requestFullscreen()` synchronously, first thing in the click handler, before any `await`. If a start path has no click at all, show the same "Full screen" button used in rooms.
- **Multiplayer:** the host's Start button counts as a tap. Other players haven't tapped anything, so during the countdown they see a "Full screen" button over the table; tapping it enters full screen. It also stays reachable from the top bar.
- **Leaving:** exiting the game (×, results "Play something else", leaving the room) calls `exitFullscreen()` if it's active. Esc behaves as the browser does.
- **iPhone Safari** (no `requestFullscreen` on elements): the play layout fills the window, with no full-screen button. Show a one-time tip on Glint's setup screen: "Add Glint to your home screen for full-screen play" (Share → Add to Home Screen). Dismissing it stores a flag in localStorage.

### 6. Wrong tap costs one second

Today a wrong tap already locks the player for a while: 1,000 ms in Rush, Sprint and Training (`WRONG_LOCK_MS`), 800 ms in Hat-trick, 1,000 ms in Odd one out, 600 ms in Shrink.

New rule:

- **Every mode:** the lock after a wrong tap becomes 1,000 ms. That raises Hat-trick and Shrink.
- **Modes with a clock** also take 1,000 ms off the clock:
  - Solo Sprint: `endsAt −= 1000` in `shared/game.ts`, but only when the game has one human player.
  - Multiplayer Sprint shares one clock between all players (`state.endsAt`), so a deduction there would punish everyone for one person's mistake. In a multiplayer room the clock is not touched, and the 1-second lock is the wrong tapper's penalty, as in Rush. *(My call.)*
  - Hat-trick and Odd one out: `endsAt −= 1000`.
  - Shrink: the current card's timer loses 1,000 ms.
  - Daily: the same as whichever mode it runs.
  - Never take the clock below "now". A penalty that reaches zero ends the game on the next tick, as a timeout does.
- **Rush and Training** have no clock, so the 1-second lock is the penalty. Losing the race for that card is the real cost.
- **Visible feedback, every mode:**
  - a red "−1s" pops near the tapped symbol (or near the clock in timed modes) and floats up for about 700 ms;
  - the clock flashes red in timed modes;
  - the existing shake and wrong sound stay.
- The game view protocol sends the new `endsAt` as it already does. Bots are unaffected.
- **Tests:**
  - a wrong tap in Sprint moves `endsAt` back by 1,000 ms and locks for 1,000 ms;
  - a wrong tap with less than 1 s left ends the game at the next tick;
  - a wrong tap in Rush only locks;
  - the side-mode rules match their own tests.

### 7. Copy and help

- The home and help copy that explains rules gets a line: "Wrong tap? You lose a second."
- The README's Glint section notes the new symbol set, the outline look and the penalty.
- Remove the README line saying the symbol order leans on recognisable shapes, or update it.

## Calls made without asking

- **Multiplayer Sprint:** the wrong-tap clock deduction doesn't apply there, because the clock is shared (section 6).
- **Coach:** the size and edge buckets read only rounds from the new set (section 2).
- **Records:** leaderboards, personal bests, ratings and past Daily scores stay as they are. No reset or new season. A Daily that is in progress during the deploy finishes under whichever rules its client loaded.
- **Rush and Training:** the "−1s" pop still shows there. It's accurate, because the wrong tapper is locked out for that second.
- **Symbols dropped:** Cat, Roti, Tomato and Potato.

## Left to the builder

- The exact outline and shadow technique within approach B, and the fallback for hole-heavy glyphs, judged by eye on screenshots of all 133 symbols and timed on a phone-sized viewport.
- Where the "Full screen" button sits in the room countdown, and the iPhone tip's exact placement.
- Whether to keep a reduced-motion variant of the "−1s" float (`prefers-reduced-motion`: show it without movement).
- How to rasterise glyphs for content radii (a Playwright script in `scripts/`), as long as the output is committed in the generated file and the measurement is reproducible.

## Testing and rollout

- Unit tests:
  - layout properties across all decks;
  - penalty rules in `game.ts` and each side mode;
  - the DB migration on a copy of an old-schema database;
  - the coach ignoring old-set rows for per-symbol stats.
- Playwright e2e:
  - start a solo Sprint at phone and laptop sizes;
  - the cards fill at least 85% of the shorter side, or of half the longer side;
  - no slot labels;
  - a wrong tap shows "−1s" and the clock drops.
- Before deploy: `/glint/api/health` shows `playing` at 0, and back up the database with `VACUUM INTO`, because this round adds a migration.
