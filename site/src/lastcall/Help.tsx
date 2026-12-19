import { Link } from 'wouter';
import { BEATS, BEAT_MS, GRACE_MS, MATCH_MS } from '../../../shared/lastcall.ts';
import { PageNav } from './bits.tsx';

export function HelpPage() {
  return (
    <div className="lc-page">
      <PageNav />
      <h1>How Last Call works</h1>
      <ul className="lc-rules">
        <li>Each board stays for {BEAT_MS / 1000} seconds. Then the left tile leaves and the next one slides in. There are {BEATS} boards in a {MATCH_MS / 60_000}-minute run.</li>
        <li>Play as many 3- to 5-letter words as you can on each board. Tap Add word or press Enter after each one. The tiles are available again for your next word.</li>
        <li>Each word scores a point per letter, plus 2 if it uses the leaving tile. Use each tile once per word and each word once per run.</li>
        <li>Wrong words cost nothing. Edit the spelling and try again. If you’ve typed at least two available letters when the board changes, you get {GRACE_MS / 1000} more second to finish that word.</li>
        <li>In Live Versus, you get the same boards as your friend. Each player’s words appear after the board ends. The first valid word earns +1 unless you both played within a tenth of a second.</li>
      </ul>
      <p>Last Call uses a built-in English word list.</p>
      <p className="lc-quiet">The Daily is the same for everyone and changes at midnight UTC. Your results stay on this device.</p>
      <p>
        <Link href="/learn">Try the two-letter rehearsal</Link>
      </p>
    </div>
  );
}
