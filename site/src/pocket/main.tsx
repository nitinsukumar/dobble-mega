import { enableOffline } from '../offline.ts';
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { Link, Redirect, Route, Router, Switch, useLocation } from 'wouter';
import { SignInDialog, Who } from '../SignIn.tsx';
import { DuelHome, DuelPage } from './Duel.tsx';
import { HelpPage } from './Help.tsx';
import { ExamplePage, LearnPage } from './Learn.tsx';
import { PATH_EVENT, PathPage } from './Path.tsx';
import { PlayPage } from './PlayPage.tsx';
import '../site.css';
import './pocket.css';
import './duel.css';

function Masthead({ onSignIn }: { onSignIn(): void }) {
  const [loc] = useLocation();
  const tab = (href: string, label: string) => (
    <Link href={href} onClick={() => href === '/' && loc === '/' && window.dispatchEvent(new Event(PATH_EVENT))} className={`pl-nav-link${(href === '/' ? loc === '/' : loc.startsWith(href)) ? ' on' : ''}`}>
      {label}
    </Link>
  );
  return (
    <header className="pl-top">
      <div className="pl-top-row">
        <a href="/" className="pl-site">
          nitinsugu.io
        </a>
        <Who onSignIn={onSignIn} />
      </div>
      <Link href="/" onClick={() => loc === '/' && window.dispatchEvent(new Event(PATH_EVENT))} className="pl-mast">
        Pocket Letter
      </Link>
      <nav className="pl-nav" aria-label="Pocket Letter">
        {tab('/', 'Path')}
        {tab('/duel', 'Duel')}
        {tab('/help', 'Help')}
      </nav>
    </header>
  );
}

function App() {
  const [signIn, setSignIn] = useState(false);
  return (
    <div className="pl">
      <Masthead onSignIn={() => setSignIn(true)} />
      <main>
        <Switch>
          <Route path="/" component={PathPage} />
          <Route path="/learn" component={LearnPage} />
          <Route path="/example/animals" component={ExamplePage} />
          <Route path="/archive">
            <Redirect to="/" replace />
          </Route>
          <Route path="/play/:id" component={PlayPage} />
          <Route path="/help" component={HelpPage} />
          <Route path="/duel" component={DuelHome} />
          <Route path="/duel/:code">{(p) => <DuelPage code={p.code} />}</Route>
          <Route>
            <div className="pl-page">
              <p>Nothing here.</p>
              <Link href="/">Back to the path</Link>
            </div>
          </Route>
        </Switch>
      </main>
      {signIn && <SignInDialog onClose={() => setSignIn(false)} />}
    </div>
  );
}

enableOffline();
createRoot(document.getElementById('root')!).render(
  <Router base="/pocket">
    <App />
  </Router>,
);
