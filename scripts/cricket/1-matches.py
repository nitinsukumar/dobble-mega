"""Boils Cricsheet's ball-by-ball files down to one database: matches, who played, and every batter against every bowler.

Usage: 1-matches.py <data folder>. Reads raw/male.zip and raw/people.csv, writes work.db. Cricsheet data: https://cricsheet.org
"""
import csv, json, os, sqlite3, sys, zipfile
from collections import defaultdict
from multiprocessing import Pool

ROOT = sys.argv[1]
ZIP = os.path.join(ROOT, 'raw/male.zip')

def phase(kind, over, inns_overs):
    """0 with the new ball, 1 the middle, 2 the death or the old ball."""
    if kind in ('Test', 'MDM'):
        return 0 if over % 80 < 20 else 1 if over % 80 < 55 else 2
    n = inns_overs or (50 if kind in ('ODI', 'ODM') else 20)
    return 0 if over < n * (0.2 if n > 25 else 0.3) else 2 if over >= n * 0.8 else 1

def one(name):
    global Z
    m = json.loads(Z.read(name))
    i = m['info']
    if i.get('gender') != 'male':
        return None
    reg = i['registry']['people']
    pid = lambda n: reg.get(n, 'name:' + n)
    out, ev = i.get('outcome', {}), i.get('event', {})
    by = out.get('by', {})
    mid = name[:-5]
    kind = i['match_type']
    row = (mid, i['dates'][0], i['dates'][-1], kind, i.get('team_type'), ev.get('name'), str(ev.get('stage') or ev.get('group') or ''), str(ev.get('match_number') or ''), i.get('season') and str(i['season']),
           i.get('venue'), i.get('city'), i['teams'][0], i['teams'][1], i.get('toss', {}).get('winner'), i.get('toss', {}).get('decision'),
           out.get('winner') or out.get('eliminator'), out.get('result'), next(iter(by.items()), (None, None))[0], json.dumps(by), ','.join(pid(p) for p in i.get('player_of_match', [])), i.get('overs'))
    played = [(mid, pid(p), p, t) for t, ps in i['players'].items() for p in ps]
    inns, duels, bats, fields = [], defaultdict(lambda: [0] * 8), {}, defaultdict(int)
    for k, inn in enumerate(m.get('innings', [])):
        if inn.get('super_over'):
            continue
        tot = [0, 0, 0]
        order = []
        for ov in inn.get('overs', []):
            ph = phase(kind, ov['over'], i.get('overs'))
            for b in ov['deliveries']:
                x = b.get('extras', {})
                legal = not ('wides' in x or 'noballs' in x)
                bt, bw, ns = pid(b['batter']), pid(b['bowler']), pid(b['non_striker'])
                for p in (bt, ns):
                    if p not in order:
                        order.append(p)
                        # runs, balls, fours, sixes, how out, bowler, place in the order
                        bats[(k, p)] = [0, 0, 0, 0, None, None, len(order)]
                r = b['runs']['batter']
                d = duels[(k, bt, bw, ph)]
                faced = 'wides' not in x
                four = r == 4 and not b['runs'].get('non_boundary')
                six = r == 6 and not b['runs'].get('non_boundary')
                d[0] += faced; d[1] += r; d[2] += four; d[3] += six; d[4] += faced and r == 0
                d[5] += r + x.get('wides', 0) + x.get('noballs', 0); d[6] += legal
                a = bats[(k, bt)]
                a[0] += r; a[1] += faced; a[2] += four; a[3] += six
                tot[0] += b['runs']['total']; tot[2] += legal
                for w in b.get('wickets', []):
                    who, how = pid(w['player_out']), w['kind']
                    if who in order:
                        bats[(k, who)][4] = how
                    if how not in ('retired hurt', 'retired not out'):
                        tot[1] += 1
                    if how in ('bowled', 'caught', 'lbw', 'caught and bowled', 'stumped', 'hit wicket'):
                        d[7] += 1
                        if who in order:
                            bats[(k, who)][5] = bw
                    for f in w.get('fielders', []):
                        if f.get('name') and not f.get('substitute'):
                            fields[(pid(f['name']), 'stumped' if how == 'stumped' else 'run out' if how == 'run out' else 'caught')] += 1
                    if how == 'caught and bowled':
                        fields[(bw, 'caught')] += 1
        inns.append((mid, k, inn['team'], *tot, 1 if inn.get('declared') else 0))
    return (row, played, inns, [(mid, *k, *v) for k, v in duels.items()], [(mid, *k, *v) for k, v in bats.items()], [(mid, *k, v) for k, v in fields.items()])

def start():
    global Z
    Z = zipfile.ZipFile(ZIP)

if __name__ == '__main__':
    names = [n for n in zipfile.ZipFile(ZIP).namelist() if n.endswith('.json')]
    path = os.path.join(ROOT, 'work.db')
    if os.path.exists(path):
        os.remove(path)
    db = sqlite3.connect(path)
    db.executescript('''
      pragma journal_mode=off; pragma synchronous=off;
      create table match(id text primary key, day text, last text, kind text, level text, event text, stage text, number text, season text, venue text, city text, a text, b text, toss text, chose text, winner text, result text, won_by text, margin text, best text, overs int);
      create table played(match text, player text, name text, team text);
      create table innings(match text, k int, team text, runs int, wickets int, balls int, declared int);
      create table duel(match text, k int, bat text, bowl text, phase int, faced int, runs int, fours int, sixes int, dots int, cost int, legal int, wickets int);
      create table bat(match text, k int, player text, runs int, balls int, fours int, sixes int, how text, bowler text, place int);
      create table fielding(match text, player text, how text, n int);
      create table person(id text primary key, name text, cricinfo text, cricinfo2 text, cricbuzz text);''')
    tables = ['match', 'played', 'innings', 'duel', 'bat', 'fielding']
    n = 0
    with Pool(min(6, os.cpu_count() or 4), start) as pool:
        for got in pool.imap_unordered(one, names, chunksize=60):
            if not got:
                continue
            n += 1
            for t, rows in zip(tables, ([got[0]], *got[1:])):
                if rows:
                    db.executemany(f"insert into {t} values ({','.join('?' * len(rows[0]))})", rows)
    with open(os.path.join(ROOT, 'raw/people.csv'), newline='') as f:
        db.executemany('insert into person values (?,?,?,?,?)', [(r['identifier'], r['unique_name'], r['key_cricinfo'], r['key_cricinfo_2'], r['key_cricbuzz']) for r in csv.DictReader(f)])
    db.executescript('create index pm on played(player); create index mm on played(match); create index dm on duel(match); create index bm on bat(match);')
    db.commit()
    print(n, 'matches', *(f"{t} {db.execute(f'select count(*) from {t}').fetchone()[0]}" for t in tables[1:]))
