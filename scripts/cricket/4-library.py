"""Builds library.db, the player library the game reads, from work.db. Usage: 4-library.py <data folder>.

Every rating comes from what the player did up to that year (and a little after), pulled towards their career figures,
or towards what's usual for their job when there's little to go on. Ratings with hardly any ball-by-ball behind them are marked as estimates.
"""
import bisect, json, os, re, sqlite3, sys
from collections import Counter, defaultdict

ROOT = sys.argv[1]
FIRST, LAST = 2000, 2027
FULL = ['Australia', 'Bangladesh', 'England', 'India', 'Ireland', 'New Zealand', 'Pakistan', 'South Africa', 'Sri Lanka', 'West Indies', 'Zimbabwe', 'Afghanistan']
FORMAT = {'Test': 'test', 'MDM': 'test', 'ODI': 'odi', 'ODM': 'odi', 'T20': 't20', 'IT20': 't20'}
FORMATS = ('test', 'odi', 't20')

def strength(kind, level, a, b, event, year):
    """How much a run or a wicket here is worth, next to a match between two Test nations."""
    e = event or ''
    if level == 'international':
        n = (a in FULL) + (b in FULL)
        return 1 if n == 2 else 0.74 if n == 1 else 0.46
    if kind == 'T20':
        if 'Indian Premier' in e: return 0.98
        if re.search(r'Big Bash|SA20|Pakistan Super|Hundred|Caribbean Premier|International League|Major League Cricket', e): return 0.9
        if re.search(r'Major Clubs|Nepal|European|Ireland', e): return 0.6
        return 0.8
    if re.search(r'Major|Ireland', e): return 0.55
    # England's one-day cup has been played without its Hundred players since 2021.
    if kind == 'ODM' and year >= 2021 and re.search(r'One-Day Cup$|Royal London', e): return 0.68
    return 0.84

def curve(points):
    xs, ys = zip(*points)
    def f(x):
        if x <= xs[0]: return ys[0]
        if x >= xs[-1]: return ys[-1]
        i = bisect.bisect_right(xs, x)
        return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1])
    return f
BAT = {'test': curve([(0, 5), (5, 15), (15, 35), (25, 52), (35, 68), (45, 82), (52, 90), (62, 99)]), 'odi': curve([(0, 5), (5, 15), (15, 36), (25, 54), (35, 70), (45, 83), (55, 91), (72, 99)]), 't20': curve([(0, 5), (5, 15), (12, 34), (20, 53), (28, 69), (36, 81), (45, 89), (58, 95), (80, 99)])}
BOWL = {'test': curve([(17, 99), (22, 92), (26, 85), (30, 77), (35, 66), (42, 50), (55, 30), (80, 12)]), 'odi': curve([(13, 99), (19, 93), (24, 87), (28, 80), (33, 70), (40, 56), (55, 35), (80, 12)]), 't20': curve([(9, 99), (14, 93), (19, 86), (24, 77), (29, 67), (36, 52), (50, 32), (80, 12)])}
# What's usual for a place in the order, and for a bowler nobody knows much about.
PLACE = {'test': [(5.5, 27), (7.5, 21), (8.5, 14), (12, 8)], 'odi': [(5.5, 26), (7.5, 20), (8.5, 13), (12, 8)], 't20': [(4.5, 22), (6.5, 18), (8.5, 12), (12, 7)]}
USUAL = {'test': (39, 3.3), 'odi': (37, 5.2), 't20': (30, 8.2)}

db = sqlite3.connect(os.path.join(ROOT, 'work.db'))
q = lambda s, *a: db.execute(s, a)
match = {}
for i, day, kind, level, event, venue, a, b in q('select id, day, kind, level, event, venue, a, b from match'):
    match[i] = (int(day[:4]), FORMAT[kind], level, strength(kind, level, a, b, event, int(day[:4])), venue, a, b)
people = {r[0]: r for r in q('select id, name, full_name, wiki, born, country, birth_place, hand, arm, bowls, role, height, clubs, figures, spans, in_balls from who')}
names = dict(q('select id, name from person'))

# Whose ground is it? The side that plays there most, if it's well clear of the next one.
at = defaultdict(Counter)
for y, f, level, s, venue, a, b in match.values():
    if level == 'international':
        at[venue].update((a, b))
home_of = {}
for v, c in at.items():
    first, second = (c.most_common(2) + [(None, 0)])[:2]
    if first[1] >= 2 and first[1] >= 1.5 * second[1]: home_of[v] = first[0]

# season[(player, year, format)][level] = batting: matches, innings, outs, runs, balls, fours, sixes; bowling: balls, cost, wickets, five-fors; fielding: caught, stumped
Z = lambda: [0] * 13
season = defaultdict(lambda: {'i': Z(), 'c': Z()})
worth = defaultdict(lambda: [0.0] * 9)  # runs, outs, balls, real runs; cost, wickets, balls, real cost; matches
places, squad, team_of, kept = defaultdict(list), Counter(), {}, Counter()
for m, p, t in q('select match, player, team from played'):
    y, f, level, s, *_ = match[m]
    season[(p, y, f)][level[0]][0] += 1
    worth[(p, y, f)][8] += 1
    squad[(t, y, f, level[0], p)] += 1
    team_of[(m, p)] = t
splits = defaultdict(lambda: [0] * 4)  # (player, format, side, what) -> balls, runs, outs, dots
for m, k, p, runs, balls, fours, sixes, how, bowler, place in q('select match, k, player, runs, balls, fours, sixes, how, bowler, place from bat'):
    y, f, level, s, venue, a, b = match[m]
    out = how is not None and how not in ('retired hurt', 'retired not out')
    r = season[(p, y, f)][level[0]]
    for j, v in ((1, 1), (2, out), (3, runs), (4, balls), (5, fours), (6, sixes)): r[j] += v
    w = worth[(p, y, f)]
    w[0] += runs * s; w[1] += out; w[2] += balls; w[3] += runs * s ** 0.35
    places[(p, f)].append(place)
    if out: splits[(p, f, 'out', how)][2] += 1
    if level == 'international' and venue in home_of:
        v = splits[(p, f, 'bat', 'home' if home_of[venue] == team_of.get((m, p)) else 'away')]
        v[0] += balls; v[1] += runs; v[2] += out
spin = {i: r[9] in ('offspin', 'legspin', 'orthodox', 'wrist') if r[9] else None for i, r in people.items()}
haul = Counter()
for m, k, bt, bw, ph, faced, runs, dots, cost, legal, wkts in q('select match, k, bat, bowl, phase, faced, runs, dots, cost, legal, wickets from duel'):
    y, f, level, s, *_ = match[m]
    r = season[(bw, y, f)][level[0]]
    r[7] += legal; r[8] += cost; r[9] += wkts
    haul[(m, k, bw)] += wkts
    w = worth[(bw, y, f)]
    w[4] += cost / s; w[5] += wkts; w[6] += legal; w[7] += cost / s ** 0.35
    for key in ((bt, f, 'bat', f'phase{ph}'),) + (((bt, f, 'bat', 'spin' if spin[bw] else 'pace'),) if spin.get(bw) is not None else ()):
        v = splits[key]; v[0] += faced; v[1] += runs; v[2] += wkts; v[3] += dots
    left = people.get(bt, [None] * 16)[7]
    for key in ((bw, f, 'bowl', f'phase{ph}'),) + (((bw, f, 'bowl', 'left' if left == 'L' else 'right'),) if left else ()):
        v = splits[key]; v[0] += legal; v[1] += cost; v[2] += wkts; v[3] += dots
for (m, k, p), n in haul.items():
    if n >= 5:
        y, f, level, *_ = match[m]
        season[(p, y, f)][level[0]][10] += 1
for m, p, how, n in q('select match, player, how, n from fielding'):
    y, f, level, *_ = match[m]
    r = season.get((p, y, f))
    if r and how != 'run out': r[level[0]][12 if how == 'stumped' else 11] += n
    if how == 'stumped': kept[p] += n

# How fast runs came, year by year, so a strike rate from 2003 isn't judged by 2026.
pace = {}
for f in FORMATS:
    tot = {y: [0, 0, 0, 0] for y in range(FIRST, LAST + 1)}
    for (p, y, g), w in worth.items():
        if g == f:
            for d in (-1, 0, 1):
                if y + d in tot:
                    for j, v in enumerate((w[3], w[2], w[7], w[6])): tot[y + d][j] += v
    good = [y for y in tot if tot[y][1] > 20000]
    for y in tot:
        t = tot[min(good, key=lambda g: abs(g - y))]
        pace[(f, y)] = (100 * t[0] / t[1], 6 * t[2] / t[3])

def career(fig, f):
    """Career figures to lean on, turned into what they'd be worth against Test nations."""
    for k, s in {'test': (('test', 1), ('fc', 0.82)), 'odi': (('odi', 1), ('la', 0.84)), 't20': (('t20', 0.85), ('t20i', 0.95))}[f]:
        c = fig.get(k)
        if c and c.get('m', 0) >= (5 if s == 1 else 3): return c, s
    for k, s in {'test': (('test', 1), ('odi', 0.95), ('la', 0.75)), 'odi': (('odi', 1), ('test', 0.9), ('fc', 0.75)), 't20': (('t20i', 0.95), ('odi', 0.68), ('la', 0.6), ('fc', 0.5))}[f]:
        c = fig.get(k)
        if c: return c, s
    return None, 1

def settle(c, s, usual_avg, usual_bowl):
    """A career average, pulled towards the usual when it rests on only a few outs or wickets."""
    avg = bavg = None
    if c.get('avg'):
        n = c.get('runs', 0) / c['avg']
        avg = (c['avg'] * s * n + usual_avg * 12) / (n + 12)
    if c.get('bavg') and c.get('wkts'):
        bavg = (c['bavg'] / s * c['wkts'] + usual_bowl * 22) / (c['wkts'] + 22)
    return avg, bavg

def ages(born, y):
    return y - int(born[:4]) if born else 27

def curve_age(a, bowling):
    peak = 28 if bowling else 29.5
    return max(0.78, 1 - (0.0016 if a < peak else 0.0011) * (a - peak) ** 2)

sided = defaultdict(Counter)
for (t, y, f, l, p), n in squad.items():
    if l == 'i': sided[p][t in FULL] += n
def small(p, r):
    c = sided.get(p)
    if c: return c[False] > c[True]
    return bool(r and r[5] and json.loads(r[14]) and not any(n in r[5] for n in FULL))

active, by = defaultdict(set), defaultdict(dict)
for (p, y, f), w in worth.items():
    active[p].add(y); by[(p, f)][y] = w

rows, rated = [], {}
everyone = set(active) | set(people)
span = {}
for p in everyone:
    r = people.get(p)
    born = r[4] if r else None
    ys = set(active.get(p, ()))
    if r:
        for name, got in json.loads(r[12]):
            for s, e in got: ys.update((s, min(e, LAST) if e else 2026 if ages(born, 2026) < 41 else s))
        for s, e in json.loads(r[14]).values(): ys.update((s, e or s))
    ys = {y for y in ys if born is None or 14 <= ages(born, y) <= 52}
    if not ys: continue
    lo, hi = min(ys), max(ys)
    # Next year hasn't been played: whoever was playing at the end of this one carries on.
    if hi == 2026 and ages(born, LAST) < 42: hi = LAST
    if hi < FIRST or lo > LAST: continue
    span[p] = (max(lo, FIRST), hi, lo)

for p, (lo, hi, debut) in span.items():
    r = people.get(p)
    fig = json.loads(r[13]) if r else {}
    born, role = (r[4], r[10]) if r else (None, None)
    for f in FORMATS:
        seen = by.get((p, f), {})
        fc, fs = career(fig, f)
        # Runs and wickets for a smaller nation were mostly against other smaller nations.
        if fc and small(p, r): fs *= 0.6
        if not seen and not fc: continue
        pl = places.get((p, f))
        place = sum(pl) / len(pl) if pl else {'bowler': 10, 'allrounder': 6.5, 'keeper': 6, 'batter': 3.5}.get(role, 7)
        base_avg = next(v for top, v in PLACE[f] if place <= top)
        ks = 22
        own, ownb = settle(fc, fs, base_avg, USUAL[f][0]) if fc else (None, None)
        if own is not None and fc.get('m', 0) >= 5:
            base_avg, ks = own, min(24, 14 + fc['m'] / 6)
        ub, ue = USUAL[f]
        base_bowl, kw = ub, 30
        balls_pm = 0
        if fc and fc.get('bavg') and fc.get('wkts', 0) >= 8:
            base_bowl, kw = ownb, min(32, 18 + fc['wkts'] / 12)
        if fc and fc.get('balls') and fc.get('m'): balls_pm = fc['balls'] / fc['m']
        econ0 = None
        if fc and fc.get('bavg') and fc.get('balls') and fc.get('wkts'): econ0 = fc['bavg'] * fc['wkts'] / fc['balls'] * 6
        for y in range(lo, hi + 1):
            w = [0.0] * 9
            for z, v in seen.items():
                g = 0.72 ** (y - z) if z <= y else 0.45 ** (z - y)
                for j in range(9): w[j] += v[j] * g
            sr_n, ec_n = pace[(f, y)]
            a = ages(born, y)
            # The less there is to go on for this year, the more age has to say.
            thin = 10 / (10 + w[1])
            avg = (w[0] + base_avg * (1 + (curve_age(a, False) - 0.95) * thin) * ks) / (w[1] + ks)
            sr0 = sr_n * (1 if place < 7.5 else 0.86)
            sr = (100 * w[3] + sr0 * 90) / (w[2] + 90)
            thinb = 10 / (10 + w[5])
            bavg = (w[4] + base_bowl / (1 + (curve_age(a, True) - 0.95) * thinb) * kw) / (w[5] + kw)
            e0 = econ0 / (fs ** 0.35) if econ0 else max(ue, ec_n) * 1.03
            econ = 6 * (w[7] + e0 / 6 * 240) / (w[6] + 240)
            pm = w[6] / w[8] if w[8] > 3 else balls_pm or (w[6] / w[8] if w[8] else 0)
            bat = BAT[f](avg if f == 'test' else avg * (sr / sr_n) ** 0.7 if f == 'odi' else min(avg, 45) * (sr / sr_n) ** 2)
            full = {'test': 90, 'odi': 36, 't20': 15}[f]
            bowl = BOWL[f](bavg if f == 'test' else bavg * (econ / ec_n) ** (1 if f == 'odi' else 1.5))
            use = min(1, pm / full)
            bowl = bowl * (0.45 + 0.55 * use) if use > 0.06 else min(bowl * 0.4, 20)
            guess = 1 if w[8] < {'test': 3, 'odi': 5, 't20': 6}[f] else 0
            rated[(p, y, f)] = (round(bat), round(bowl), round(avg, 1), round(sr, 1), round(bavg, 1), round(econ, 2), guess, round(pm, 1))

path = os.path.join(ROOT, 'library.db')
new = path + '.new'
if os.path.exists(new): os.remove(new)
out = sqlite3.connect(new)
out.executescript('''pragma journal_mode=off; pragma synchronous=off;
  create table player(id text primary key, name text, sort text, full_name text, born text, country text, birth_place text, hand text, arm text, bowls text, role text, height int, first int, last int, debut int, best int, source text, career text, clubs text) without rowid;
  create table rating(player text, year int, format text, bat int, bowl int, avg real, sr real, bavg real, econ real, guess int, load real, primary key(player, year, format)) without rowid;
  create table season(player text, year int, format text, level text, matches int, innings int, outs int, runs int, balls int, fours int, sixes int, bowled int, cost int, wickets int, fives int, caught int, stumped int, primary key(player, year, format, level)) without rowid;
  create table split(player text, format text, side text, what text, balls int, runs int, outs int, dots int, primary key(player, format, side, what)) without rowid;
  create table squad(team text, level text, year int, format text, player text, matches int, sure int, primary key(team, year, format, player)) without rowid;
  create table about(key text primary key, value text);''')
def plays_for(p, r):
    """The nation they've turned out for most, by our matches, or what their page says."""
    c = nation.get(p)
    if c: return c.most_common(1)[0][0]
    if r and r[5]:
        return next((n for n in sorted(at_nations, key=len, reverse=True) if n in r[5]), re.split(r',| and |/', r[5])[0][:40] or None)
    return None
nation = defaultdict(Counter)
for (t, y, f, l, p), n in squad.items():
    if l == 'i' and 'XI' not in t: nation[p][t] += n
at_nations = {t for c in nation.values() for t in c}
from_place = {'India': 'India', 'Pakistan': 'Pakistan', 'Australia': 'Australia', 'England': 'England', 'Sri Lanka': 'Sri Lanka', 'South Africa': 'South Africa', 'New Zealand': 'New Zealand', 'Bangladesh': 'Bangladesh', 'Zimbabwe': 'Zimbabwe', 'Ireland': 'Ireland', 'Afghanistan': 'Afghanistan', 'Scotland': 'Scotland', 'Wales': 'England', 'Barbados': 'West Indies', 'Jamaica': 'West Indies', 'Trinidad': 'West Indies', 'Guyana': 'West Indies', 'Antigua': 'West Indies', 'Saint Lucia': 'West Indies', 'Grenada': 'West Indies'}
who = []
for p, (lo, hi, debut) in span.items():
    r = people.get(p)
    who.append((p, r, lo, hi, debut))
peak = defaultdict(int); tops = defaultdict(lambda: [0, 0])
for (p, y, f), v in rated.items():
    # Two trades count for more than one, a little.
    s = max(v[0], v[1]) + max(0, min(v[0], v[1]) - 45) * 0.15
    peak[p] = max(peak[p], round(s))
    tops[p][0] = max(tops[p][0], v[0]); tops[p][1] = max(tops[p][1], v[1])
for p, r, lo, hi, debut in who:
    role = r[10] if r else None
    b, w = tops[p]
    if kept[p] >= 3: role = 'keeper'
    # A page's word for the role stands unless the figures plainly disagree.
    if role in (None, 'bowler', 'batter') and b >= 55 and w >= 55: role = 'allrounder'
    if role is None: role = 'bowler' if w > b else 'batter'
    country = plays_for(p, r) or next((n for k, n in from_place.items() if r and r[6] and k in r[6]), None)
    full = r[1] if r else names.get(p, p)
    sort = re.sub(r'[^a-z ]', '', full.lower() + ' ' + (names.get(p, '')).lower())
    out.execute(f"insert into player values ({','.join('?' * 19)})", (p, full, sort, r[2] if r else None, r[4] if r else None, country, r[6] if r else None, r[7] if r else None, r[8] if r else None, r[9] if r else None, role, r[11] if r else None, lo, hi, debut, peak[p], 'both' if r and r[15] else 'page' if r else 'balls', r[13] if r else '{}', r[12] if r else '[]'))
known = set(span)
out.executemany(f"insert into rating values ({','.join('?' * 11)})", ((*k, *v) for k, v in rated.items()))
out.executemany(f"insert into season values ({','.join('?' * 17)})", ((p, y, f, 'international' if l == 'i' else 'club', *v) for (p, y, f), d in season.items() if p in known for l, v in d.items() if v[0]))
out.executemany(f"insert into split values ({','.join('?' * 8)})", ((*k, *v) for k, v in splits.items() if k[0] in known))
sides = {}
for (t, y, f, l, p), n in squad.items():
    if p in known: sides[(t, y, f, p)] = ('international' if l == 'i' else 'club', n, 1)
# The gaps: internationals between their first and last match, from their pages, where we hold no ball-by-ball for that side.
played_years = Counter((t, y, f) for (t, y, f, l, p) in squad if l == 'i')
for p, r in people.items():
    if p not in span: continue
    c = plays_for(p, r)
    for k, f in (('test', 'test'), ('odi', 'odi'), ('t20i', 't20')):
        s = json.loads(r[14]).get(k)
        if s and c:
            for y in range(max(s[0], FIRST), min(s[1] or s[0], LAST) + 1):
                if y <= 2004 or played_years[(c, y, f)] == 0: sides.setdefault((c, y, f, p), ('international', 0, 0))
# State and county sides the same way, up to when each one's ball-by-ball starts.
club_first = {}
for (t, y, f, l, p) in squad:
    if l == 'c': club_first[(t, f)] = min(y, club_first.get((t, f), 9999))
club_names = {t for t, f in club_first}
# States and counties play every format, even where we only hold their T20s. League franchises don't.
states = {t for t, f in club_first if f != 't20'} | {t for a, b in q("select a, b from match where event = 'Syed Mushtaq Ali Trophy'") for t in (a, b)}
for p, r in people.items():
    if p not in span: continue
    for name, got in json.loads(r[12]):
        if name not in club_names: continue
        for s, e in got:
            for y in range(max(s, FIRST), min(e or 2026, LAST) + 1):
                for f in FORMATS:
                    if y < club_first.get((name, f), 9999 if name in states else 0) and (p, y, f) in rated and (f != 't20' or y >= 2003):
                        sides.setdefault((name, y, f, p), ('club', 0, 0))
# Next year's sides are this year's, less anyone who'd be past it.
for (t, y, f, p), v in list(sides.items()):
    if y == 2026 and span[p][1] == LAST: sides[(t, LAST, f, p)] = (v[0], v[1], 0)
out.executemany('insert into squad values (?,?,?,?,?,?,?)', ((t, v[0], y, f, p, v[1], v[2]) for (t, y, f, p), v in sides.items()))
last_day = q('select max(last) from match').fetchone()[0]
out.executemany('insert into about values (?,?)', [('matches', str(len(match))), ('upto', last_day), ('built', __import__('datetime').date.today().isoformat())])
out.executescript('create index pr on rating(year, format); create index sq on squad(player); create index pb on player(best); vacuum; analyze;')
out.commit(); out.close(); os.replace(new, path)
print(len(span), 'players', len(rated), 'ratings', len(sides), 'squad places', f'{os.path.getsize(path) / 1e6:.0f} MB')
