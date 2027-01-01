import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { Db } from '../server/db.ts';
import { buildServer } from '../server/index.ts';

/**
 * A server of its own for the offline test, which stops and starts it: nothing is more offline than no server.
 * node e2e/offline-server.ts <port> <database> <library>. Makes up a small library if there isn't one there.
 */
const [port, file, library] = process.argv.slice(2) as [string, string, string];
if (!existsSync(library)) {
  const d = new DatabaseSync(library);
  d.exec(`create table player(id text primary key, name text, sort text, full_name text, born text, country text, birth_place text, hand text, arm text, bowls text, role text, height int, first int, last int, debut int, best int, source text, career text, clubs text);
    create table rating(player text, year int, format text, bat int, bowl int, avg real, sr real, bavg real, econ real, guess int, load real, primary key(player, year, format));
    create table season(player text, year int, format text, level text, matches int, innings int, outs int, runs int, balls int, fours int, sixes int, bowled int, cost int, wickets int, fives int, caught int, stumped int);
    create table split(player text, format text, side text, what text, balls int, runs int, outs int, dots int);
    create table squad(team text, level text, year int, format text, player text, matches int, sure int);
    create index sq on squad(team, year, format);
    create table place(player text, format text, place real, innings int);
    create table about(key text, value text);
    create table ground(name text, city text, home text, matches int, spin real, runs real, pitch text);
    create table series(id integer primary key, year int, start text, format text, name text, a text, b text, n int, home text, grounds text, cup int, sides text);
    create table famous(id text primary key, place int, data text);
    create table edge(player text primary key, spin real, lefts real);
    insert into about values ('matches', '40'), ('upto', '2026-12-21');
    insert into ground values ('City Ground', 'Kolkata', 'India', 90, 0.5, 300, 'true');
    begin;`);
  const player = d.prepare("insert into player values (?, ?, ?, null, '1985-01-01', 'India', null, 'R', 'R', ?, ?, 178, 2005, 2015, 2005, 70, 'both', '{}', '[]')");
  const rating = d.prepare('insert into rating values (?, ?, ?, ?, ?, 32, 80, 32, 5, 0, 20)');
  const squad = d.prepare('insert into squad values (?, ?, ?, ?, ?, 8, 1)');
  const teams = ['India', 'Mumbai', 'Delhi', 'Tamil Nadu', 'Karnataka', 'Punjab', 'Bengal', 'Kerala', 'Baroda'];
  teams.forEach((t, n) => {
    for (let k = 0; k < 13; k++) {
      const id = `p${n}x${k}`;
      const bowls = k > 6;
      player.run(id, `${t} Player ${k + 1}`, `${t} player ${k + 1}`.toLowerCase(), bowls ? (k % 2 ? 'fast' : 'offspin') : null, k === 6 ? 'keeper' : bowls ? 'bowler' : 'batter');
      for (let y = 2006; y <= 2010; y++) for (const f of ['test', 'odi', 't20']) { rating.run(id, y, f, bowls ? 20 : 38, bowls ? 38 : 10); squad.run(t, n ? 'club' : 'international', y, f, id); }
    }
  });
  d.exec('commit');
  const ids = (n: number) => Array.from({ length: 11 }, (_, k) => `p${n}x${k}`);
  const bat = (id: string, runs: number, out = false) => ({ id, runs, balls: 12, fours: 1, sixes: 0, out: out ? 'b Someone' : null, how: out ? 'bowled' : null });
  const blank = { extras: { wide: 0, 'no-ball': 0, bye: 0, 'leg bye': 0 }, striker: null, partner: null, bowler: null, last: null, next: null, stand: { runs: 0, balls: 0 }, falls: [], overs: [], age: 0, over: [], free: false, why: null, bowl: [] };
  const [a, b] = [ids(1), ids(2)];
  d.prepare('insert into famous values (?, 0, ?)').run('one', JSON.stringify({
    id: 'one', title: 'Last over', year: 2008, day: '2008-04-03', kind: 't20', overs: 20, event: '', stage: '', ground: 'City Ground', pitch: 'true', sky: 'night', side: 0, me: a[6], goal: 'win', real: 'Mumbai won by 4 wickets', did: '', left: null,
    teams: [{ name: 'Mumbai', ids: a }, { name: 'Delhi', ids: b }],
    innings: [{ ...blank, side: 1, runs: 155, wickets: 0, balls: 120, target: null, why: 'overs', bat: [bat(b[0]!, 80), bat(b[1]!, 75)] }, { ...blank, side: 0, runs: 150, wickets: 6, balls: 114, target: 156, bat: [...a.slice(0, 6).map((x) => bat(x, 10, true)), bat(a[6]!, 40), bat(a[7]!, 5)], striker: a[6], partner: a[7] }],
  }));
  d.close();
}
const db = new Db(file);
db.seedAdmin('Host', 'host-code-1234');
const app = buildServer(db, { innings: { library } });
await app.listen({ port: Number(port), host: '127.0.0.1' });
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(0));
