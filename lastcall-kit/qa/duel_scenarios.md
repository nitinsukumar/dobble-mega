# Golden live-match scenarios

Implement these as tests against the real match reducer and socket server. These are expected outcomes for the game Claude will build. The shipped Python validator exercises the content and scoring fixtures. Each row below is an independent scenario. Times are server receipt times in integer ms from match start. Beat 0 is HSTAR, beat 1 is STARE. Both players begin with zero unless stated. Settle beat 0 at 4250 and beat 14 at 60250. “A 5, B 6” means settled beat points including speed.

| Scenario | Inputs | Observable result |
|---|---|---|
| Fast versus valuable | A sends STAR at 1500. B sends RASH at 1800. | First show A locked. At settlement show A 5, B 6. |
| Same word | A sends RASH at 1500, B sends RASH at 1601. | Both accepted. A 7, B 6. |
| Tie boundary | A sends RASH at 1500, B sends RASH at 1600. | A 6, B 6. Exactly 100 ms awards neither a speed point. |
| Solo scorer | A sends STAR at 3999. B misses. | A 5, B 0. |
| Neither scores | No accepted submits. | A 0, B 0. |
| Correction | A sends STARE at 2900 on HSTAR and corrects to TRASH at 3800. | Reject the first, score the second. A 8, B 0. |
| Idempotency | A sends RASH with attempt ID a1 at 1400. The same request is retried at 1800. A then sends TRASH with a new ID. | Return the original acceptance on retry. Reject the new attempt as locked. A 7, B 0. |
| Grace at the bell | A's latest beat-0 draft is RA at 3950. A sends beat-0 RASH at 4000. | Accept on HSTAR. Beat 1 stays unlocked. A 7, B 0 on beat 0. |
| Last legal millisecond | A's latest old prefix is TR at 3999. A sends old-beat TRASH at 4249. B sent old-beat RASH at 3990. | Both accepted. B is faster. A 7, B 7. |
| End of grace | Same TR prefix. A sends old-beat TRASH at 4250. | Reject. No old points, no new-beat word recorded. |
| No backdating | First RA draft reaches the server at 4000 tagged for beat 0. Old-beat RASH arrives at 4040. | Reject both as old-beat activity. |
| Stale prefix | Old draft RA at 3800, then R at 3970, then old RASH at 4010. | Reject. Latest draft had one letter. |
| Feasibility | Old draft AA at 3990, then old RASH at 4020. | No old grace for AA on HSTAR. |
| Prefix switch | Old draft TR at 3990, then old RASH at 4020. | Reject. RASH does not extend TR. |
| New beat wins focus | A has old draft RA at 3980. A explicitly starts beat-1 draft ST at 4020, then tries old RASH at 4050. | Reject the old submit. A may still play STARE on beat 1. |
| Per-player history | A scored STAR on beat 0. On beat 1 A tries STAR, B tries STAR, A then tries STARE. | Reject only A's repeated STAR. Accept B's STAR and A's STARE. |
| Reconnect | A scores RASH at 1000, refreshes and rejoins at 2000. | Snapshot shows beat 0 locked for A. B sees the lock and gets the word only at settlement. Retrying cannot add points. |
| Match identity | A rematch begins. A late submit references the previous match ID. | Ignore or reject stale match. Both new scores and used-word sets remain unchanged. |
| Final grace | Set the final board to HSTAR in an engine fixture. Old prefix RA at 59990, RASH at 60249. B misses. | Accept, finalize at 60250, include A's 7 and issue one final result. |
| Complete timed match | In a 15-beat engine fixture only A's STAR at 1000 and B's RASH at 1300 on beat 0 score, then everyone misses. | Final totals A 5, B 6, B wins. Equal totals yield a draw. |
