import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/figtree';
import { useSession } from '../../../web/src/api.ts';
import type { About } from '../../../shared/innings/library.ts';
import { SignInDialog } from '../SignIn.tsx';
import { GameHubLink } from '../GameHubLink.tsx';
import { Home } from './home.tsx';
import { FamousMatches } from './famous.tsx';
import { Library } from './library.tsx';
import { ask, letIn, Refused, setLetIn } from './load.ts';
import { Nets } from './nets.tsx';
import { Play } from './play.tsx';
import { MatchSetup } from './setup.tsx';
import { NewGame } from './new.tsx';
import { forget, getReady } from './ready.ts';
import { saves, type Save } from './saves.ts';
import type { View } from './view.ts';
import '../site.css';
import './innings.css';

const where = () => location.hash.slice(1).split('/').map(decodeURIComponent);
const go = (to: string) => { location.hash = to; };

/** Only people the host has let in get past here. */
function Gate({ children }: { children: React.ReactNode }) {
  const session = useSession();
  const [signIn, setSignIn] = useState(false);
  const id = session?.user.id ?? 0;
  const [about, setAbout] = useState<{ data: About | null; error: string; status: number }>({ data: null, error: '', status: 0 });
  // Only the server can say who's let in, so it's asked again whenever there's a way through after a while without.
  useEffect(() => {
    if (!id) return;
    let on = true;
    let asked = 0;
    const look = () => {
      asked = Date.now();
      ask<About>('about', { server: true, wait: 15_000 }).then((data) => on && setAbout({ data, error: '', status: 200 }), (e: Refused) => { if (!e.status) asked = 0; if (on) setAbout((a) => ({ data: e.status ? null : a.data, error: e.message, status: e.status })); });
    };
    const back = () => { if (Date.now() - asked > 10 * 60_000) look(); };
    const out = () => { if (Date.now() - asked > 5000) look(); };
    look();
    addEventListener('online', look);
    addEventListener('innings-back', back);
    addEventListener('innings-out', out);
    return () => { on = false; removeEventListener('online', look); removeEventListener('innings-back', back); removeEventListener('innings-out', out); };
  }, [id]);
  useEffect(() => {
    if (about.status === 401 || about.status === 403) setLetIn(id, false);
    if (about.status === 403) forget();
    if (!about.data) return;
    setLetIn(id, true);
    const timer = setTimeout(() => void getReady(about.data!), 1500);
    return () => clearTimeout(timer);
  }, [about.data, about.status, id]);
  // Someone let in before can carry on without a connection.
  const known = letIn(id);
  const refused = about.status === 401 || about.status === 403;
  if (session && !refused && (about.data || known || about.status === 503)) return children;
  return (
    <div className="in-card in-menu in-front">
      <div className="in-top"><GameHubLink /></div>
      <h1>The Long Innings</h1>
      {!session ? (
        <>
          <p className="in-lede">A whole cricket career, one ball at a time. It’s private for now: sign in with the account the host has let in.</p>
          <button type="button" className="in-go" onClick={() => setSignIn(true)}>Sign in</button>
        </>
      ) : about.error ? <p className="in-lede" role="alert">{about.error}</p> : <p className="in-lede" role="status">Opening the gates…</p>}
      {signIn && <SignInDialog title="Sign in to The Long Innings" onClose={() => setSignIn(false)} />}
    </div>
  );
}

/** The whole game: one 3D ground, and whichever screen is in front of it. */
function App() {
  const [at, setAt] = useState(where);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View | null>(null);
  useEffect(() => {
    const change = () => setAt(where());
    addEventListener('hashchange', change);
    const size = () => {
      const c = canvas.current!;
      view.current?.resize(c.clientWidth, c.clientHeight);
    };
    addEventListener('resize', size);
    return () => {
      removeEventListener('hashchange', change);
      removeEventListener('resize', size);
    };
  }, []);
  /** Builds the ground the first time anyone needs it. */
  const stage = useCallback(async () => {
    if (!view.current) {
      const { View } = await import('./view.ts');
      view.current = new View(canvas.current!);
    }
    const { width, height } = canvas.current!.getBoundingClientRect();
    view.current.resize(width, height);
    return view.current;
  }, []);
  /** Puts a new game in the first free slot and opens it. */
  const begin = async (save: Save) => {
    const slot = await saves().free();
    if (!slot) return go('');
    saves().store(slot, save, 'Just started', true);
    go(`play/${slot}`);
  };
  const screen = () => {
    switch (at[0]) {
      case 'players': return <Library onClose={() => go('')} />;
      case 'nets': return <Nets stage={stage} onLeave={() => go('')} />;
      case 'new': return <NewGame how={at[1] ?? ''} go={go} onStart={(s) => void begin(s)} />;
      case 'match': return <MatchSetup onLeave={() => go('new')} onStart={(keep, name) => void begin({ v: 1, kind: 'match', name, mins: 0, keep })} />;
      case 'famous': return <FamousMatches id={at[1] ?? ''} stage={stage} go={go} />;
      case 'play': return <Play key={at[1]} slot={Number(at[1])} stage={stage} go={go} />;
      default: return <Home go={go} />;
    }
  };
  return (
    <main className="in-stage">
      <canvas ref={canvas} aria-label="The ground" />
      <Gate>{screen()}</Gate>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
