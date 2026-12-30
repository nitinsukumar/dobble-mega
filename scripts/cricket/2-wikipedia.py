"""Fetches the Wikipedia article text for cricketers, joined to Cricsheet by ESPNcricinfo ID through Wikidata. Usage: 2-wikipedia.py <data folder>.

Slow on purpose: one request at a time. Carries on from where it stopped. Text from Wikipedia is CC BY-SA.
"""
import csv, gzip, json, os, sqlite3, sys, time, urllib.parse, urllib.request

ROOT = sys.argv[1]
db = sqlite3.connect(os.path.join(ROOT, 'work.db'))
seen = {r[0] for r in db.execute("select cricinfo from person where id in (select player from played) and cricinfo<>'' union select cricinfo2 from person where id in (select player from played) and cricinfo2<>''")}
want = {}
with open(os.path.join(ROOT, 'raw/wikidata.csv'), newline='') as f:
    for r in csv.DictReader(f):
        if r['title'] and not r['gender'].endswith('Q6581072') and (r['ci'] in seen or r['dob'][:4] >= '1960'):
            want[r['title']] = r['ci'] in seen
store = os.path.join(ROOT, 'raw/wikipedia.jsonl')
done = set()
if os.path.exists(store):
    with open(store) as f:
        done = {json.loads(line)['asked'] for line in f}
# People we have ball by ball come first.
todo = sorted((t for t in want if t not in done), key=lambda t: (not want[t], t))
print(len(want), 'wanted', len(todo), 'to fetch', flush=True)
with open(store, 'a') as out:
    for n in range(0, len(todo), 50):
        part = todo[n:n + 50]
        body = urllib.parse.urlencode({'action': 'query', 'prop': 'revisions', 'rvprop': 'content', 'rvslots': 'main', 'rvsection': 0, 'format': 'json', 'formatversion': 2, 'redirects': 1, 'maxlag': 5, 'titles': '|'.join(part)}).encode()
        pause = 0
        for go in range(8):
            time.sleep(pause)
            try:
                req = urllib.request.Request('https://en.wikipedia.org/w/api.php', body, {'User-Agent': 'cricket-stats-builder/1.0', 'Accept-Encoding': 'gzip'})
                with urllib.request.urlopen(req, timeout=60) as r:
                    raw = r.read()
                    got = json.loads(gzip.decompress(raw) if r.headers.get('Content-Encoding') == 'gzip' else raw)
                if 'error' in got:
                    raise RuntimeError(got['error'].get('code'))
                break
            except Exception as e:
                # They say how long to wait; do at least that, and longer each time.
                ask = getattr(e, 'headers', None) and e.headers.get('Retry-After')
                pause = max(int(ask) if ask and ask.isdigit() else 0, 30 * (go + 1))
                print('retry', n, repr(e)[:120], flush=True)
        else:
            sys.exit('stopped: Wikipedia is not answering')
        q = got['query']
        move = {x['from']: x['to'] for k in ('normalized', 'redirects') for x in q.get(k, [])}
        text = {p['title']: p['revisions'][0]['slots']['main']['content'] for p in q['pages'] if p.get('revisions')}
        for t in part:
            to = move.get(move.get(t, t), move.get(t, t))
            out.write(json.dumps({'asked': t, 'title': to, 'text': text.get(to)}) + '\n')
        out.flush()
        if n % 1000 == 0:
            print(n, 'done', flush=True)
        time.sleep(5)
print('finished', flush=True)
