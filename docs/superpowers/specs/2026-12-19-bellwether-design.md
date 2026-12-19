# Bellwether: design

The binding brief is `bellwether-kit/BUILD_BELLWETHER.md`, with `bellwether-kit/ENGINEERING.md` for scoring. The kit is committed unchanged at `bellwether-kit/`. This note records the decisions taken on top of it (2026-12-19).

## Where it lives

At `/bellwether/` on nitinsugu.io, next to the other games, with a hub card. It is guest-open like Pocket Letter: no sign-in for anything.

## Content and the pack

- `bellwether-kit/` is committed as supplied. `npm run bellwether:verify` runs `bellwether-kit/tools/verify.mjs` unchanged, and the reference demo still opens from `bellwether-kit/reference/`.
- The pack holds every reference swipe. It is committed anyway: the game offers the solution replay on request, solo has to work offline, and nothing is ranked. The browser loads `towers.json` as its own lazy chunk.
- Pack version 1 and physics version 1 are constants in `shared/bellwether.ts`. Any change to `shared/bellwether-physics.ts` must bump the physics version and pass the full pack again.

## One engine

- `shared/bellwether-physics.ts` is a line-for-line port of `reference/physics.js` with types, plus `startingState(puzzle)`. A test checks it against the reference module, value for value, on random inputs.
- `shared/bellwether.ts` holds the attempt reducer: commanded targets go in by tick, strikes come out, and the goal is judged as in ENGINEERING.md (first strike on each distinct bell, travel relative to the move's direction, a prefix match wins at once, a wrong first note misses, six seconds of simulation per attempt). Solo, the hint ghost, the tests and the Versus authority all run this one reducer.
- The bob leaving the frame does not cost a win (ENGINEERING.md, step 5).

## A puzzle attempt

- One slide per attempt. The attempt starts at the first qualifying drag (3 CSS px). A reversal of more than 4 world units from the furthest command ends the move. In puzzle mode, that ends the attempt as a miss.
- Touching the slider again after a move resets the tower to the puzzle's rest state and starts a new attempt from that drag. Reset does the same with one tap.
- Inputs are tick-indexed: the pointer writes a pending target, and the loop applies it before the next 1/180 s step and records `[tick, target]`. Targets are rounded to 1/100 of a world unit before use, so a replay of the record is exact.

## Modes

- **First visit** lands in the tutorial: the original tower (E001, then M001 on the same tower), with the one instruction "Slide right, lift, and let it swing."
- **Path:** all 600 puzzles open, by tier. Progress is in localStorage keyed by pack version and puzzle ID. ✓ means solved and ★ means solved without hints.
- **Hints, in order:** distance (a mark on the track), then duration, then "Show me" (the reference swipe fed to the same engine, with the knob moving).
- **Free play:** the original tower, which continues from its current state as in the reference demo.
- **Daily:** day 0 is 2026-12-19 UTC. Day *n* is entry *n* mod 598 of a fixed shuffle (seed 20261219) of the pack, leaving out E001 and M001. A test pins the first days, so the mapping cannot drift. Retries are unlimited. It shows the attempts and the simulated time of the winning attempt. The share text is `Bellwether daily 2026-12-19 · M087 · 3 attempts · 1.92 s`.
- **Versus:** one private room for two phones over a WebSocket at `/bellwether/ws`. It has a 5-letter code and a link.
  - Rooms live in memory, so a restart closes them.
  - Both phones get the same puzzle, physics version, rest state and countdown. The round runs on one shared tick clock that starts when the countdown ends.
  - Clients stream `[tick, target]` inputs and resets for each attempt. The server replays each attempt with the shared reducer and judges any claimed solve.
  - The earliest solve tick wins. When a solve is claimed, the server waits 1.5 s for an equal or earlier one. Equal ticks are a tie.
  - The opponent is simulated locally from the relayed inputs as a ghost ball with a softer, optional chime.
  - Disconnects:
    - A dropped player can rejoin with their token and starts a fresh attempt.
    - A player gone for 30 s during a round forfeits.
    - Idle rooms expire after 30 minutes.
  - Rematch draws a new puzzle once both players ask for it. It is one round at a time; a series comes later.
  - The round lasts 3 minutes. If nobody solves it, it is a draw.

## Out of scope for v1

Accounts and leaderboards, a series of rounds, a ghost practice opponent outside the hint, and a deploy. The deploy waits until the user asks.
