import { enableOffline } from '../offline.ts';
import { createRoot } from 'react-dom/client';
import { Link, Route, Router, Switch } from 'wouter';
import '@fontsource-variable/roboto-slab';
import '@fontsource-variable/figtree';
import { HelpPage } from './Help.tsx';
import { HomePage } from './Home.tsx';
import { LearnPage } from './Learn.tsx';
import { DailyPage, PracticePage } from './Solo.tsx';
import { RoomPage, VersusPage } from './Versus.tsx';
import { TIERS, type Tier } from '../../../shared/lastcall.ts';
import { PageNav } from './bits.tsx';
import './lastcall.css';

function App() {
  return (
    <Switch>
      <Route path="/" component={HomePage} />
      <Route path="/daily" component={DailyPage} />
      <Route path="/practice/:tier">{(p) => (TIERS.includes(p.tier as Tier) ? <PracticePage tier={p.tier as Tier} /> : <NotFound />)}</Route>
      <Route path="/learn" component={LearnPage} />
      <Route path="/help" component={HelpPage} />
      <Route path="/versus" component={VersusPage} />
      <Route path="/r/:code">{(p) => <RoomPage code={p.code} />}</Route>
      <Route component={NotFound} />
    </Switch>
  );
}

function NotFound() {
  return (
    <div className="lc-page">
      <PageNav />
      <p>Nothing here.</p>
      <Link href="/">Back to Last Call</Link>
    </div>
  );
}

enableOffline();
createRoot(document.getElementById('root')!).render(
  <Router base="/lastcall">
    <App />
  </Router>,
);
