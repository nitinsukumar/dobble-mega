import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answer, fame, freeDays, newCareer, openYear, pass, standardOpen, train, turnYear, type Career, type Me } from './career.ts';
import { JOBS, crewOf, haggleOver, help, letGo, market, offer, wants, worth, type Job, type Person } from './people.ts';
import { HOMES, SCHOOLS, VENTURES, budget, buyCar, buyHome, buyInto, grads, haggle, life, mentor, openSchool, owed, saveUp, sellOut, settleUp, sharesIn } from './wealth.ts';
import type { SeasonPack, Side } from './world.ts';

const side = (name: string, p: number): Side => ({ name, power: { test: p, odi: p, t20: p }, ground: `${name} Ground`, pitch: 'true' });
const pack = (year: number): SeasonPack => ({ year, country: 'India', clubs: ['Mumbai', 'Delhi', 'Punjab', 'Bengal', 'Kerala', 'Baroda'].map((n) => side(n, 60)), nations: ['India', 'Australia', 'England', 'Pakistan', 'Sri Lanka', 'New Zealand'].map((n) => side(n, 75)), leagues: [], tours: [], grounds: [] });
const me: Me = { id: 'me', name: 'Asha Rao', country: 'India', born: 1989, hand: 'R', arm: 'R', bowls: null, role: 'batter', face: 'arjun', number: '7', nat: { bat: 46, bowl: 10 } };
const make = (seed = 5): Career => { const c = newCareer({ start: 'new', me, year: 2008, club: 'Mumbai', difficulty: 0, way: 'part', calls: 'me', seed }); openYear(c, pack(2008)); return c; };
const hired = (c: Career, job: Job, more: Partial<Person> = {}): Person => { const p: Person = { id: `x-${job}`, name: 'Dev Shah', job, at: 62, top: 70, born: 1970, trait: 'steady', pay: 0, until: 2010, mood: 60, ...more }; p.pay = more.pay ?? worth(p); crewOf(c).push(p); return p; };

test('there are always people to choose from, and looking again doesn’t change them', () => {
  const c = make();
  for (const job of Object.keys(JOBS) as Job[]) {
    const list = market(c, job);
    assert.ok(list.length >= 3, job);
    assert.deepEqual(market(c, job), list);
    assert.ok(Math.min(...list.map(worth)) < 9000, `${job}: someone a beginner can pay`);
  }
  assert.ok(market(c, 'batting').some((p) => wants(p) > fame(c)), 'and someone who won’t come yet');
});
test('meeting their price hires them, and a silly offer loses them for good', () => {
  const c = make();
  c.cash = 100_000;
  const p = market(c, 'batting')[0]!;
  assert.equal(offer(c, p, worth(p), 2).how, 'yes');
  assert.equal(crewOf(c)[0]!.name, p.name);
  assert.equal(crewOf(c)[0]!.until, 2009);
  assert.ok(!market(c, 'batting').some((x) => x.id === p.id));
  const q = market(c, 'physio')[0]!;
  let last = '';
  for (let i = 0; i < 4 && last !== 'gone'; i++) last = offer(c, q, 100, 1).how;
  assert.equal(last, 'gone');
  assert.ok(!market(c, 'physio').some((x) => x.id === q.id));
  assert.equal(offer(c, q, worth(q) * 2, 1).how, 'gone', 'and they won’t come back');
});
test('a fair low offer brings their price down', () => {
  const c = make();
  c.cash = 1e6;
  const p = market(c, 'mind').find((x) => wants(x) <= fame(c))!;
  const r = offer(c, p, Math.round(worth(p) * 0.65), 1);
  assert.equal(r.how, 'no');
  assert.ok(haggleOver(c, p).ask < worth(p));
});
test('one person to a job, and letting someone go costs a pay-off', () => {
  const c = make();
  c.cash = 1e6;
  const old = hired(c, 'physio');
  const next = market(c, 'physio').find((x) => wants(x) <= fame(c))!;
  const cash = c.cash;
  offer(c, next, worth(next), 1);
  assert.equal(crewOf(c).filter((x) => x.job === 'physio').length, 1);
  assert.equal(c.cash, cash - Math.round(old.pay / 4));
  letGo(c, crewOf(c)[0]!);
  assert.equal(help(c, 'physio'), 0);
});
test('a batting coach helps batting, and nothing else', () => {
  const gain = (job: Job | null, skill: 'gaps' | 'yorker') => { const c = make(); if (job) hired(c, job); return train(c, skill, 0, 2); };
  assert.ok(gain('batting', 'gaps') > gain(null, 'gaps'));
  assert.equal(gain('batting', 'yorker'), gain(null, 'yorker'));
  const c = make();
  c.skills.gaps.medals = [2, 0, 0];
  assert.equal(standardOpen(c, 'gaps', 1), false);
  hired(c, 'batting');
  assert.equal(standardOpen(c, 'gaps', 1), true);
});
test('wages and bills come monthly, once each, however the days go by', () => {
  const run = (step: number) => { const c = make(); hired(c, 'physio', { trait: 'loyal' }); c.cash = 50_000; while (c.day < 200) pass(c, Math.min(step, 200 - c.day)); settleUp(c); settleUp(c); return c.cash; };
  assert.equal(run(1), run(40));
  assert.ok(run(1) < 50_000 + 8000);
  const c = make();
  const b = budget(c);
  assert.ok(b.in > 0);
  assert.equal(b.out, 0, 'living at home, with nobody to pay');
});
test('a year is twelve months, and the tax comes out at the end of it', () => {
  const c = make();
  c.cash = 1e6;
  c.life!.wage = 240_000;
  turnYear(c);
  const wages = c.ledger.filter((l) => l.what === 'Wages').length;
  assert.equal(wages, 12);
  assert.ok(c.ledger.some((l) => l.what === 'Tax' && l.n < -15_000));
  assert.ok(owed(c) < 5000, 'and starts again');
});
test('an accountant saves you tax', () => {
  const c = make();
  life(c).made = 500_000;
  const plain = owed(c);
  hired(c, 'accounts', { at: 90 });
  assert.ok(owed(c) < plain * 0.8);
});
test('running out of money warns you first, then things are sold, and it never ends the game', () => {
  const c = make();
  life(c).wage = 0;
  life(c).saved = 3000;
  hired(c, 'batting', { at: 90, trait: 'loyal' });
  c.cash = 1000;
  pass(c, 31);
  assert.ok(c.cash < 0);
  assert.ok(c.news.some((n) => /overdrawn/i.test(n.text)));
  assert.equal(crewOf(c).length, 1, 'nobody goes in the first month');
  for (let i = 0; i < 8; i++) pass(c, 31);
  assert.equal(life(c).saved, 0);
  assert.equal(crewOf(c).length, 0);
  assert.equal(c.over, null);
  assert.ok(Number.isFinite(c.cash));
});
test('homes and cars: the old one is sold towards the new one, and never for what you haven’t got', () => {
  const c = make();
  assert.equal(buyHome(c, 3), false);
  c.cash = 1e6;
  assert.ok(buyHome(c, 2));
  const spent = 1e6 - c.cash;
  assert.equal(spent, HOMES[2]!.price);
  assert.ok(buyHome(c, 3));
  assert.equal(c.cash, 1e6 - HOMES[3]!.price);
  assert.ok(buyCar(c, 2));
  assert.ok(budget(c).out > 0);
  assert.equal(owed(c), owed(make()), 'selling a home isn’t income');
});
test('savings and shares go in and come out', () => {
  const c = make();
  c.cash = 10_000;
  assert.ok(saveUp(c, 4000));
  assert.equal(saveUp(c, 7000), false);
  assert.equal(saveUp(c, -5000), false);
  assert.ok(sharesIn(c, 5000));
  assert.equal(c.cash, 1000);
  assert.ok(saveUp(c, -4000));
  assert.ok(sharesIn(c, -5000));
  assert.equal(c.cash, 10_000);
});
test('investments can pay or fail, and an accountant can tell the difference', () => {
  let [up, down] = [0, 0];
  for (let s = 1; s < 60; s++) {
    const c = make(s);
    c.cash = 5e6;
    const v = VENTURES[s % 4]!;
    c.me = { ...c.me, name: `A${s}` };
    c.caps.test = 80;
    if (!buyInto(c, v.id)) continue;
    for (let i = 0; i < 30; i++) { c.asks = []; if (c.day > 330) turnYear(c); pass(c, 30); }
    const o = life(c).owns[0];
    if (o) sellOut(c, o.id);
    const got = c.ledger.filter((l) => l.what.includes(v.name)).reduce((n, l) => n + l.n, 0);
    if (got > 0) up++; else down++;
    assert.ok(Number.isFinite(c.cash));
  }
  assert.ok(up > 8 && down > 8, `${up} up, ${down} down`);
});
test('sponsors can be bargained with, and their target is worth a bonus', () => {
  let [more, walked] = [0, 0];
  for (let s = 1; s < 60; s++) {
    const c = make(s);
    c.asks.push({ id: 900, kind: 'sponsor', title: '', text: '', yes: 'Sign', no: 'No', more: 'Ask for more', data: { name: 'Lotus Bank', fee: 10_000, kind: 'runs', n: 300 } });
    haggle(c, 900);
    const a = c.asks.find((x) => x.id === 900);
    if (!a) walked++; else if (Number(a.data!.fee) > 10_000) more++;
  }
  assert.ok(more > 10 && walked > 3, `${more} paid more, ${walked} walked`);
  const c = make();
  c.asks.push({ id: 900, kind: 'sponsor', title: '', text: '', yes: 'Sign', no: 'No', data: { name: 'Lotus Bank', fee: 10_000, kind: 'runs', n: 300 } });
  answer(c, 900, true);
  c.stats.club.odi.runs += 320;
  turnYear(c);
  assert.ok(c.ledger.some((l) => /Lotus Bank bonus/.test(l.what) && l.n > 0));
});
test('staff who feel underpaid ask for more, and leave if it goes on', () => {
  const c = make();
  c.cash = 1e6;
  hired(c, 'fitness', { pay: 500, mood: 40 });
  let asked = false;
  for (let i = 0; i < 24 && crewOf(c).length; i++) {
    if (c.day > 330) turnYear(c);
    pass(c, 30);
    const a = c.asks.find((x) => x.kind === 'raise');
    if (a) { asked = true; answer(c, a.id, false); }
  }
  assert.ok(asked);
  assert.equal(crewOf(c).length, 0);
});
test('a contract that’s up is offered again, and paying keeps them', () => {
  const c = make();
  c.cash = 1e6;
  hired(c, 'analyst', { until: 2008, trait: 'loyal' });
  turnYear(c);
  const a = c.asks.find((x) => x.kind === 'renew')!;
  assert.ok(a);
  answer(c, a.id, true);
  assert.ok(crewOf(c)[0]!.until > 2009);
});
test('your manager can deal with the staff for you', () => {
  const c = make();
  c.cash = 1e6;
  hired(c, 'agent', { trait: 'loyal' });
  hired(c, 'analyst', { until: 2008, trait: 'loyal' });
  life(c).hands = true;
  turnYear(c);
  assert.ok(!c.asks.some((x) => ['renew', 'raise', 'poach', 'row'].includes(x.kind)));
  assert.equal(crewOf(c).length, 2);
});
test('academy players grow, turn professional, and turn up in match squads', () => {
  const c = make();
  c.cash = 5e6;
  assert.ok(openSchool(c));
  const kids = life(c).school!.kids;
  assert.ok(kids.length >= 2 && kids.length <= SCHOOLS[0]!.places);
  const k = kids[0]!;
  const [was, free] = [k.at, freeDays(c)];
  assert.ok(mentor(c, k.id));
  assert.ok(k.at > was);
  assert.equal(freeDays(c), free - 1);
  Object.assign(k, { born: 1989, at: 66, top: 90 });
  turnYear(c);
  const pro = life(c).school!.pros[0]!;
  assert.equal(pro.id, k.id);
  assert.equal(grads(c, pro.club, 'odi')[0]!.id, k.id);
  assert.equal(grads(c, 'Nowhere', 'odi').length, 0);
});
test('a career from before all this keeps what it had', () => {
  const c = make();
  delete c.life;
  c.staff = { coach: 2, physio: 1, agent: 0 };
  c.day = 180;
  c.cash = 20_000;
  c.skills.gaps.medals = [2, 0, 0];
  c.sponsors = [{ name: 'Lotus Bank', fee: 9000, until: 2010 }];
  const l = life(c);
  assert.deepEqual(l.crew.map((p) => p.job).sort(), ['batting', 'bowling', 'fielding', 'physio']);
  assert.equal(standardOpen(c, 'gaps', 1), true);
  assert.ok(c.cash >= 20_000, 'and isn’t charged twice for the year');
  assert.equal(life(c), l);
  turnYear(c);
  assert.equal(c.over, null);
});
