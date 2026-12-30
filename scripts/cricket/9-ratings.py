"""Someone who never played for a country can look better on paper than anyone who did. Brings them back to earth, and works out who is better against what. Run last. Usage: 9-ratings.py <data folder>. Safe to run twice."""
import json, sqlite3, sys

d = sqlite3.connect(sys.argv[1] + '/library.db')
if not d.execute("select 1 from about where key = 'earthed'").fetchone():
    played = {}
    for i, c in d.execute('select id, career from player'):
        c = json.loads(c or '{}')
        m = lambda k: (c.get(k) or {}).get('m') or 0
        played[i] = m('test') + m('odi') * 0.6 + (m('t20i')) * 0.5
    for i, n in d.execute("select player, sum(matches * case format when 'test' then 1 when 'odi' then 0.6 else 0.5 end) from season where level = 'international' group by player"):
        played[i] = max(played.get(i, 0), n or 0)
    rows = []
    for p, y, f, bat, bowl, avg, sr, bavg, econ in d.execute('select player, year, format, bat, bowl, avg, sr, bavg, econ from rating').fetchall():
        short = 1 - min(1, played.get(p, 0) / 15)
        ease = lambda r: r - max(0, r - 60) * 0.55 * short if r else r
        b, w = ease(bat), ease(bowl)
        rows.append((round(b), round(w), avg * (b / bat if bat else 1), sr, bavg * (1 + (bowl - w) / 90 if bowl else 1), econ * (1 + (bowl - w) / 250 if bowl else 1), p, y, f))
    d.executemany('update rating set bat = ?, bowl = ?, avg = ?, sr = ?, bavg = ?, econ = ? where player = ? and year = ? and format = ?', rows)
    d.execute("insert into about values ('earthed', '1')")
    print(len(rows), 'ratings looked at')

# spin: how much better they bat against spin than pace, -1 to 1. lefts: how much better they bowl to left-handers.
d.execute('drop table if exists edge')
d.execute('create table edge (player text primary key, spin real not null, lefts real not null)')
got = {}
for p, side, what, balls, runs, outs in d.execute("select player, side, what, sum(balls), sum(runs), sum(outs) from split where what in ('pace', 'spin', 'left', 'right') group by 1, 2, 3"):
    got.setdefault(p, {})[side, what] = (balls, runs, outs)


def gap(a, b, sign):
    """Runs a wicket against one and the other, pulled to the middle when there's little to go on."""
    if not a or not b:
        return 0
    small = min(a[0], b[0])
    x, y = (a[1] + 60) / (a[2] + 2), (b[1] + 60) / (b[2] + 2)
    return max(-1, min(1, sign * (x - y) / ((x + y) / 2) * 1.6 * small / (small + 400)))


rows = [(p, round(gap(g.get(('bat', 'spin')), g.get(('bat', 'pace')), 1), 2), round(gap(g.get(('bowl', 'left')), g.get(('bowl', 'right')), -1), 2)) for p, g in got.items()]
rows = [r for r in rows if r[1] or r[2]]
d.executemany('insert into edge values (?, ?, ?)', rows)
d.commit()
print(len(rows), 'with an edge; strong or weak against spin:', sum(abs(r[1]) > 0.35 for r in rows))
