"""Adds to library.db: where everyone bats, what each ground is like, and the real tours and tournaments year by year.
Usage: 6-fixtures.py <data folder>, after 4-library.py."""
import json, os, re, sqlite3, sys
from collections import Counter, defaultdict

ROOT = sys.argv[1]
FORMAT = {'Test': 'test', 'MDM': 'test', 'ODI': 'odi', 'ODM': 'odi', 'T20': 't20', 'IT20': 't20'}
w = sqlite3.connect(os.path.join(ROOT, 'work.db'))
out = sqlite3.connect(os.path.join(ROOT, 'library.db'))
known = {r[0] for r in out.execute('select id from player')}
out.executescript('''
  drop table if exists place; drop table if exists ground; drop table if exists series;
  create table place(player text, format text, place real, innings int, primary key(player, format)) without rowid;
  create table ground(name text primary key, city text, home text, matches int, spin real, runs real, pitch text) without rowid;
  create table series(id integer primary key, year int, start text, format text, name text, a text, b text, n int, home text, grounds text, cup int, sides text);''')

# Where they bat: the middle of all their innings, since a nightwatcher's one innings shouldn't count for much.
places = defaultdict(list)
for p, kind, place in w.execute('select b.player, m.kind, b.place from bat b join match m on m.id = b.match'):
    if p in known:
        places[(p, FORMAT[kind])].append(place)
def middle(v):
    v = sorted(v)
    cut = len(v) // 5
    v = v[cut:len(v) - cut] or v
    return sum(v) / len(v)
out.executemany('insert into place values (?,?,?,?)', [(*k, round(middle(v), 2), len(v)) for k, v in places.items()])

# One name for each ground: scorecards add the city, or change the ending, over the years.
def plain(v, city):
    n = v.split(' (')[0]
    parts = [x.strip() for x in n.split(',')]
    return parts[0] if len(parts[0]) > 4 else n
bowls = dict(out.execute('select id, bowls from player'))
SPIN = ('offspin', 'legspin', 'orthodox', 'wrist')
spun, all_w = Counter(), Counter()
for m, b, n in w.execute('select match, bowl, sum(wickets) from duel group by match, bowl'):
    if bowls.get(b):
        all_w[m] += n
        if bowls[b] in SPIN:
            spun[m] += n
runs, balls = Counter(), Counter()
for m, r, b in w.execute('select match, sum(runs), sum(balls) from innings group by match'):
    runs[m], balls[m] = r, b
usual = {}
for kind in FORMAT:
    ids = [r[0] for r in w.execute("select id from match where kind = ? and level = 'international'", (kind,))]
    usual[kind] = (sum(runs[i] for i in ids) / max(1, sum(balls[i] for i in ids)))
g = defaultdict(lambda: [Counter(), Counter(), 0, 0, 0, []])
for i, kind, v, city, a, b in w.execute("select id, kind, venue, city, a, b from match where level = 'international'"):
    x = g[plain(v, city)]
    x[0][city or ''] += 1
    x[1].update((a, b)); x[2] += 1; x[3] += spun[i]; x[4] += all_w[i]
    if balls[i] > 100: x[5].append(runs[i] / balls[i] / usual[kind])
rows, home_of = [], {}
share = sum(spun.values()) / sum(all_w.values())
for name, (cities, teams, n, sp, wk, pace) in g.items():
    first, second = (teams.most_common(2) + [(None, 0)])[:2]
    home = first[0] if n >= 2 and first[1] >= 1.5 * second[1] else None
    home_of[name] = home
    spin = (sp + 20 * share) / (wk + 20)
    r = (sum(pace) + 4) / (len(pace) + 4)
    pitch = 'turning' if spin > 0.46 else 'lively' if spin < 0.245 else 'true'
    rows.append((name, next((c for c, _ in cities.most_common() if c), ''), home, n, round(spin, 3), round(r, 3), pitch))
out.executemany('insert into ground values (?,?,?,?,?,?,?)', rows)

# The calendar. Matches between two sides close together make a tour; three or more sides make a tournament.
events = defaultdict(list)
for i, day, kind, event, venue, city, a, b in w.execute("select id, day, kind, event, venue, city, a, b from match where level = 'international' order by day"):
    f = FORMAT[kind]
    e = re.sub(r'\s*\(.*?\)', '', event or '').strip()
    events[(int(day[:4]), f, e or ' v '.join(sorted((a, b))))].append((day, plain(venue, city), a, b))
made = []
for (year, f, e), ms in events.items():
    sides = sorted({t for m in ms for t in m[2:4]})
    if len(sides) >= 3 and len(ms) >= 4 and e != 'ICC World Test Championship':
        made.append((year, ms[0][0], f, e, None, None, len(ms), None, json.dumps(list(dict.fromkeys(m[1] for m in ms))[:12]), 1, json.dumps(sides)))
        continue
    pairs = defaultdict(list)
    for m in ms:
        pairs[tuple(sorted(m[2:4]))].append(m)
    for (a, b), these in pairs.items():
        homes = Counter(home_of.get(m[1]) for m in these)
        home = next((h for h, _ in homes.most_common() if h in (a, b)), None)
        made.append((year, these[0][0], f, e, a, b, len(these), home, json.dumps([m[1] for m in these]), 0, None))
made.sort(key=lambda r: r[1])
out.executemany('insert into series(year, start, format, name, a, b, n, home, grounds, cup, sides) values (?,?,?,?,?,?,?,?,?,?,?)', made)
out.execute('create index sy on series(year)')
out.commit()
print(len(places), 'places', len(rows), 'grounds', Counter(r[6] for r in rows), len(made), 'series')
