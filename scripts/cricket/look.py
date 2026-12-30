"""Prints the best of a few years, to see whether the ratings look like cricket. Usage: look.py <data folder>"""
import sqlite3, sys
d = sqlite3.connect(sys.argv[1] + '/library.db')
for f, y in (('test', 2004), ('test', 2016), ('odi', 2011), ('odi', 2023), ('t20', 2010), ('t20', 2024)):
    for side in ('bat', 'bowl'):
        print(f, y, side, ', '.join(f'{n} {v}{"?" if g else ""}' for n, v, g in d.execute(f"select p.name, r.{side}, r.guess from rating r join player p on p.id=r.player join (select distinct player from squad where level='international' and year=? and format=?) s on s.player=p.id where r.year=? and r.format=? order by 2 desc, p.best desc limit 11", (y, f, y, f))))
print('estimates', d.execute('select format, round(avg(guess),2), count(*) from rating group by 1').fetchall())
