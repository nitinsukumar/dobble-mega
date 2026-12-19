# Bellwether: test record (2026-12-19)

What was checked, and how. No physical phone has played this build yet: every device check below is browser emulation or simulation.

| Check | How | Result |
|---|---|---|
| Kit verifier, unchanged, on the bundled bank | simulation: `npm run bellwether:verify` | 600 puzzles, 599 unique towers, 6,000 successful replays, 600 expected misses |
| Production engine = reference engine | simulation: 40 random towers × 1,500 steps of random commands, compared field by field with `reference/physics.js` | identical, bit for bit |
| All recipes through the production engine and goal reducer | simulation: `shared/bellwether.test.ts` | every nominal swipe wins with the exact trace and solve tick in the pack; all 5,400 timing variants win; all 600 supplied misses miss, including without the kit's in-frame screen |
| Tutorial pair reverses on identical geometry | simulation | E001 and M001 share anchors and start; 0.5 s full slide rings E, G; 1.1 s rings G out, E back; each misses the other's phrase |
| Versus authority | `server/bellwether.test.ts` over real WebSockets with a driven clock | same puzzle/versions/countdown; claim replayed; claim from the future refused; retries; earlier solve arriving later wins; equal ticks tie; 30 s forfeit and its cancel on return; reconnect replays the opponent's attempt; timeout draw; rematch; leave; full/unknown/expired codes |
| First two towers through actual pointer input | emulation: Playwright mouse drags (pointer events) in desktop Chromium, desktop WebKit, Pixel 7 (Chromium) and iPhone 14 (WebKit) profiles | both solve; the next note, arrows and win state show |
| Touch input | emulation: Chrome DevTools touch events on the Pixel 7 profile | a finger drag rings E then G |
| Interruption and reset | emulation | `pointercancel` mid-drag holds the command; later moves are ignored; a hidden tab pauses; Reset returns to the rest state in one tap |
| Keyboard | emulation | holding Right moves the trolley at about 210 units/s |
| Daily | emulation | the puzzle matches `dailyPuzzle` for the UTC date; attempts and time recorded and kept across reloads |
| Duel on two separate clients | emulation: two isolated browser contexts per engine (all four profiles) | same puzzle and countdown; first correct phrase wins on both screens; the loser's phone shows the winner's ghost strikes; rematch starts a new countdown |

Physical iOS Safari and Android Chrome playtests are still outstanding, as the kit notes for the whole bank. Emulated mobile profiles use the real WebKit and Chromium engines but not real touch hardware, audio output or event timing.

## Remaining limitations

- **Timing tolerance on real hands is untested.** The bank tolerates ±2% endpoint and ±7% duration in simulation; finger and device event timing may vary more. The difficulty curve has not been playtested on phones.
- **Versus trusts a phone's clock within limits.** The server checks that an attempt starts no earlier than 3 s before its own round clock and that a solve is not claimed ahead of it (0.5 s slack), and it replays every solve. A modified client could still delay its claims or pick its start tick inside that window. It is fine among friends, not for ranked play.
- **Versus rooms live in memory.** A server restart ends them. One round at a time; there is no match series yet.
- **Progress lives in the browser.** No accounts or leaderboards; clearing site data resets the path and the daily record.
- **The pack, with every reference swipe, ships to the browser.** This is deliberate (offline solo and the "Show me" hint need it), and it means a determined player can read solutions.
- **Note labels keep the reference pitches.** Bells labelled C, E and G sound G4, B4 and D5, as in the reference demo (ENGINEERING.md asks to keep that mapping for fidelity).
