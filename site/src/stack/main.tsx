import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { useSession } from '../../../web/src/api.ts';
import { LEVEL, LEVELS, type Level } from '../../../shared/stack/game.ts';
import type { ClientMsg } from '../../../shared/stack/proto.ts';
import { CODE_LENGTH, NAME_MAX, normalizeCode } from '../../../shared/lastcall-proto.ts';
import { GameHubLink } from '../GameHubLink.tsx';
import { HighScoresLink } from '../HighScoresLink.tsx';
import { enableOffline } from '../offline.ts';
import { SignInDialog } from '../SignIn.tsx';
import { Levels } from './bits.tsx';
import { Room } from './Room.tsx';
import { Solo } from './Solo.tsx';
import { Table } from './Table.tsx';
import { isMuted, setMuted, unlock } from './sound.ts';
import { loadDone, loadLevel, loadLog, loadName, loadSeat, loadShapes, saveLevel, saveName, saveShapes } from './store.ts';
import '../site.css';
import './stack.css';

const invited = () => (location.pathname.includes('/r/') ? normalizeCode(location.pathname) : null);

type Page = { at: 'home' } | { at: 'solo'; level: Level } | { at: 'two' } | { at: 'table' } | { at: 'room'; hello: ClientMsg };

const firstPage = (): Page => {
  const code = invited();
  const token = code && loadSeat(code);
  if (code && token) return { at: 'room', hello: { t: 'resume', code, token } };
  return code ? { at: 'two' } : { at: 'home' };
};

function App() {
  const session = useSession();
  const [page, setPage] = useState<Page>(firstPage);
  const [level, setLevelState] = useState(loadLevel);
  const [muted, setMutedState] = useState(isMuted);
  const [shapes, setShapes] = useState(loadShapes);
  const [signIn, setSignIn] = useState(false);
  const [name, setName] = useState(() => loadName() || session?.user.name.slice(0, NAME_MAX) || '');
  const [code, setCode] = useState(() => invited() ?? '');
  const [problem, setProblem] = useState('');

  // In braces: since Chrome 150 scrollTo returns a promise, and React would try to call it.
  useEffect(() => { window.scrollTo(0, 0); }, [page.at]);

  const setLevel = (l: Level) => {
    setLevelState(l);
    saveLevel(l);
  };
  const go = (p: Page) => {
    unlock();
    setPage(p);
  };
  const home = () => {
    history.replaceState(null, '', '/stack/');
    setCode('');
    setProblem('');
    setPage({ at: 'home' });
  };
  const enter = (hello: ClientMsg) => {
    saveName(name.trim());
    go({ at: 'room', hello });
  };
  const join = (e: FormEvent) => {
    e.preventDefault();
    const c = normalizeCode(code);
    if (!c) return setProblem(`Codes are ${CODE_LENGTH} letters.`);
    enter({ t: 'join', code: c, name });
  };

  if (page.at === 'solo') return <Solo level={page.level} onQuit={home} />;
  if (page.at === 'table') return <Table level={level} onQuit={home} />;
  if (page.at === 'room') return <Room hello={page.hello} onLeave={home} />;

  const top = (
    <header className="cs-top">
      <GameHubLink />
      <HighScoresLink game="stack" />
      <button
        className="cs-quiet"
        aria-pressed={!muted}
        onClick={() => {
          setMuted(!muted);
          setMutedState(!muted);
        }}
      >
        {muted ? 'Sound off' : 'Sound on'}
      </button>
    </header>
  );

  if (page.at === 'two') {
    const asked = !!invited();
    return (
      <main className="cs-card">
        {top}
        <h1>Two players</h1>
        <p className="cs-lede">You both get the same board. The first to sort it wins.</p>
        {!asked && (
          <>
            <Levels value={level} onChange={setLevel} />
            <button className="cs-go" onClick={() => go({ at: 'table' })}>Race on this phone</button>
            <h2>On two phones</h2>
          </>
        )}
        <form className="cs-form" onSubmit={join}>
          <label>
            Your name
            <input value={name} maxLength={NAME_MAX} autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
          </label>
          {!asked && <button type="button" className="cs-go" onClick={() => enter({ t: 'create', name, level })}>Make a room</button>}
          <label>
            Got a code?
            <input
              value={code}
              maxLength={80}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={!!problem}
              onChange={(e) => {
                setCode(e.target.value);
                setProblem('');
              }}
            />
          </label>
          {problem && <p role="alert">{problem}</p>}
          <button className={asked ? 'cs-go' : 'cs-second'}>Join the room</button>
        </form>
        <button className="cs-link" onClick={home}>Back</button>
      </main>
    );
  }

  return (
    <main className="cs-card">
      {top}
      <h1>Color Stack</h1>
      <p className="cs-lede">Five rows of mixed-up hoops. Move them until every colour has a post to itself. There’s no timer.</p>
      <div className="cs-pick">
        {LEVELS.map((l) => {
          const n = loadDone(l) + 1;
          return (
            <button key={l} className="cs-go" onClick={() => go({ at: 'solo', level: l })}>
              {LEVEL[l].name}
              <small>{LEVEL[l].colours} colours, {LEVEL[l].spare} empty posts</small>
              <em>{loadLog(l, n).length ? `Carry on with board ${n}` : `Board ${n}`}</em>
            </button>
          );
        })}
      </div>
      <button className="cs-second" onClick={() => setPage({ at: 'two' })}>Two players</button>
      <section>
        <h2>How it works</h2>
        <ul className="cs-rules">
          <li>Tap a post to lift its top hoop, then tap where it should go.</li>
          <li>Hoops go on the same colour, or on an empty post.</li>
          <li>Matching hoops underneath follow by themselves.</li>
        </ul>
        <label className="cs-check">
          <input
            type="checkbox"
            checked={shapes}
            onChange={(e) => {
              setShapes(e.target.checked);
              saveShapes(e.target.checked);
            }}
          />
          Put a shape on each colour
        </label>
      </section>
      {!session && (
        <p className="cs-note">
          <button className="cs-link" onClick={() => setSignIn(true)}>Sign in</button> to put your boards on the High scores page.
        </p>
      )}
      {signIn && <SignInDialog onClose={() => setSignIn(false)} />}
    </main>
  );
}

enableOffline();
createRoot(document.getElementById('root')!).render(<App />);
