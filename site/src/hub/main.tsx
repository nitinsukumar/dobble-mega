import { enableOffline } from '../offline.ts';
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { useSession } from '../../../web/src/api.ts';
import { HighScoresLink } from '../HighScoresLink.tsx';
import { letIn } from '../innings/pass.ts';
import { syncBests } from '../scores/phone.ts';
import { SignInDialog, Who } from '../SignIn.tsx';
import { caseApi, type EpisodeSummary } from '../case/api.ts';
import '@fontsource-variable/roboto-slab';
import '@fontsource/rozha-one/400.css';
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

function ExcuseArt() {
  const people: [number, number, number, string][] = [[42, 44, 20, '#b4641c'], [150, 38, -35, '#c2408f'], [58, 92, 60, '#23705a'], [152, 94, 10, '#4a4fa3']];
  return (
    <svg viewBox="0 0 200 140" aria-hidden="true" className="tile-art">
      <rect width="200" height="140" fill="#d5ddd6" />
      <rect width="200" height="16" fill="#ffc93c" />
      <rect y="124" width="200" height="16" fill="#ffc93c" />
      <rect x="112" width="40" height="16" fill="#2f9e60" />
      <path d="M96 78C98 52 126 52 131 22" fill="none" stroke="#17404c" strokeWidth="3" strokeDasharray="2 7" strokeLinecap="round" />
      {people.map(([x, y, a, c]) => (
        <g key={c} transform={`translate(${x} ${y}) rotate(${a})`}>
          <ellipse rx="16" ry="10" fill={c} />
          <circle r="7.5" fill="#33231c" />
        </g>
      ))}
      <g transform="translate(96 92)">
        <ellipse rx="17" ry="11" fill="#e4352b" stroke="#fff" strokeWidth="4" />
        <circle r="8" fill="#33231c" />
      </g>
    </svg>
  );
}

function BadlyArt() {
  return (
    <svg viewBox="0 0 200 140" aria-hidden="true" className="tile-art">
      <rect x="18" y="12" width="164" height="104" rx="3" fill="#e4e8e3" />
      <path d="M100 12V116M18 64H182" stroke="#b3bab4" strokeWidth="2" />
      <path d="M100 64V22A42 42 0 0 1 136.4 85Z" fill="#b9c1ba" />
      <circle cx="100" cy="64" r="42" fill="none" stroke="#241419" strokeWidth="3" />
      <circle cx="100" cy="64" r="35" fill="none" stroke="#241419" strokeWidth="2" />
      <text x="100" y="82" textAnchor="middle" fontFamily="'Rozha One', Georgia, serif" fontSize="52" fill="#241419">3</text>
      <path d="M30 140a14 14 0 0 1 28 0M86 140a14 14 0 0 1 28 0M142 140a14 14 0 0 1 28 0" fill="#3a0d18" />
    </svg>
  );
}

function LoveAllArt() {
  return (
    <svg viewBox="0 0 200 140" aria-hidden="true" className="tile-art">
      <rect width="200" height="140" fill="#3f8a63" />
      <path d="M62 18H138L186 140H14Z" fill="#2c63b8" stroke="#fff" strokeWidth="3" />
      <path d="M52 44H148M100 44V92M33 92H167" stroke="#fff" strokeWidth="2.5" fill="none" />
      <path d="M36 50H164V67H36Z" fill="#12303f" fillOpacity="0.5" />
      <path d="M36 50H164" stroke="#fff" strokeWidth="4" />
      <path d="M60 128C70 60 96 34 122 34" fill="none" stroke="#fff" strokeWidth="3" strokeDasharray="1 8" strokeLinecap="round" />
      <ellipse cx="136" cy="112" rx="12" ry="5" fill="#12303f" fillOpacity="0.4" />
      <circle cx="136" cy="82" r="15" fill="#e6f23c" />
      <path d="M126 71c6 6 6 16 0 22M146 71c-6 6-6 16 0 22" fill="none" stroke="#fff" strokeWidth="2.5" />
    </svg>
  );
}

function StackArt() {
  const posts = [['#f5260f', '#f5260f', '#f5260f'], ['#ffc400', '#1f49ff'], ['#0ccf3a', '#ff3d9e', '#0ccf3a']];
  return (
    <svg viewBox="0 0 200 140" aria-hidden="true" className="tile-art">
      {posts.map((hoops, i) => {
        const x = 36 + i * 64;
        return (
          <g key={i}>
            <ellipse cx={x} cy="118" rx="31" ry="15" fill="#8b8f9c" />
            <ellipse cx={x} cy="114" rx="31" ry="15" fill="#e6e8ee" />
            <path d={`M${x} 114V26`} stroke="#d5d8e0" strokeWidth="9" strokeLinecap="round" />
            {hoops.map((c, j) => (
              <g key={j} fill="none">
                <ellipse cx={x} cy={102 - j * 19} rx="19" ry="10" stroke={c} strokeWidth="18" />
                <path d={`M${x} ${102 - j * 19}V${j === hoops.length - 1 ? 26 : 80 - j * 19}`} stroke="#d5d8e0" strokeWidth="9" strokeLinecap="round" />
                <path d={`M${x - 19} ${102 - j * 19}a19 10 0 0 0 38 0`} stroke={c} strokeWidth="18" />
                <path d={`M${x - 11} ${107 - j * 19}q9 5 19 1`} stroke="#fff" strokeOpacity="0.8" strokeWidth="3" strokeLinecap="round" />
              </g>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

function InningsArt() {
  return (
    <svg viewBox="0 0 200 140" aria-hidden="true" className="tile-art">
      <ellipse cx="100" cy="128" rx="86" ry="14" fill="#3f8f4a" />
      <path d="M84 128 92 104h16l8 24Z" fill="#d9c08c" />
      {[88, 100, 112].map((x) => <rect key={x} x={x - 3} y="52" width="6" height="66" rx="3" fill="#f4e3b8" />)}
      <path d="M86 50h13M101 50h13" stroke="#f4e3b8" strokeWidth="5" strokeLinecap="round" />
      <g transform="rotate(32 146 78)"><rect x="135" y="38" width="22" height="74" rx="8" fill="#e8c27a" /><rect x="142" y="12" width="8" height="30" rx="4" fill="#1b1b1b" /></g>
      <circle cx="54" cy="66" r="17" fill="#c22b2b" />
      <path d="M44 54q9 12 3 26M50 50q10 15 4 32" fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="3 3" />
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

const FILTERS = [
  ['all', 'All games'],
  ['word', 'Word games'],
  ['daily', 'Daily games'],
  ['versus', 'With friends'],
] as const;
type Filter = typeof FILTERS[number][0];

const GAMES: {
  id: string;
  name: string;
  Art: () => React.ReactNode;
  description: string;
  detail?: string;
  filters: Exclude<Filter, 'all'>[];
}[] = [
  { id: 'glint', name: 'Glint', Art: GlintArt, description: 'Spot the shared symbol on two cards.', detail: 'Solo, daily or with friends', filters: ['daily', 'versus'] },
  { id: 'case', name: 'Case Closed?', Art: CaseArt, description: 'Find the clue that breaks the police’s story.', filters: [] },
  { id: 'handoff', name: 'Word Handoff', Art: HandoffArt, description: 'Link two phrases, then carry your word forward.', detail: 'Three new puzzles daily', filters: ['word', 'daily', 'versus'] },
  { id: 'pocket', name: 'Pocket Letter', Art: PocketArt, description: 'Swap one letter at a time to fit the theme.', detail: '600 puzzles and live duels', filters: ['word', 'versus'] },
  { id: 'bellwether', name: 'Bellwether', Art: BellwetherArt, description: 'Swing a brass ball to ring three bells in order.', detail: '600 towers and live races', filters: ['daily', 'versus'] },
  { id: 'lastcall', name: 'Last Call', Art: LastCallArt, description: 'Make a word before the next letter leaves.', detail: 'Daily, practice and live versus', filters: ['word', 'daily', 'versus'] },
  { id: 'excuse', name: 'Excuse Me', Art: ExcuseArt, description: 'Cross the busy station without bumping anyone.', detail: 'Beat your best, or two on one phone', filters: ['versus'] },
  { id: 'badly', name: 'Badly Put', Art: BadlyArt, description: 'Guess the film from a terrible description.', detail: 'English, Hindi, Tamil and Malayalam', filters: ['versus'] },
  { id: 'loveall', name: 'Love All', Art: LoveAllArt, description: 'Tennis with one thumb, and real spin.', detail: 'Nine opponents, or one long rally', filters: [] },
  { id: 'stack', name: 'Color Stack', Art: StackArt, description: 'Sort the hoops by colour. No timer.', detail: 'Three levels, or race someone', filters: ['versus'] },
];

/** Private for now: only shown to the people the host has let in. */
const INNINGS: typeof GAMES[number] = { id: 'innings', name: 'The Long Innings', Art: InningsArt, description: 'A whole cricket career, one ball at a time.', detail: 'Careers, captaincy and famous matches', filters: [] };

function Hub() {
  const session = useSession();
  const [signIn, setSignIn] = useState(false);
  const [episodes, setEpisodes] = useState<EpisodeSummary[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [cricket, setCricket] = useState(false);
  const mine = cricket ? [...GAMES, INNINGS] : GAMES;
  const games = filter === 'all' ? mine : mine.filter((game) => game.filters.includes(filter));

  useEffect(() => {
    if (!session) { setCricket(false); return setEpisodes(null); }
    setCricket(letIn(session.user.id));
    fetch('/innings/api/about', { headers: { authorization: `Bearer ${session.token}` } }).then((r) => { if (r.status < 500) setCricket(r.ok); }, () => { /* no connection: what the phone remembers stands */ });
    void syncBests();
    caseApi.episodes().then(setEpisodes).catch(() => setEpisodes(null));
  }, [session]);

  return (
    <div className="hub">
      <header className="hub-top">
        <a href="/" className="hub-mark">
          Game <span>Hub</span>
        </a>
        <Who onSignIn={() => setSignIn(true)} />
      </header>

      <main className="hub-main">
        <div className="hub-heading">
          <div className="hub-title">
            <h1>{mine.length} games</h1>
            <HighScoresLink />
          </div>
          <div className="hub-filters" role="group" aria-label="Filter games">
            {FILTERS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>
            ))}
          </div>
        </div>
        <p className="hub-result" role="status">{games.length} of {mine.length} games shown</p>
        <ul className="tiles" aria-label="Games">
          {games.map(({ id, name, Art, description, detail }) => (
            <li key={id} className={`tile-${id}`}>
              <a className="tile" href={`/${id}/`} aria-labelledby={`game-${id}`}>
                <div className="tile-cover"><Art /></div>
                <div className="tile-text">
                  <h2 id={`game-${id}`}>{name}</h2>
                  <p>{description}</p>
                  <p className="tile-status">{id === 'case' ? (session ? caseStatus(episodes?.[0]) : 'Episode 1: The Eighth Place.') : detail}</p>
                </div>
              </a>
            </li>
          ))}
        </ul>
      </main>

      <footer className="hub-foot">Sign in with Google to keep your scores and play with friends.</footer>
      {signIn && <SignInDialog onClose={() => setSignIn(false)} />}
    </div>
  );
}

enableOffline();
createRoot(document.getElementById('root')!).render(<Hub />);
