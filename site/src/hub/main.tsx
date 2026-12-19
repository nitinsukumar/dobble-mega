import { enableOffline } from '../offline.ts';
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { useSession } from '../../../web/src/api.ts';
import { SignInDialog, Who } from '../SignIn.tsx';
import { caseApi, type EpisodeSummary } from '../case/api.ts';
import '@fontsource-variable/roboto-slab';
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

function BellwetherArt() {
  return (
    <svg viewBox="0 0 200 140" aria-hidden="true" className="tile-art">
      <rect x="0" y="0" width="200" height="140" rx="12" fill="#1d3a3c" />
      <path d="M52 30h96" stroke="#d8af73" strokeWidth="5" />
      <rect x="86" y="24" width="22" height="12" rx="4" fill="#85cbb0" />
      <path d="M97 36 136 96" stroke="#f3dbac" strokeWidth="2" />
      <circle cx="136" cy="96" r="10" fill="#efc782" stroke="#fff2c4" strokeWidth="1.5" />
      <path d="M28 12V70M100 12V58M168 12V74" stroke="#768b7f" />
      {[[28, 70], [100, 58], [168, 74]].map(([x, y]) => (
        <path key={x} d={`M${x - 13} ${y + 35}q5-4 5-11q0-8 8-8t8 8q0 7 5 11v2q-13 3-26 0z`} fill="#d8af73" stroke="#ffdb95" strokeWidth="1" />
      ))}
    </svg>
  );
}

function HandoffArt() {
  return (
    <svg viewBox="0 0 200 140" aria-hidden="true" className="tile-art">
      <rect x="18" y="30" width="72" height="30" rx="5" fill="#18233b" />
      <text x="54" y="51" textAnchor="middle" fontFamily="'Roboto Slab Variable', Georgia, serif" fontWeight="800" fontSize="15" fill="#fff">LINK</text>
      <rect x="104" y="30" width="78" height="30" rx="5" fill="#ffe253" stroke="#18233b" strokeWidth="3" />
      <text x="143" y="51" textAnchor="middle" fontFamily="'Roboto Slab Variable', Georgia, serif" fontWeight="800" fontSize="15" fill="#18233b">?</text>
      <path d="M143 64v18a8 8 0 0 1-8 8H68" fill="none" stroke="#18233b" strokeWidth="4" strokeLinecap="round" />
      <path d="m76 82-9 8 9 8" fill="none" stroke="#18233b" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="18" y="98" width="72" height="30" rx="5" fill="#fcfcfa" stroke="#18233b" strokeWidth="3" />
      <rect x="104" y="98" width="78" height="30" rx="5" fill="#fcfcfa" stroke="#18233b" strokeWidth="3" strokeDasharray="6 5" />
    </svg>
  );
}

function LastCallArt() {
  const letters = 'HSTAR';
  const font = "'Roboto Slab Variable', Georgia, serif";
  return (
    <svg viewBox="0 0 200 140" aria-hidden="true" className="tile-art">
      {[...letters].map((ch, i) => (
        <g key={i}>
          <rect x={8 + i * 32} y={44} width="27" height="32" rx="5" fill={i === 0 ? '#c2361b' : '#fbf4e6'} stroke={i === 0 ? '#c2361b' : '#231a12'} strokeWidth="2.5" />
          <text x={21.5 + i * 32} y={66.5} textAnchor="middle" fontFamily={font} fontWeight="800" fontSize="17" fill={i === 0 ? '#fff' : '#231a12'}>
            {ch}
          </text>
        </g>
      ))}
      <rect x={170} y={54} width="18" height="21" rx="4" fill="none" stroke="#231a12" strokeWidth="2" strokeDasharray="4 3" />
      <text x={179} y={69} textAnchor="middle" fontFamily={font} fontWeight="800" fontSize="11" fill="#231a12">E</text>
      <path d="M22 92h-12m0 0 5-4m-5 4 5 4" fill="none" stroke="#c2361b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PocketArt() {
  const rows = ['FAKE', 'LOAN', 'BUGS'];
  const font = "'Unbounded Variable', 'Unbounded', system-ui, sans-serif";
  return (
    <svg viewBox="0 0 200 140" aria-hidden="true" className="tile-art">
      {rows.map((w, r) =>
        [...w].map((ch, c) => {
          const hot = r === 0 && c === 0;
          return (
            <g key={`${r}${c}`}>
              <rect x={39 + c * 32} y={4 + r * 32} width="26" height="26" rx="6" fill={hot ? '#e2572b' : '#fffdf7'} stroke="#231f1a" strokeWidth="2.5" />
              <text x={52 + c * 32} y={22.5 + r * 32} textAnchor="middle" fontFamily={font} fontWeight="600" fontSize="14" fill={hot ? '#fff' : '#231f1a'}>
                {ch}
              </text>
            </g>
          );
        }),
      )}
      <path d="M42 6C22 30 30 84 66 104" fill="none" stroke="#e2572b" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="1 6" />
      <rect x="68" y="100" width="64" height="38" rx="9" fill="#fffdf7" stroke="#e2572b" strokeWidth="3.5" strokeDasharray="7 5" />
      <text x="100" y="128" textAnchor="middle" fontFamily={font} fontWeight="700" fontSize="22" fill="#b3400f">
        C
      </text>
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
        <h1>Four games, for a few friends.</h1>
        <p className="hub-lede">One sign-in works for all of them. Your scores and saved cases follow you to any phone.</p>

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
          <a className="tile tile-handoff" href="/handoff/">
            <HandoffArt />
            <div className="tile-text">
              <h2>Word Handoff</h2>
              <p>Put one word between two clues to make two phrases. Your word starts the next row, so one wrong turn means going back.</p>
              <p className="tile-status">Three new puzzles every day.</p>
              <span className="tile-go">Play today’s puzzles</span>
            </div>
          </a>
          <a className="tile tile-pocket" href="/pocket/">
            <PocketArt />
            <div className="tile-text">
              <h2>Pocket Letter</h2>
              <p>Three words. One letter in your pocket. Make all three fit the theme.</p>
              <p className="tile-status">600 puzzles, all open. Play as many as you like · duel a friend.</p>
              <span className="tile-go">Play</span>
            </div>
          </a>
          <a className="tile tile-bellwether" href="/bellwether/">
            <BellwetherArt />
            <div className="tile-text">
              <h2>Bellwether</h2>
              <p>Slide a trolley with one thumb, let the brass ball swing, and ring three bells in the right order.</p>
              <p className="tile-status">600 towers · a daily · race a friend.</p>
              <span className="tile-go">Play</span>
            </div>
          </a>
          <a className="tile tile-lastcall" href="/lastcall/">
            <LastCallArt />
            <div className="tile-text">
              <h2>Last Call</h2>
              <p>Five letters on a moving rail. Make a word before the left one leaves, every four seconds, for a minute.</p>
              <p className="tile-status">A new Daily every day, practice runs, and live versus.</p>
              <span className="tile-go">Play</span>
            </div>
          </a>
        </div>
      </main>

      <footer className="hub-foot">Private. Only people on the list can sign in.</footer>
      {signIn && <SignInDialog onClose={() => setSignIn(false)} />}
    </div>
  );
}

enableOffline();
createRoot(document.getElementById('root')!).render(<Hub />);
