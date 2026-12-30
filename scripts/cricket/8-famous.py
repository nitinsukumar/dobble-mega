"""Puts famous matches in library.db, stopped at the ball where the player takes over. Run after 7-names.py. Usage: 8-famous.py <data folder>.

<data folder>/famous.txt says which matches, whose shoes you're in and where it starts. Everything else comes from the ball-by-ball record.
"""
import json, os, sqlite3, sys, zipfile

ROOT = sys.argv[1]
lib = sqlite3.connect(os.path.join(ROOT, 'library.db'))
z = zipfile.ZipFile(os.path.join(ROOT, 'raw/male.zip'))
NAMES = dict(lib.execute('select id, name from player'))
KIND = {'Test': 'test', 'MDM': 'test', 'ODI': 'odi', 'ODM': 'odi', 'T20': 't20', 'IT20': 't20'}
HOW = {'bowled': 'bowled', 'lbw': 'lbw', 'caught': 'caught', 'caught and bowled': 'caught', 'stumped': 'stumped', 'run out': 'run out', 'hit wicket': 'hit wicket'}
CREDIT = {'bowled', 'lbw', 'caught', 'caught and bowled', 'stumped', 'hit wicket'}


def replay(info, inn, stop, side, target, who, nxt=None):
    """The book after `stop` balls. `nxt` is the ball about to be bowled."""
    sur = lambda n: (NAMES.get(who[n], n).split(' ', 1) + [n])[1]
    b = {'side': side, 'runs': 0, 'wickets': 0, 'balls': 0, 'extras': {'wide': 0, 'no-ball': 0, 'bye': 0, 'leg bye': 0}, 'bat': [], 'bowl': [], 'striker': None, 'partner': None, 'bowler': None, 'last': None, 'next': None,
         'stand': {'runs': 0, 'balls': 0}, 'falls': [], 'overs': [], 'target': target, 'age': 0, 'over': [], 'free': False, 'why': None}
    bat, bowl = {}, {}

    def batter(n):
        if n not in bat:
            bat[n] = {'id': who[n], 'runs': 0, 'balls': 0, 'fours': 0, 'sixes': 0, 'out': None, 'how': None}
            b['bat'].append(bat[n])
        elif bat[n]['out'] == 'retired hurt':
            bat[n]['out'] = None
        return bat[n]
    was = None
    for n, (over, d) in enumerate(inn[:stop]):
        if over != was:
            b['over'], start, was = [], b['runs'], over
            legal = 0
        x = d.get('extras', {})
        s, _ = batter(d['batter']), batter(d['non_striker'])
        w = bowl.get(d['bowler'])
        if not w:
            w = bowl[d['bowler']] = {'id': who[d['bowler']], 'balls': 0, 'runs': 0, 'wickets': 0, 'maidens': 0, 'extras': 0, 'over': 0}
            b['bowl'].append(w)
        if not b['over']:
            w['over'] = 0
        r = d['runs']
        ok = 'wides' not in x and 'noballs' not in x
        b['runs'] += r['total']
        b['stand']['runs'] += r['total']
        for k, name in (('wides', 'wide'), ('noballs', 'no-ball'), ('byes', 'bye'), ('legbyes', 'leg bye')):
            b['extras'][name] += x.get(k, 0)
        s['runs'] += r['batter']
        if 'wides' not in x:
            s['balls'] += 1
            b['stand']['balls'] += 1
        if r['batter'] in (4, 6) and not r.get('non_boundary'):
            s['fours' if r['batter'] == 4 else 'sixes'] += 1
        cost = r['batter'] + x.get('wides', 0) + x.get('noballs', 0)
        w['runs'] += cost
        w['over'] += cost
        if ok:
            b['balls'] += 1
            b['age'] += 1
            w['balls'] += 1
            legal += 1
        else:
            w['extras'] += 1
        outs = d.get('wickets', [])
        kind = 'wide' if 'wides' in x else 'no-ball' if 'noballs' in x else 'bye' if 'byes' in x else 'leg bye' if 'legbyes' in x else None
        b['over'].append({'runs': r['total'] - (0 if ok else 1), 'out': any(o['kind'] in HOW for o in outs), 'extra': kind})
        for o in outs:
            line = batter(o['player_out'])
            if o['kind'] not in HOW:
                line['out'] = 'retired hurt'
                continue
            by, f = sur(d['bowler']), [sur(q['name']) if q.get('name') in who else 'sub' for q in o.get('fielders', [])]
            line['how'] = HOW[o['kind']]
            line['out'] = {'bowled': f'b {by}', 'lbw': f'lbw b {by}', 'caught': f'c {(f or ["sub"])[0]} b {by}', 'caught and bowled': f'c & b {by}', 'stumped': f'st †{(f or ["sub"])[0]} b {by}', 'run out': 'run out' + (f' ({f[0]})' if f else ''), 'hit wicket': f'hit wicket b {by}'}[o['kind']]
            b['wickets'] += 1
            b['falls'].append({'runs': b['runs'], 'balls': b['balls'], 'id': line['id']})
            b['stand'] = {'runs': 0, 'balls': 0}
            if o['kind'] in CREDIT:
                w['wickets'] += 1
        ends = n + 1 == len(inn) or inn[n + 1][0] != over
        if ends:
            b['overs'].append(b['runs'] - start)
            b['last'] = who[d['bowler']]
            if w['over'] == 0 and legal >= 6:
                w['maidens'] += 1
    if nxt:
        over, d = nxt
        batter(d['batter']), batter(d['non_striker'])
        b['striker'], b['partner'] = who[d['batter']], who[d['non_striker']]
        if over == was:
            b['bowler'] = who[d['bowler']]
        else:
            b['balls'] = over * 6
    b['age'] %= 480
    return b, bat, bowl


rows = []
for text in open(os.path.join(ROOT, 'famous.txt'), encoding='utf8'):
    if text.startswith('#') or not text.strip():
        continue
    mid, title, side, hero, k, at, goal, when = text.strip().split('|')
    k = int(k)
    j = json.loads(z.read(mid + '.json'))
    info = j['info']
    teams = info['teams']
    who = info['registry']['people']
    kind = KIND[info['match_type']]
    inns = [i for i in j['innings'] if not i.get('super_over')]
    balls = [[(o['over'], d) for o in i['overs'] for d in o['deliveries']] for i in inns]
    assert side in teams and hero in info['players'][side], (mid, title, hero, info['players'].get(side))
    cur = balls[k]
    if at[0] == 'o':
        n = next(n for n, (o, d) in enumerate(cur) if o >= int(at[1:]))
    else:
        got = 0
        for n, (o, d) in enumerate(cur):
            got += sum(1 for w in d.get('wickets', []) if w['kind'] in HOW)
            if got >= int(at[1:]):
                n += 1
                break
    us = teams.index(side)
    # Everyone in the order they really batted, then the rest.
    order = {t: [] for t in teams}
    for i, inn in [(k, inns[k])] + list(enumerate(inns)):
        for _, d in balls[i]:
            for p in (d['batter'], d['non_striker']):
                if p not in order[inn['team']]:
                    order[inn['team']].append(p)
    for t in teams:
        order[t] += [p for p in info['players'][t] if p not in order[t]]
        order[t] = [p for p in order[t] if p in info['players'][t]]
    book, total = [], {0: 0, 1: 0}
    for i in range(k):
        s = teams.index(inns[i]['team'])
        b, _, _ = replay(info, balls[i], len(balls[i]), s, None, who)
        b['why'] = 'declared' if inns[i].get('declared') else 'all out' if b['wickets'] >= 10 else 'overs'
        b['striker'] = b['partner'] = b['bowler'] = None
        book.append(b)
        total[s] += b['runs']
    s = teams.index(inns[k]['team'])
    last = k == (3 if kind == 'test' else 1)
    target = inns[k].get('target', {}).get('runs') or total[1 - s] - total[s] + 1 if last else None
    overs = 90 if kind == 'test' else int(inns[k].get('target', {}).get('overs') or info.get('overs') or 50)
    if n:
        b, bat, bowl = replay(info, cur, n, s, target, who, cur[n])
        # At the start of an over the ball goes to you, if that's who really had it.
        if b['bowler'] is None and cur[n][1]['bowler'] == hero:
            b['bowler'], b['over'] = who[hero], []
            line = next((x for x in b['bowl'] if x['id'] == who[hero]), None)
            if line:
                line['over'] = 0
            else:
                b['bowl'].append({'id': who[hero], 'balls': 0, 'runs': 0, 'wickets': 0, 'maidens': 0, 'extras': 0, 'over': 0})
        if b['bowler'] is None:
            b['over'] = []
        book.append(b)
    left = sum(1 for i in range(k, len(balls)) for _, d in balls[i][n if i == k else 0:] if not {'wides', 'noballs'} & set(d.get('extras', {})))
    if kind == 'test' and goal == 'win':
        left += 72
    end, bat, bowl = replay(info, cur, len(cur), s, target, who)
    o = info['outcome']
    real = f"{o['winner']} won by " + (f"{o['by']['runs']} run{'s' * (o['by']['runs'] != 1)}" if 'runs' in o['by'] else f"{o['by']['wickets']} wicket{'s' * (o['by']['wickets'] != 1)}") if 'winner' in o and 'by' in o else 'It was a draw' if o.get('result') == 'draw' else f"It was a tie, and {o.get('eliminator') or o.get('winner')} won the decider" if o.get('eliminator') or o.get('winner') else 'It was a tie'
    did = []
    if hero in bat:
        did.append(f"{bat[hero]['runs']}{'' if bat[hero]['out'] else '*'} from {bat[hero]['balls']} balls")
    elif hero in bowl:
        did.append(f"{bowl[hero]['wickets']} for {bowl[hero]['runs']}")
    toss = info['toss']
    ground = info['venue'].split(',')[0]
    pitch = next((r[0] for r in lib.execute('select pitch from ground where name = ? or name like ?', (ground, ground + '%'))), 'true')
    data = {'id': mid, 'title': title, 'year': int(info['dates'][0][:4]), 'day': info['dates'][-1], 'kind': kind, 'overs': overs, 'event': info.get('event', {}).get('name', ''), 'stage': info.get('event', {}).get('stage', ''), 'ground': ground, 'pitch': pitch, 'sky': 'night' if when == 'night' else 'sun',
            'side': us, 'me': who[hero], 'goal': goal, 'real': real, 'did': ', '.join(did), 'left': left, 'toss': {'won': teams.index(toss['winner']), 'chose': 'bat' if toss['decision'] == 'bat' else 'bowl'},
            'teams': [{'name': t, 'ids': [who[p] for p in order[t]], 'names': order[t]} for t in teams], 'innings': book}
    # The books must balance.
    for b in book:
        assert b['runs'] == sum(x['runs'] for x in b['bat']) + sum(b['extras'].values()), (title, 'runs')
        assert b['wickets'] == len(b['falls'])
    now = book[-1] if n else None
    print(f"{title[:34]:34} {info['dates'][0]} {kind:4} {teams[s][:13]:13}", f"{now['runs']}/{now['wickets']} ({now['balls'] // 6}.{now['balls'] % 6})" if now else 'from the start', 'target', target, 'left', left, 'in' if now and who[hero] in (now['striker'], now['partner']) else 'ball' if now and now['bowler'] == who[hero] else '-', '|', data['did'], '|', real)
    rows.append((mid, len(rows), json.dumps(data, ensure_ascii=False)))
lib.execute('drop table if exists famous')
lib.execute('create table famous (id text primary key, place integer not null, data text not null)')
lib.executemany('insert into famous values (?, ?, ?)', rows)
lib.commit()
print(len(rows), 'matches,', sum(len(r[2]) for r in rows) // 1024, 'KB')
missing = [(json.loads(r[2])['title'], i) for r in rows for t in json.loads(r[2])['teams'] for i in t['ids'] if i not in NAMES]
print('not in the library:', missing)
