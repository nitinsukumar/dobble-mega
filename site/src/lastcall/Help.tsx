import { Link } from 'wouter';
import { Wordmark } from './bits.tsx';

export function HelpPage() {
  return (
    <div className="lc-page">
      <Link href="/" className="lc-home-link">
        <Wordmark small />
      </Link>
      <h1>How Last Call works</h1>
      <ul className="lc-rules">
        <li>Five letters sit on a rail. Every 4 seconds the left one leaves and the next letter slides in from the right. A run is 15 letters, one minute.</li>
        <li>Make one word of 3 to 5 letters from the rail before each letter leaves. Any order. Each tile once; two of the same letter let you use it twice.</li>
        <li>A word scores one point per letter, plus 2 if it uses the leaving letter. That’s a rescue.</li>
        <li>You can’t repeat a word within a run. Wrong words cost nothing: fix it and try again until the letter leaves.</li>
        <li>Typing when the letter leaves? If you’d already started a word on that board, you get a quarter of a second to finish it.</li>
        <li>Live Versus: you and a friend get the same rail. You see when they lock in, and their word once the letter has gone. The first to score on a letter gets +1, unless you were within a tenth of a second of each other.</li>
      </ul>
      <p>Last Call uses a built-in English word list.</p>
      <p className="lc-quiet">The Daily is the same for everyone and changes at midnight UTC. Your results stay on this device.</p>
      <p>
        <Link href="/learn">Try the two-letter rehearsal</Link>
      </p>
    </div>
  );
}
