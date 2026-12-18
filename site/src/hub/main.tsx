import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { useSession } from '../../../web/src/api.ts';
import { SignInDialog, Who } from '../SignIn.tsx';
import { caseApi, type EpisodeSummary } from '../case/api.ts';
import '../site.css';
import './hub.css';

function GlintArt() {
  return (
    <svg viewBox="0 0 200 140" aria-hidden="true" className="tile-art">
      <circle cx="82" cy="76" r="50" fill="#fffdf6" />
      <circle cx="122" cy="62" r="50" fill="#fffdf6" stroke="#1d2466" strokeWidth="5" />
      <path d="M100 60 106 42 112 60 130 66 112 72 106 90 100 72 82 66Z" fill="#ffc83a" />
      <circle cx="64" cy="70" r="8" fill="#5ee6b0" />
      <rect x="66" y="92" width="16" height="16" rx="4" fill="#ff7a8a" transform="rotate(18 74 100)" />
      <circle cx="146" cy="44" r="7" fill="#6cc4ff" />
      <path d="M138 84 150 84 144 96Z" fill="#c98bff" />
    </svg>
  );
}

function CaseArt() {
  return (
    <svg viewBox="0 0 200 140" aria-hidden="true" className="tile-art">
      <rect x="34" y="26" width="132" height="96" rx="4" fill="#cfd5c9" />
      <rect x="40" y="20" width="132" height="96" rx="4" fill="#e9ece4" />
      <g fill="#1f2628" opacity="0.75">
        <rect x="54" y="36" width="70" height="5" rx="2" />
        <rect x="54" y="50" width="100" height="4" rx="2" />
        <rect x="54" y="60" width="92" height="4" rx="2" />
        <rect x="54" y="70" width="98" height="4" rx="2" />
        <rect x="54" y="80" width="60" height="4" rx="2" />
      </g>
      <rect x="92" y="58" width="58" height="9" rx="2" fill="#f2b84b" opacity="0.85" />
      <g transform="rotate(-9 120 98)">
        <rect x="88" y="84" width="74" height="28" rx="3" fill="none" stroke="#c9412f" strokeWidth="3.5" />
        <text x="125" y="104" textAnchor="middle" fontFamily="'Courier Prime', ui-monospace, monospace" fontWeight="700" fontSize="15" fill="#c9412f">
          CLOSED?
        </text>
      </g>
    </svg>
  );
}

function caseStatus(e: EpisodeSummary | undefined): string {
  if (!e) return 'Episode 1 is open.';
  const p = e.progress;
  if (p.solved) return `You closed “${e.title}”.`;
  if (p.done === 0 && !p.current) return `New: “${e.title}”.`;
  const ch = Math.min(p.done + 1, e.chapters.length);
  if (e.chapters[ch - 1]?.soon) return `“${e.title}”: chapter ${ch} is on its way.`;
  return `“${e.title}”, chapter ${ch} of ${e.chapters.length}.`;
}

function Hub() {
  const session = useSession();
  const [signIn, setSignIn] = useState(false);
  const [episodes, setEpisodes] = useState<EpisodeSummary[] | null>(null);

  useEffect(() => {
    if (!session) return setEpisodes(null);
    caseApi.episodes().then(setEpisodes).catch(() => setEpisodes(null));
  }, [session]);

  return (
    <div className="hub">
      <header className="hub-top">
        <a href="/" className="hub-mark">
          nitinsugu<span>.io</span>
        </a>
        <Who onSignIn={() => setSignIn(true)} />
      </header>

      <main className="hub-main">
        <h1>Two games, for a few friends.</h1>
        <p className="hub-lede">One sign-in works for both. Your scores and saved cases follow you to any phone.</p>

        <div className="tiles">
          <a className="tile tile-glint" href="/glint/">
            <GlintArt />
            <div className="tile-text">
              <h2>Glint</h2>
              <p>Two cards, one shared symbol. Spot it first. Play solo, against bots, or in a room with friends.</p>
              <span className="tile-go">Play Glint</span>
            </div>
          </a>
          <a className="tile tile-case" href="/case/">
            <CaseArt />
            <div className="tile-text">
              <h2>Case Closed?</h2>
              <p>The police have written up the case. Tap the line they got wrong, and prove what really happened.</p>
              <p className="tile-status">{session ? caseStatus(episodes?.[0]) : 'Episode 1: The Eighth Place.'}</p>
              <span className="tile-go">Open the file</span>
            </div>
          </a>
        </div>
      </main>

      <footer className="hub-foot">Private. Only people on the list can sign in.</footer>
      {signIn && <SignInDialog onClose={() => setSignIn(false)} />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Hub />);
