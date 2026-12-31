import { useState } from 'react';
import { BASE, TREAT, age, build, fame, freeDays, money, treat, type Career, type Where } from '../../../shared/innings/career.ts';
import { JOBS, TRAITS, crewOf, feels, haggleOver, letGo, market, offer, payOff, pull, tidy, wants, who, worth, type Job, type Person } from '../../../shared/innings/people.ts';
import { CARS, HOMES, SCHOOLS, SCHOOL_FAME, VENTURES, budget, buyCar, buyHome, buyInto, canBuy, carCost, hint, homeCost, life, mentor, openSchool, owed, promise, runway, saveUp, sellOut, sharesIn, targetSays, wealth } from '../../../shared/innings/wealth.ts';
import { sum } from '../../../shared/innings/career.ts';
import { count, Pick } from './bits.tsx';

export const Bar = ({ n, bad = false }: { n: number; bad?: boolean }) => <i className={bad ? 'in-meter in-meter-bad' : 'in-meter'}><b style={{ transform: `scaleX(${Math.max(0, Math.min(1, n))})` }} /></i>;
export const Fit = ({ c }: { c: Career }) => (
  <dl className="in-fit">
    <div><dt>Tiredness</dt><dd><Bar n={c.body.tired} bad={c.body.tired > 0.6} />{c.body.tired < 0.25 ? 'Fresh' : c.body.tired < 0.55 ? 'A bit heavy' : c.body.tired < 0.8 ? 'Tired' : 'Exhausted'}</dd></div>
    {c.body.sore && <div><dt>Injury</dt><dd>{c.body.sore.what[0]!.toUpperCase() + c.body.sore.what.slice(1)}, about {count(Math.max(1, Math.ceil(c.body.sore.days)), 'day')} more</dd></div>}
  </dl>
);
type Kept = (soon?: boolean) => void;
interface P { c: Career; kept: Kept }
type Part = 'you' | 'people' | 'money' | 'home' | 'school';
const PARTS: [Part, string][] = [['you', 'You'], ['people', 'People'], ['money', 'Money'], ['home', 'Home'], ['school', 'Academy']];

/** Everything off the field. */
export function Life({ c, kept }: P) {
  const [part, setPart] = useState<Part>('you');
  const [job, setJob] = useState<Job | null>(null);
  if (job) return <Hiring c={c} job={job} kept={kept} onBack={() => setJob(null)} />;
  return (
    <>
      <div className="in-tabs in-tabs-n in-tabs-sub" role="tablist" aria-label="Life">{PARTS.map(([id, name]) => <button key={id} type="button" role="tab" aria-selected={part === id} onClick={() => setPart(id)}>{name}</button>)}</div>
      {part === 'you' && <You c={c} kept={kept} />}
      {part === 'people' && <People c={c} kept={kept} onHire={setJob} />}
      {part === 'money' && <Money c={c} kept={kept} />}
      {part === 'home' && <Home c={c} kept={kept} />}
      {part === 'school' && <School c={c} kept={kept} />}
    </>
  );
}

function You({ c, kept }: P) {
  const known = fame(c);
  return (
    <>
      <section>
        <h2>Your body</h2>
        <Fit c={c} />
        {c.body.sore ? <button type="button" className="in-second" disabled={c.cash < TREAT || freeDays(c) < 1} onClick={() => { treat(c); kept(); }}>See a physio ({money(TREAT)}, one day)</button> : <p className="in-note">No injuries. Tired players get hurt, so rest between matches.</p>}
      </section>
      <section>
        <h2>What they think of you</h2>
        <dl className="in-fit">{([['club', c.club], ['league', c.league?.team], ['country', c.me.country]] as [Where, string | undefined][]).filter(([, n]) => n).map(([w, n]) => <div key={w}><dt>{n}</dt><dd><Bar n={c.trust[w] / 100} />{c.leads[w as 'club'] ? 'You’re captain' : c.trust[w] > 65 ? 'They trust you' : c.trust[w] > 35 ? 'Making a name' : 'Yet to be convinced'}</dd></div>)}<div><dt>Fame</dt><dd><Bar n={known / 100} />{known < 10 ? 'Known to your neighbours' : known < 35 ? 'Known at home' : known < 70 ? 'A household name' : 'Known everywhere'}</dd></div></dl>
      </section>
    </>
  );
}

// ---------- people ----------

function People({ c, kept, onHire }: P & { onHire: (j: Job) => void }) {
  const [sure, setSure] = useState('');
  const l = life(c);
  const crew = crewOf(c);
  const order = (Object.keys(JOBS) as Job[]).sort((a, b) => Number(!!who(c, b)) - Number(!!who(c, a)));
  return (
    <section>
      <h2>Your people</h2>
      <p className="in-note">{crew.length ? `${count(crew.length, 'person', 'people')}, for ${money(crew.reduce((n, p) => n + p.pay, 0))} a year.` : 'You’re doing it all yourself. A coach or a physio is a good place to start.'}</p>
      {who(c, 'agent') && <label className="in-check"><input type="checkbox" checked={l.hands} onChange={(e) => { l.hands = e.target.checked; kept(true); }} /><span>Let {who(c, 'agent')!.name} deal with the others’ pay and contracts</span></label>}
      {order.map((job) => {
        const p = who(c, job);
        const j = JOBS[job];
        return (
          <div key={job} className="in-buy">
            {p ? (
              <div className="in-person">
                <small>{j.name}</small><strong>{p.name}</strong><b>{Math.round(p.at)}</b><Bar n={p.at / 100} />
                <small>{TRAITS[p.trait].name}. {feels(p)}, on {money(p.pay)} a year{p.until >= c.year ? ` until the end of ${p.until}` : ', and out of contract'}.</small>
              </div>
            ) : <div><strong>{j.name}</strong><small>{j.does}</small></div>}
            <button type="button" className="in-second" onClick={() => onHire(job)}>{p ? 'See who else is around' : 'See who’s available'}</button>
            {p && (sure === p.id
              ? <div className="in-acts"><button type="button" className="in-second" onClick={() => { letGo(c, p); setSure(''); kept(true); }}>Yes, let them go</button><button type="button" className="in-second" onClick={() => setSure('')}>Keep them</button></div>
              : <button type="button" className="in-quiet" onClick={() => setSure(p.id)}>Let {p.name} go{payOff(c, p) ? ` (${money(payOff(c, p))} pay-off)` : ''}</button>)}
          </div>
        );
      })}
    </section>
  );
}

function Hiring({ c, job, kept, onBack }: P & { job: Job; onBack: () => void }) {
  const [on, setOn] = useState<Person | null>(null);
  const [said, setSaid] = useState('');
  const now = who(c, job);
  const list = market(c, job);
  if (on) return <Talk c={c} p={on} kept={kept} onDone={(text, hired) => { setOn(null); setSaid(text); kept(true); if (hired) onBack(); }} />;
  return (
    <section>
      <button type="button" className="in-quiet in-back" onClick={onBack}>Back to your people</button>
      <h2>{JOBS[job].name}</h2>
      <p className="in-note">{JOBS[job].does} {now ? `You have ${now.name}, who is ${Math.round(now.at)}.` : ''}</p>
      {said && <p className="in-lede in-out" role="status">{said}</p>}
      {!list.length && <p className="in-lede">Nobody else is looking for work just now. Try again in a month or two.</p>}
      {list.map((p) => {
        const far = wants(p) > pull(c);
        return (
          <div key={p.id} className="in-buy">
            <div className="in-person">
              <strong>{p.name}</strong><b>{Math.round(p.at)}</b><Bar n={p.at / 100} />
              <small>{TRAITS[p.trait].name}, aged {c.year - p.born}. {TRAITS[p.trait].about}{p.top - p.at > 8 ? ' Still getting better.' : ''}</small>
            </div>
            <button type="button" className="in-second" disabled={far} onClick={() => { setSaid(''); setOn(p); }}>{far ? 'Wants a bigger name' : 'Talk'}<small>{money(haggleOver(c, p).ask)} a year</small></button>
          </div>
        );
      })}
      <p className="in-note">New people look for work every three months.</p>
    </section>
  );
}

/** Settling on a wage. */
function Talk({ c, p, kept, onDone }: P & { p: Person; onDone: (said: string, hired: boolean) => void }) {
  const t = haggleOver(c, p);
  const [n, setN] = useState(() => t.ask);
  const [years, setYears] = useState(2);
  const [said, setSaid] = useState(`${p.name} would like ${money(t.ask)} a year.`);
  const top = worth(p) * 1.2;
  const now = who(c, p.job);
  const go = () => {
    const r = offer(c, p, n, years);
    if (r.how === 'yes' || r.how === 'gone') return onDone(r.said, r.how === 'yes');
    setSaid(r.said);
    kept(true);
  };
  return (
    <section>
      <button type="button" className="in-quiet in-back" onClick={() => onDone('', false)}>Back</button>
      <h2>{p.name}</h2>
      <p className="in-lede in-out" role="status">{said}</p>
      <div className="in-offer"><span aria-hidden="true">Your offer</span><b>{money(n)} a year</b>
        <input type="range" aria-label="Your offer" min={0} max={20} step={1} value={Math.round(((n / top - 0.4) / 0.6) * 20)} aria-valuetext={`${money(n)} a year`} onChange={(e) => setN(tidy(top * (0.4 + (Number(e.target.value) / 20) * 0.6)))} />
      </div>
      <Pick label="For how long" value={years} options={[{ id: 1, name: 'One year' }, { id: 2, name: 'Two years' }, { id: 3, name: 'Three years' }]} onPick={setYears} />
      <p className="in-note">{t.left > 2 ? 'Happy to talk.' : t.left === 2 ? 'Losing patience.' : 'This is your last chance.'} A longer contract makes them easier to please, and being paid well keeps them happy.{now ? ` ${now.name} goes if you agree${payOff(c, now) ? `, with a ${money(payOff(c, now))} pay-off` : ''}.` : ''}</p>
      <button type="button" className="in-go" onClick={go}>Offer {money(n)} a year</button>
      {n !== t.ask && <button type="button" className="in-second" onClick={() => setN(t.ask)}>Meet their price, {money(t.ask)}</button>}
    </section>
  );
}

// ---------- money ----------

const Move = ({ c, what, have, go, kept }: P & { what: string; have: number; go: (n: number) => boolean }) => {
  const some = tidy(Math.max(0, c.cash) * 0.25);
  const half = have > 200 ? tidy(have / 2) : 0;
  return (
    <div className="in-acts in-acts-3">
      <button type="button" className="in-second" disabled={some < 100} onClick={() => { go(some); kept(true); }}>Put in {money(some)}</button>
      <button type="button" className="in-second" disabled={!half} aria-label={`Take half out of ${what}`} onClick={() => { go(-half); kept(true); }}>Take half</button>
      <button type="button" className="in-second" disabled={have < 1} aria-label={`Take everything out of ${what}`} onClick={() => { go(-Math.floor(have)); kept(true); }}>Take all</button>
    </div>
  );
};
function Money({ c, kept }: P) {
  const l = life(c);
  const b = budget(c);
  const tax = owed(c);
  const left = runway(c);
  return (
    <>
      <section>
        <dl className="in-ratings"><div><dt>In the bank</dt><dd>{money(c.cash)}</dd></div><div><dt>Worth in all</dt><dd>{money(wealth(c))}</dd></div></dl>
        {tax > 0 && <p className="in-lede">Tax at the end of the year is {money(tax)} so far, so {money(Math.max(0, c.cash - tax))} is really yours to spend.</p>}
        {left !== null && <p className={left < 6 ? 'in-lede in-out' : 'in-lede'}>{left < 1 ? 'You’re about to run out of money.' : `With no match fees, this would last ${count(left, 'month')}.`}</p>}
      </section>
      <section>
        <h2>A month</h2>
        <ol className="in-ledger">{b.lines.map((x) => <li key={x.what}><span>{x.what}</span><b className={x.n < 0 ? 'in-minus' : ''}>{money(x.n)}</b></li>)}<li className="in-total"><span>{b.in >= b.out ? 'Left over' : 'Short by'}</span><b className={b.in < b.out ? 'in-minus' : ''}>{money(Math.abs(b.in - b.out))}</b></li></ol>
        <p className="in-note">Match fees, prizes and league contracts come on top.</p>
      </section>
      <section>
        <h2>Sponsors</h2>
        {c.sponsors.length ? <ol className="in-ledger">{c.sponsors.map((s) => <li key={s.name}><span>{s.name}{s.goal && <small>{Math.min(s.goal.n, sum(c)[s.goal.kind] - s.goal.from)} of {targetSays(s.goal)} by the end of {s.goal.due}, for {money(s.fee * 0.4)} more</small>}</span><b>{money(s.fee)}</b></li>)}</ol> : <p className="in-note">None yet. They come to people who play well and get noticed, and a manager helps.</p>}
      </section>
      <section>
        <h2>Put some away</h2>
        <div className="in-buy"><div><strong>Savings: {money(l.saved)}</strong><small>Grows 4% a year, and never shrinks.</small></div><Move c={c} kept={kept} what="savings" have={l.saved} go={(n) => saveUp(c, n)} /></div>
        <div className="in-buy"><div><strong>Shares: {money(l.shares)}</strong><small>Faster than savings over the years, with bad months on the way.{l.shares >= 1 ? ` You put in ${money(l.sharesPaid)}.` : ''}</small></div><Move c={c} kept={kept} what="shares" have={l.shares} go={(n) => sharesIn(c, n)} /></div>
      </section>
      <section>
        <h2>Business</h2>
        {VENTURES.filter((v) => c.year >= v.from).map((v) => {
          const o = l.owns.find((x) => x.id === v.id);
          const waits = o && v.id === 'film' && l.paid - o.since < 12;
          return (
            <div key={v.id} className="in-buy">
              <div><strong>{v.name}</strong><small>{o ? (waits ? `You put in ${money(o.paid)}. It opens in ${count(12 - (l.paid - o.since), 'month')}.` : `Worth ${money(o.worth)}. You paid ${money(o.paid)}.`) : v.about}</small>{!o && hint(c, v.id) && <small className="in-hint">{hint(c, v.id)}</small>}</div>
              {o ? !waits && <button type="button" className="in-second" onClick={() => { sellOut(c, v.id); kept(true); }}>Sell<small>{money(o.worth * 0.95)}</small></button>
                : <button type="button" className="in-second" disabled={!canBuy(c, v.id) || c.cash < v.price} onClick={() => { buyInto(c, v.id); kept(true); }}>{canBuy(c, v.id) ? 'Buy' : 'Wants a bigger name'}<small>{money(v.price)}</small></button>}
            </div>
          );
        })}
      </section>
      <section>
        <h2>In and out</h2>
        <ol className="in-ledger">{[...c.ledger].reverse().slice(0, 16).map((x, k) => <li key={k}><span>{x.what}</span><b className={x.n < 0 ? 'in-minus' : ''}>{money(x.n)}</b></li>)}</ol>
      </section>
    </>
  );
}

// ---------- home, and what you train with ----------

function Ladder({ c, title, does, list, at, cost, go }: { c: Career; title: string; does: string; list: readonly { name: string; price: number; month: number }[]; at: number; cost: (i: number) => number; go: (i: number) => void }) {
  return (
    <section>
      <h2>{title}</h2>
      <p className="in-note">{does}</p>
      {list.map((h, i) => (
        <div key={h.name} className={i === at ? 'in-buy in-mine' : 'in-buy'}>
          <div><strong>{h.name}</strong><small>{h.month ? `${money(h.month)} a month` : 'Costs nothing'}</small></div>
          {i === at ? <span className="in-note">This is yours.</span> : (i === at + 1 || i === at + 2 || i === at - 1) && <button type="button" className="in-second" disabled={c.cash < cost(i)} onClick={() => go(i)}>{i < at ? 'Move down' : 'Move up'}<small>{cost(i) < 0 ? `${money(-cost(i))} back` : cost(i) ? money(cost(i)) : 'No deposit'}</small></button>}
        </div>
      ))}
    </section>
  );
}
function Home({ c, kept }: P) {
  const l = life(c);
  return (
    <>
      <section>
        <h2>Where you train</h2>
        {(Object.keys(BASE) as (keyof typeof BASE)[]).map((k) => {
          const b = BASE[k];
          const next = b.levels[c.base[k]];
          return (
            <div key={k} className="in-buy">
              <div><strong>{b.name}</strong><small>{c.base[k] ? b.levels[c.base[k] - 1]![0] : 'None yet'}</small><small>{b.does}</small></div>
              {next ? <button type="button" className="in-second" disabled={c.cash < next[1]} onClick={() => { build(c, k); kept(true); }}>{next[0]}<small>{money(next[1])}</small></button> : <span className="in-note">As good as it gets.</span>}
            </div>
          );
        })}
      </section>
      <Ladder c={c} title="Where you live" does="A better home helps you recover, and usually gains value. Your old one is sold towards the next." list={HOMES} at={l.home} cost={(i) => homeCost(c, i)} go={(i) => { buyHome(c, i); kept(true); }} />
      <Ladder c={c} title="How you get about" does="A better car makes away trips less tiring and gets you noticed. It loses value every month." list={CARS} at={l.car} cost={(i) => carCost(c, i)} go={(i) => { buyCar(c, i); kept(true); }} />
    </>
  );
}

// ---------- the academy ----------

const ROLE = { batter: 'Batter', bowler: 'Bowler', allrounder: 'All-rounder', keeper: 'Keeper' };
function School({ c, kept }: P) {
  const s = life(c).school;
  const next = SCHOOLS[s?.level ?? 0];
  const small = !s && fame(c) < SCHOOL_FAME;
  const free = freeDays(c);
  return (
    <>
      <section>
        <h2>{s ? SCHOOLS[s.level - 1]!.name : 'Your own academy'}</h2>
        <p className="in-note">{s ? `It costs ${money(SCHOOLS[s.level - 1]!.month)} a month and takes ${count(SCHOOLS[s.level - 1]!.places, 'youngster')}. Your coaches help them along.` : `Take on youngsters and bring them on. The best turn professional, for a fee to you, and you could end up playing with them. You’re ${age(c)}, and somebody did this for you.`}</p>
        {next && <button type="button" className="in-second in-wide" disabled={small || c.cash < next.price} onClick={() => { openSchool(c); kept(true); }}>{small ? 'Nobody would know whose it was yet' : next.name}<small>{money(next.price)}</small></button>}
      </section>
      {s && (
        <section>
          <h2>Learning with you</h2>
          <p className="in-note">{free ? `${count(free, 'free day')} before your next match. A day with one of them brings them on.` : 'No free days before your next match.'}</p>
          {s.kids.map((k) => (
            <div key={k.id} className="in-buy">
              <div className="in-person"><strong>{k.name}</strong><b>{Math.round(k.at)}</b><Bar n={k.at / 100} /><small>{ROLE[k.role]}, aged {c.year - k.born}. {promise(k)}.</small></div>
              <button type="button" className="in-second" disabled={!free} onClick={() => { mentor(c, k.id); kept(); }}>Spend a day with {k.name.split(' ')[0]}</button>
            </div>
          ))}
        </section>
      )}
      {!!s?.pros.length && <section><h2>Who made it</h2><ol className="in-ledger">{[...s.pros].reverse().map((p) => <li key={p.id}><span>{p.name}<small>{ROLE[p.role]} for {p.club}{p.caps ? ` and ${c.me.country}` : ''}, aged {c.year - p.born}</small></span><b>{Math.round(p.at)}</b></li>)}</ol></section>}
    </>
  );
}
