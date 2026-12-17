import { useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Page } from '../App.tsx';
import { Card, CHAOS } from '../components/Card.tsx';
import { NameGate } from '../components/NameGate.tsx';
import { deckCards, sharedSymbol } from '../../../shared/deck.ts';
import { api, useSession, type Stats } from '../api.ts';
import { ms } from '../ui.ts';

/** Two cards that keep re-dealing, with their one shared symbol lit up. */
function HeroDemo() {
  const cards = deckCards('mega');
  const [pair, setPair] = useState<[number, number]>([3, 47]);
  const [lit, setLit] = useState(false);
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let n = 0;
    const tick = () => {
      n++;
      if (n % 2 === 1) setLit(true);
      else {
        setLit(false);
        const a = Math.floor(Math.random() * cards.length);
        let b = Math.floor(Math.random() * cards.length);
        if (b === a) b = (b + 1) % cards.length;
        setPair([a, b]);
      }
    };
    const id = setInterval(tick, reduce ? 4000 : 1600);
    return () => clearInterval(id);
  }, [cards.length]);
  const shared = sharedSymbol(cards[pair[0]], cards[pair[1]]);
  return (
    <div className="hero-demo" aria-hidden="true">
      <Card key={`a${pair[0]}`} className="card-enter" symbols={cards[pair[0]]} seed={pair[0] * 31 + 7} chaos={CHAOS.mega} hit={lit ? shared : null} />
      <Card key={`b${pair[1]}`} className="card-enter" symbols={cards[pair[1]]} seed={pair[1] * 17 + 3} chaos={CHAOS.mega} hit={lit ? shared : null} />
    </div>
  );
}

export function Home() {
  const session = useSession();
  const [, navigate] = useLocation();
  const [code, setCode] = useState('');
  const [gate, setGate] = useState<null | (() => void)>(null);
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    if (session) api.me().then((r) => setStats(r.stats)).catch(() => {});
    else setStats(null);
  }, [session]);

  const needName = (then: () => void) => (session ? then() : setGate(() => then));
  const join = (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (c.length === 4) needName(() => navigate(`/r/${c}`));
  };

  return (
    <Page>
      <section className="hero">
        <div>
          <h1>Two cards. One match. Find it first.</h1>
          <p className="lede">
            Every pair of cards shares exactly one symbol. Spot it, tap it, take the card. Up to 133 symbols and 12 a card.
          </p>
          <div className="cta">
            <Link href="/solo" className="btn btn-primary">
              Play solo
            </Link>
            <button className="btn btn-ghost" onClick={() => needName(() => navigate('/r/new'))}>
              Create a room for friends
            </button>
            <form className="joinrow" onSubmit={join}>
              <input
                className="input code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, '').slice(0, 4))}
                placeholder="CODE"
                aria-label="Room code"
                inputMode="text"
                autoCapitalize="characters"
              />
              <button className="btn btn-ghost" disabled={code.length !== 4}>
                Join
              </button>
            </form>
          </div>
        </div>
        <HeroDemo />
      </section>

      {stats && stats.games > 0 && (
        <section className="panel" style={{ marginBottom: 24 }}>
          <div className="row" style={{ marginBottom: 14 }}>
            <h2>Your record</h2>
            <span className="spacer" />
            <Link href="/me">See all games</Link>
          </div>
          <div className="statgrid">
            <div className="stat"><div className="v">{stats.games}</div><div className="k">games played</div></div>
            <div className="stat"><div className="v">{stats.wins}</div><div className="k">rush wins</div></div>
            <div className="stat"><div className="v">{stats.sprintBest.mega ?? '—'}</div><div className="k">best sprint, Mega</div></div>
            <div className="stat"><div className="v">{ms(stats.avgReactionMs)}</div><div className="k">average match time</div></div>
          </div>
        </section>
      )}

      <section className="feature-row">
        <div className="feature">
          <h3>Three deck sizes</h3>
          <p>Classic has 57 cards with 8 symbols each. Mega has 91 with 10. Insane has 133 with 12. Every pair still shares exactly one.</p>
        </div>
        <div className="feature">
          <h3>Streaks pay off</h3>
          <p>Win three in a row to earn a freeze that blurs everyone else’s cards. In Sprint, a streak adds time to the clock.</p>
        </div>
        <div className="feature">
          <h3>Twists when you want them</h3>
          <p>Greyscale takes away colour, so you match by shape alone. Spin keeps the cards slowly turning.</p>
        </div>
      </section>

      {gate && (
        <NameGate
          reason="Other players see this name. It also keeps your scores. No password needed."
          onClose={() => setGate(null)}
          onDone={() => {
            const then = gate;
            setGate(null);
            then();
          }}
        />
      )}
    </Page>
  );
}
