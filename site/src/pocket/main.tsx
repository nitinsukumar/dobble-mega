import { enableOffline } from '../offline.ts';
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { Link, Route, Router, Switch, useLocation } from 'wouter';
import { SignInDialog, Who } from '../SignIn.tsx';
import { ArchivePage, PastPage } from './Archive.tsx';
import { HelpPage } from './Help.tsx';
import { ExamplePage, LearnPage } from './Learn.tsx';
import { TODAY_EVENT, Today } from './Today.tsx';
import '../site.css';
import './pocket.css';

function Masthead({ onSignIn }: { onSignIn(): void }) {
  const [loc] = useLocation();
  const tab = (href: string, label: string) => (
    <Link href={href} onClick={() => href === '/' && loc === '/' && window.dispatchEvent(new Event(TODAY_EVENT))} className={`pl-nav-link${(href === '/' ? loc === '/' : loc.startsWith(href)) ? ' on' : ''}`}>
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
      <Link href="/" onClick={() => loc === '/' && window.dispatchEvent(new Event(TODAY_EVENT))} className="pl-mast">
        Pocket Letter
      </Link>
      <nav className="pl-nav" aria-label="Pocket Letter">
        {tab('/', 'Today')}
        {tab('/archive', 'Archive')}
        {tab('/duel', 'Duel')}
        {tab('/help', 'Help')}
      </nav>
    </header>
  );
}

/** Pages Tasks 4 and 6 fill in. */
function Soon({ title }: { title: string }) {
  return (
    <div className="pl-page">
      <h1 className="pl-h1">{title}</h1>
      <p className="pl-muted">Coming soon.</p>
      <Link href="/" className="pl-btn">
        Back to today
      </Link>
    </div>
  );
}

function App() {
  const [signIn, setSignIn] = useState(false);
  return (
    <div className="pl">
      <Masthead onSignIn={() => setSignIn(true)} />
      <main>
        <Switch>
          <Route path="/" component={Today} />
          <Route path="/learn" component={LearnPage} />
          <Route path="/example/animals" component={ExamplePage} />
          <Route path="/archive" component={ArchivePage} />
          <Route path="/play/:date" component={PastPage} />
          <Route path="/help" component={HelpPage} />
          <Route path="/duel">{() => <Soon title="Duel" />}</Route>
          <Route path="/duel/:code">{() => <Soon title="Duel" />}</Route>
          <Route>
            <div className="pl-page">
              <p>Nothing here.</p>
              <Link href="/">Back to today</Link>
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
