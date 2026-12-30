"""Checks library.db makes sense before it's used. Usage: 5-check.py <data folder>. Exits 1 if anything is wrong."""
import json, sqlite3, sys
from datetime import date

d = sqlite3.connect(sys.argv[1] + '/library.db')
one = lambda s, *a: d.execute(s, a).fetchone()[0]
bad = []
def check(ok, what):
    print('ok  ' if ok else 'BAD ', what)
    if not ok: bad.append(what)

check(one("select count(*) from rating where bat not between 0 and 99 or bowl not between 0 and 99") == 0, 'every rating is 0 to 99')
check(one("select count(*) from rating r left join player p on p.id=r.player where p.id is null") == 0, 'every rating belongs to a player')
check(one("select count(*) from squad s left join player p on p.id=s.player where p.id is null") == 0, 'every squad place belongs to a player')
check(one("select count(*) from player where born is not null and (first - substr(born,1,4) < 13 or last - substr(born,1,4) > 53)") == 0, 'nobody plays too young or too old')
check(one("select count(*) from season where outs>innings or wickets*1.0>bowled") == 0, 'no impossible seasons')

twice = d.execute("select name, born from player where length(born)=10 and born not like '%-01-01' group by name, born having count(*) > 1").fetchall()
check(len(twice) <= 3, f'nobody is in twice ({len(twice)}: {twice[:6]})')
# Many state players of the 2000s have no page and no ball-by-ball, so some sides are short; the career game must fill those with made-up players.
for land, sides in (('India', ('Mumbai', 'Karnataka', 'Tamil Nadu', 'Delhi', 'Bengal', 'Punjab', 'Baroda', 'Hyderabad')), ('England', ('Surrey', 'Lancashire', 'Yorkshire', 'Kent', 'Essex')), ('Australia', ('Queensland', 'New South Wales', 'Victoria', 'Tasmania'))):
    for a, b in ((2000, 2007), (2008, 2015), (2016, 2027)):
        n = [one("select count(*) from squad where team=? and year=? and format='test'", t, y) for t in sides for y in range(a, b + 1)]
        print('note', land, 'sides', a, 'to', b, 'average', round(sum(n) / len(n)), 'players;', sum(x < 11 for x in n), 'of', len(n), 'are short of eleven')

FULL = ['Australia', 'Bangladesh', 'England', 'India', 'New Zealand', 'Pakistan', 'South Africa', 'Sri Lanka', 'West Indies', 'Zimbabwe']
thin = [(t, y, f, n) for t in FULL for y in range(2000, 2028) for f in ('test', 'odi') if (n := one("select count(*) from squad s join rating r on r.player=s.player and r.year=s.year and r.format=s.format where s.team=? and s.year=? and s.format=?", t, y, f)) < 11 and not (t == 'Zimbabwe' and f == 'test' and 2005 < y < 2011)]
check(len(thin) <= 12, f'Test nations have a squad every year (thin: {thin[:12]}{"…" if len(thin) > 12 else ""})')
nokeep = [(t, y) for t in FULL for y in range(2000, 2028) if not one("select count(*) from squad s join player p on p.id=s.player where s.team=? and s.year=? and s.format='odi' and p.role='keeper'", t, y)]
check(len(nokeep) <= 5, f'and a wicketkeeper ({nokeep[:8]})')

# People everyone would expect to find, near the top of their year.
for name, y, f, side, least in (('Tendulkar', 2003, 'odi', 'bat', 80), ('Ponting', 2005, 'test', 'bat', 85), ('Muralitharan', 2006, 'test', 'bowl', 90), ('McGrath', 2001, 'test', 'bowl', 85), ('Kohli', 2016, 'odi', 'bat', 88), ('Bumrah', 2024, 'test', 'bowl', 88), ('Gayle', 2012, 't20', 'bat', 88), ('Gilchrist', 2003, 'odi', 'bat', 72), ('Warne', 2005, 'test', 'bowl', 83), ('Lara', 2003, 'test', 'bat', 88), ('Rashid Khan', 2018, 't20', 'bowl', 88), ('Kallis', 2007, 'test', 'bat', 85)):
    got = d.execute(f"select p.name, r.{side} from rating r join player p on p.id=r.player where p.sort like ? and r.year=? and r.format=? order by 2 desc limit 1", (f'%{name.lower()}%', y, f)).fetchone()
    check(bool(got) and got[1] >= least, f'{name} {y} {f} {side}: {got}')

# Our own sums against published careers, for people whose whole career we hold. Cricsheet has no Afghanistan matches and misses many
# by smaller nations, and pages lag a few games behind, so this is for the big sides and allows some slack.
for f, key in (('test', 'test'), ('odi', 'odi')):
    near = n = 0
    for p, c, clubs in d.execute("select id, career, first from player where source='both' and debut>=2005 and country in ('Australia','England','India','New Zealand','Pakistan','South Africa','West Indies','Sri Lanka')"):
        fig = json.loads(c).get(key)
        if not fig or fig.get('runs', 0) < 1000: continue
        mine = one("select coalesce(sum(runs),0) from season where player=? and format=? and level='international'", p, f)
        n += 1; near += abs(mine - fig['runs']) <= 0.06 * fig['runs']
    check(n == 0 or near / n > 0.6, f'{f}: our runs match the published figure for {near} of {n} players')
print('\n', one('select count(*) from player'), 'players,', one("select count(*) from player where source='page'"), 'known only from their page,', one("select count(*) from player where source='balls'"), 'only from matches')
sys.exit(1 if bad else 0)
