import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/rozha-one/400.css';
import { useSession } from '../../../web/src/api.ts';
import { CHALLENGES, CHALLENGE_NAME, WRONG_COSTS, type Challenge } from '../../../shared/badly/game.ts';
import type { ClientMsg } from '../../../shared/badly/proto.ts';
import { CODE_LENGTH, NAME_MAX, normalizeCode } from '../../../shared/lastcall-proto.ts';
import { GameHubLink } from '../GameHubLink.tsx';
import { HighScoresLink } from '../HighScoresLink.tsx';
import { enableOffline } from '../offline.ts';
import { SignInDialog } from '../SignIn.tsx';
import { Languages } from './Languages.tsx';
import { Room } from './Room.tsx';
import { Solo, type SoloResult } from './Solo.tsx';
import { isMuted, setMuted, unlock } from './sound.ts';
import { loadBest, loadLangs, loadName, loadSeat, saveLangs, saveName } from './store.ts';
import '../site.css';
import './badly.css';

const invited = () => (location.pathname.includes('/r/') ? normalizeCode(location.pathname) : null);

type Page = { at: 'home' } | { at: 'solo'; n: number; challenge: Challenge } | { at: 'over'; result: SoloResult } | { at: 'friends' } | { at: 'room'; hello: ClientMsg };

const firstPage = (): Page => {
  const code = invited();
  const token = code && loadSeat(code);
  if (code && token) return { at: 'room', hello: { t: 'resume', code, token } };
  return code ? { at: 'friends' } : { at: 'home' };
};

function App() {
  const session = useSession();
  const [page, setPage] = useState<Page>(firstPage);
  const [langs, setLangs] = useState(loadLangs);
  const [muted, setMutedState] = useState(isMuted);
  const [signIn, setSignIn] = useState(false);
  const [name, setName] = useState(() => loadName() || session?.user.name.slice(0, NAME_MAX) || '');
  const [code, setCode] = useState(() => invited() ?? '');
  const [problem, setProblem] = useState('');
  const main = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (page.at === 'over') main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [page.at]);

  const play = (challenge: Challenge) => {
    unlock();
    setPage({ at: 'solo', n: Date.now(), challenge });
  };
  const home = () => {
    history.replaceState(null, '', '/badly/');
    setCode('');
    setProblem('');
    setPage({ at: 'home' });
  };
  const enter = (hello: ClientMsg) => {
    unlock();
    saveName(name.trim());
    setPage({ at: 'room', hello });
  };
  const join = (e: FormEvent) => {
    e.preventDefault();
    const c = normalizeCode(code);
    if (!c) return setProblem(`Codes are ${CODE_LENGTH} letters.`);
    enter({ t: 'join', code: c, name });
  };

  if (page.at === 'solo') return <Solo key={page.n} challenge={page.challenge} langs={langs} onOver={(result) => setPage({ at: 'over', result })} onQuit={home} />;
  if (page.at === 'room') return <Room hello={page.hello} onLeave={home} />;

  const top = (
    <header className="bp-top">
      <GameHubLink />
      <HighScoresLink game="badly" />
      <button
        className="bp-quiet"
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

  if (page.at === 'friends') {
    return (
      <main className="bp-card">
        {top}
        <h1>With friends</h1>
        <form className="bp-form" onSubmit={join}>
          <label>
            Your name
            <input value={name} maxLength={NAME_MAX} autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Room code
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
          <button className={code ? 'bp-go' : 'bp-second'}>Join the room</button>
        </form>
        <button className={code ? 'bp-second' : 'bp-go'} onClick={() => enter({ t: 'create', name, langs })}>Make a new room</button>
        <button className="bp-link" onClick={home}>Back</button>
      </main>
    );
  }

  const result = page.at === 'over' ? page.result : null;
  const best = result ? loadBest(result.challenge) : 0;
  const lengths = result ? [result.challenge, ...CHALLENGES.filter((c) => c !== result.challenge)] : CHALLENGES;
  return (
    <main className="bp-card">
      {top}
      {result ? (
        <div className="bp-end" role="status">
          <h1>{result.record ? 'New best' : 'The end'}</h1>
          <p className="bp-total">{result.run.score}</p>
          <p className="bp-lede">{result.run.score === 1 ? 'film' : 'films'} in {CHALLENGE_NAME[result.challenge]}</p>
          {!result.record && best > 0 && <p className="bp-lede">Your best is {best}.</p>}
        </div>
      ) : (
        <>
          <h1>Badly Put</h1>
          <p className="bp-lede">Guess the film from a terrible description. How many can you get before the clock runs out?</p>
        </>
      )}
      <div className="bp-actions">
        <div className="bp-lengths">
          {lengths.map((c, i) => (
            <button key={c} ref={i === 0 ? main : undefined} className={result && i > 0 ? 'bp-second' : 'bp-go'} onClick={() => play(c)}>
              {result && i === 0 ? 'Go again' : CHALLENGE_NAME[c]}
              <small>{loadBest(c) > 0 ? `Best: ${loadBest(c)}` : 'No best yet'}</small>
            </button>
          ))}
        </div>
        <button className="bp-second" onClick={() => setPage({ at: 'friends' })}>Play with friends</button>
      </div>
      <Languages
        value={langs}
        onChange={(l) => {
          setLangs(l);
          saveLangs(l);
        }}
      />
      {result ? (
        result.run.missed.length > 0 && (
          <section>
            <h2>The ones you missed</h2>
            <ul className="bp-missed">
              {result.run.missed.map((f) => (
                <li key={f.id}>
                  <strong>{f.title}</strong> <small>{f.year}</small>
                  <p>{f.clues[0]}</p>
                </li>
              ))}
            </ul>
          </section>
        )
      ) : (
        <p className="bp-note">Stuck? Ask for another clue. A wrong guess costs {WRONG_COSTS} seconds.</p>
      )}
      {!session && (
        <p className="bp-note">
          <button className="bp-link" onClick={() => setSignIn(true)}>Sign in</button> to put your score on the board.
        </p>
      )}
      {signIn && <SignInDialog onClose={() => setSignIn(false)} />}
    </main>
  );
}

enableOffline();
createRoot(document.getElementById('root')!).render(<App />);
