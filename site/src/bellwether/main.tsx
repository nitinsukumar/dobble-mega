import { enableOffline } from '../offline.ts';
import { createRoot } from 'react-dom/client';
import { Link, Route, Router, Switch } from 'wouter';
import { HomePage, TowersPage } from './Home.tsx';
import { GameHubLink } from '../GameHubLink.tsx';
import { LearnPage } from './Learn.tsx';
import { PathPage } from './PathPage.tsx';
import { DailyPage } from './Daily.tsx';
import { StormCollection, StormPage, WindPractice } from './Storm.tsx';
import { FreePage } from './Free.tsx';
import { VersusHome, VersusRoom } from './Versus.tsx';
import { loadPack } from './pack.ts';
import './bellwether.css';

function App() {
  return (
    <Switch>
      <Route path="/" component={HomePage} />
      <Route path="/towers" component={TowersPage} />
      <Route path="/learn">{() => <LearnPage />}</Route>
      <Route path="/p/:id">{(p) => <PathPage id={p.id} />}</Route>
      <Route path="/storm" component={StormCollection} />
      <Route path="/storm/practice" component={WindPractice} />
      <Route path="/storm/:id">{(p) => <StormPage id={p.id} />}</Route>
      <Route path="/daily" component={DailyPage} />
      <Route path="/free" component={FreePage} />
      <Route path="/versus" component={VersusHome} />
      <Route path="/versus/:code">{(p) => <VersusRoom key="room" code={p.code} />}</Route>
      <Route>
        <div className="bw-page">
          <GameHubLink />
          <p>Nothing here.</p>
          <Link href="/towers">Back to the towers</Link>
        </div>
      </Route>
    </Switch>
  );
}

enableOffline();
void loadPack();
createRoot(document.getElementById('root')!).render(
  <Router base="/bellwether">
    <App />
  </Router>,
);
