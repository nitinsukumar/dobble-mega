# Last Call: design

The binding brief is `docs/lastcall/BUILD_LAST_CALL.md` (copied verbatim from the user's kit). This note records the decisions taken on top of it, approved by the user on 2026-12-19.

## Intent

A 60-second word game on a moving rail of five letters, with Daily, Practice, and live two-player Versus. What matters most is how typing feels as the rail moves: the keyboard stays open, the next letter stays visible, and it is always clear which beat a last-second word counted for.

## Decisions

- **Where it lives.** At `/lastcall/` on nitinsugu.io, next to Glint, Case Closed?, Word Handoff and Pocket Letter. It gets a card on the hub and offline solo through the existing service worker.
- **Stack.** The brief says to keep an existing app's stack, so the server is the existing Fastify 5 with `@fastify/websocket` (plain JSON messages), not Socket.IO. The client is React 19 and Vite in `site/`, styled with ordinary CSS.
- **Content.** The kit is committed unchanged at `lastcall-kit/`: `content/sequences.json`, `words.txt`, `familiar.txt` and `qa/`. Committing it in the public repo is fine. It holds no hidden answers, and the browser needs the full word list and all runs for offline solo anyway. `python3 lastcall-kit/qa/verify.py` runs as supplied. The Docker image copies `lastcall-kit/content`.
- **One rules module.** `shared/lastcall.ts` holds the pure rules: normalize, check, score, tile allocation, feasible prefix, board and preview, the Daily calendar, and best missed word. `shared/lastcall-match.ts` is the beat, grace, lock, speed and settle reducer, driven by timestamped events. Solo (local `performance.now()` times) and the server (monotonic receipt times) both run the same reducer.
- **Live rooms.**
  - Rooms are held in memory, so a restart closes them; the README says so.
  - Everything goes over one WebSocket at `/lastcall/ws`: create, join, resume, ready, tier, draft, submit, rematch, leave and ping.
  - Snapshots carry an increasing `rev`, so a client can drop stale ones.
  - The rejoin token is issued by the server and kept in `sessionStorage`.
  - Room codes are five letters, case-insensitive.
  - A known code that has gone idle answers "expired" for a while before it is forgotten.
- **Time.** The server clock is `performance.now()`. Clients estimate the offset from a few ping samples, taking the lowest round-trip time. Production beats are always 4000 ms, with 250 ms of grace. There is no beat-length knob: the browser tests run real 60-second games.
- **Rescues.** Neither the brief nor the kit defines "rescued letters". A rescue is counted when an accepted word uses the outgoing tile, which is the play that earns the +2 bonus. This is my call.
- **Sound.** The brief makes sound optional, so v1 ships none.
- **Out of scope:** Double Down, Couch Relay, accounts, leaderboards, and a deploy, which waits until the user asks.

## Approaches considered

1. Socket.IO with a separate server, as in the brief's empty-repo default. Rejected: the brief says to keep an existing stack, and this would add a second realtime system and process.
2. **The existing Fastify WebSocket app, with a shared reducer (chosen).** Everything stays on one origin and one process, and Solo and Versus share the rules by construction.
3. Server-only rules, with Solo calling the server. Rejected: Solo has to keep working offline and when the multiplayer connection is unavailable.
