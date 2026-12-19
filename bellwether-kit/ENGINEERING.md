# Bellwether implementation notes

## What ships in this kit

The three files in `reference/` are the complete playable browser demo from source revision `82a6085667df59758dc4cc249ddaf25aece1b708`. The GIF illustrates the gesture. Use the JavaScript for the actual trajectories. The puzzle bank, replay tools and instructions for Solo, Daily and Versus are additions to the handoff. The original demo implements free play. It can run from any static web server. Its three files have no runtime dependencies.

## The mechanism

The thumb steers a small trolley. The trolley accelerates toward its commanded horizontal position. Gravity and pivot acceleration drive a hanging ball. Each bell is a second, lighter pendulum. A moving bell can recoil and ring again. The ball can swing past the end of the rail after the trolley stops. Swiping back during the return changes that trajectory. A player who wants a return strike can simply wait.

| Parameter | Value in the shipped source |
|---|---|
| World and axis | SVG 400 × 278. Positive x is right, positive y is down. Scale the entire scene uniformly. |
| Trolley | Pivot y = 95. Commanded x range 86 to 236. Original starting position x = 86. |
| Main pendulum | Length 131, bob radius 10 for rendering, gravity 920 world units/s², angular damping 0.22/s. Inputs use radians and seconds. |
| Trolley controller | Acceleration = clamp(170 × position error − 25 × horizontal velocity, −2400, +2400). |
| Bells | Original suspension anchors C (44,181), E (183,160), G (320,169). Resting impact center is 31 units below each anchor. Relative bell mass 0.17, angular damping 2.9/s. |
| Contact | Center distance ≤ 25. Project approach velocity onto the contact normal and both pendulums’ tangents. Impulse multiplier 1.45. Ring if approaching faster than 10 units/s and more than 0.16 s since the previous ring of that bell. The touching latch resets after separation. |
| Update | Fixed step 1/180 s, velocity before position. Preserve the update order and bell array order in physics.js. requestAnimationFrame draws the latest state. The reference caps each frame contribution to 0.07 s and clears accumulated time when visibility changes. |
| Thumb input | A drag starts after 3 CSS pixels. Displacement is relative to the touch-down point. Full travel is the pad's inner width minus 46 CSS pixels. Pointer capture keeps the gesture alive outside the slider. The endpoint stays commanded after release. |
| Keyboard | Focus the slider. Hold Left or Right to change the target at 210 world units/s. A keyboard-friendly puzzle build can also offer an accessible endpoint and duration input using the same trajectory. |
| Chime | Web Audio, resumed on user interaction. The reference bell IDs C/E/G play 392, 493.88 and 587.33 Hz respectively (concert G4, B4, D5). Preserve the timbre and ID mapping for demo fidelity. If literal note-reading becomes part of a future game, align its labels and pitches in a versioned change. |
| Timbre | Three sine partials at frequency ratios 1, 2.71 and 4.13. Attack 8 ms, peak gains 0.14, 0.035 and 0.018. Decays 0.84, 0.38 and 0.19 s. Reference halo fades over 0.65 s. |

When swapping puzzles, feed a new starting state to the same step function. Rebuild the SVG hanger lines, pivots, bell groups, note labels and their accessible descriptions from the new anchors. In the original demo, those decorations and labels are tied to the original layout. A right-edge start must also initialize the visible thumb and slider accessibility value to 100%.

## A puzzle attempt

1. Reset trolley, target, angular positions, velocities, contact flags, timestamps and score to the puzzle's starting state. Clear the old ball trail. Begin timing at the first qualifying drag.
2. A move is one continuous slide in one direction, followed by coasting. Release holds the last commanded position. A new drag or a reversal of more than four world units from the furthest command ends the old move. Tiny direction jitter is allowed. In puzzle mode offer Retry from the specified rest state; free play can continue from the current state.
3. Listen to `step` collision callbacks. Record only the **first qualifying strike on each distinct bell** for score. Further contacts with the same bell may sound. For each new bell, compare its ID and the required travel direction with the next goal entry. A wrong first-time note or a required direction mismatch makes the current attempt a miss. A prefix match completes immediately at its last required strike. Later contacts cannot undo it.
4. Direction is the bob's horizontal displacement over the impact tick relative to the swipe direction. “Out” is with the swipe; “back” is against it. Capture the bob x coordinate before stepping and compare it with the x coordinate at the callback. Leftward swipes invert the screen direction. Medium always requires an outward first hit and a return second hit. In Easy and Hard, the travel field is “either”; a different physically achieved route with the correct note order is valid.
5. Allow six seconds of simulation time per attempt in puzzle mode, including the swipe. The provided solutions finish by five seconds. The supplied replay tool also screens reference recipes for keeping the bob horizontally in frame through the winning hit. This is a level-design check; players can still earn an otherwise legitimate win after the bob briefly leaves the viewport.

## Data and reproducibility

`puzzles/towers.json` is the machine-readable source. Array order in `anchors` binds left/middle/right to C/E/G. `startPct` and `solution.endPct` are **absolute** positions, from 0 at the left tick to 100 at the right tick. A move from 100 to 25 travels 75% of the track leftward. `solution.ms` covers the moving portion of the gesture. Keep commanding the endpoint for the rest of the replay. Each `solution.trace` entry includes the first-hit note, measured direction and one-based tick since the move started. Divide tick by 180 to get seconds. Each `exampleMiss` is a tested unsuccessful swipe on the same board. Player-facing hints can show distance first, then duration, and finally a ghost demonstration.

`tools/replay.mjs` drives the actual physics module. Its nominal recipe is an even swipe sampled at 60 Hz and held between input samples. Trial variants use 30 and 120 Hz **input** samples; physics stays at 180 Hz. The eight combinations vary the endpoint by ±2 percentage points, clamped to the rail, and swipe duration by ±7%. A ninth variant uses the nominal endpoint and duration with smoothstep easing (3u² − 2u³). Every shipped level passes all nine and its nominal replay. These are discrete tests of timing tolerance. Human hands and device event delivery can vary further.

Run `npm test` for structural checks, exact nominal hit traces, variants, distinct goals/layouts and known misses. Run `npm run generate` to regenerate the bank with its fixed seed. `puzzles/field-guide.csv` is a human-readable solution index exported from the JSON. Refresh it with `node tools/field-guide.mjs` after regenerating. Difficulty tiers describe the challenge structure. Playtest them on phones before assigning a final unlock curve.

## Multiplayer implementation detail

Keep the shared simulation independent of animation, networking and audio. The local player gets immediate feedback; the room authority gets tick-indexed target changes in deterministic order and checks the corresponding collisions. Keep elapsed time, move boundaries and resets explicit in a replay. Use a common start tick for a duel and resynchronize clients after interruptions. Store the physics and puzzle-pack versions with any shared result. The desktop browser demo proves the gesture. Multiplayer latency, matchmaking and real-device calibration are separate implementation and testing work.

## Recorded validation for this edition

| Measure | Result |
|---|---|
| Puzzle IDs and distinct layout/goal combinations | 600 |
| Unique tower geometries | 599. E001 and M001 intentionally share the original tower. |
| Direction of reference swipe | 360 rightward, 240 leftward |
| Passing simulated winning attempts | 6,000, including 600 nominal attempts |
| Confirmed example misses | 600, one per puzzle |
| Hard level example H001 | Start at 100%, slide left to 15% in 0.90 s. G at 0.58 s, E at 0.92 s, C at 1.69 s. |
| Original tower E001 | Start at 0%, slide to 100% in 0.50 s. E at 0.78 s, G at 1.32 s. |
| Original tower M001 | Start at 0%, slide to 100% in 1.10 s. G at 1.60 s, E at 2.78 s. |

All times in the last three rows are measured from the start of the swipe. The same physics engine generated the bank and replays it in the verifier. This edition has simulation coverage across all levels. Physical-phone playtesting of the full bank is still outstanding.
