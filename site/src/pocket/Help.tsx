import { useState } from 'react';
import { Link } from 'wouter';
import { isMuted, setMuted } from '../../../web/src/sound.ts';

export function HelpPage() {
  const [muted, setM] = useState(isMuted());
  return (
    <div className="pl-page pl-help">
      <h1 className="pl-h1">How to play</h1>

      <h2>The rules</h2>
      <ul>
        <li>You get three four-letter words and one spare letter in your pocket.</li>
        <li>Tap any tile to put your pocket letter there. The letter it replaces goes into your pocket.</li>
        <li>The new word has to be a real word from the play dictionary, and it has to be different from before.</li>
        <li>Make all three words fit the theme. The order, and what is left in your pocket, do not matter.</li>
      </ul>
      <p>
        <Link href="/learn" className="pl-btn">
          Replay tutorial
        </Link>
      </p>

      <h2>The play dictionary</h2>
      <p>
        Words come from a fixed list of about 2,000 common four-letter words; if a real word is missing, report it from the result screen.
        A tap that does not make a listed word shakes the tile and tells you why.
      </p>

      <h2>The path</h2>
      <p>
        Every puzzle is open from the start, 600 in all, laid out as a path: Easy, then Medium, then Hard. Tap any numbered stop to play it, or press Continue to
        pick up at the next one you have not solved. A ✓ means solved, a ★ means perfect (no undo or hint, and as few swaps as it can be done in), and ◐ is a board
        you have started. When you solve one, the next puzzle is one tap away. You can replay any board whenever you like; a replay never changes what you have solved.
      </p>
      <p>Your progress lives in this browser. Clear the site's storage, or switch device, and the path starts over.</p>

      <h2>Check marks</h2>
      <p>A row that already fits the theme shows a ✓. It stays playable: you can swap it again if that gets you home.</p>

      <h2>Hints and undo</h2>
      <p>Undo and hints cost you: a solve that used either is marked as assisted, and it does not count as a clean best.</p>

      <h2>Duels</h2>
      <p>Challenge a friend to three boards. On each, you both bid how many swaps you need. The lower bid must then prove it within 30 seconds and in at most that many swaps; equal bids race on their own copies of the board. Most points after three boards wins.</p>

      <h2>Sound</h2>
      <p>
        <button type="button" className="pl-btn" aria-pressed={muted} onClick={() => { setMuted(!muted); setM(!muted); }}>
          Sound and vibration: {muted ? 'off' : 'on'}
        </button>
      </p>
    </div>
  );
}
