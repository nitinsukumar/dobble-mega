"""Reads each player's Wikipedia box into work.db's `who` table. Usage: 3-people.py <data folder>."""
import csv, html, json, os, re, sqlite3, sys
from collections import Counter

ROOT = sys.argv[1]

def box(text):
    """The cricketer infobox as {field: value}, splitting only on bars that aren't inside a link or a template."""
    m = re.search(r'\{\{\s*infobox\s+cricketer\b', text or '', re.I) or re.search(r'\{\{\s*infobox\s+cricket biography\b', text or '', re.I)
    if not m:
        return None
    text = re.sub(r'<!--.*?-->', '', text[m.start():], flags=re.S)
    text = re.sub(r'<ref[^>/]*/>|<ref[^>]*>.*?</ref>', '', text, flags=re.S | re.I)
    parts, cur, curly, square, i = [], [], 0, 0, 0
    while i < len(text):
        two = text[i:i + 2]
        if two in ('{{', '}}', '[[', ']]'):
            curly += (two == '{{') - (two == '}}')
            square += (two == '[[') - (two == ']]')
            if curly == 0:
                break
            cur.append(two); i += 2
            continue
        if text[i] == '|' and curly == 1 and square <= 0:
            parts.append(''.join(cur)); cur = []
        else:
            cur.append(text[i])
        i += 1
    parts.append(''.join(cur))
    out = {}
    for p in parts[1:]:
        k, eq, v = p.partition('=')
        if eq and v.strip():
            out[k.strip().lower().replace(' ', '_')] = v.strip()
    return out

def plain(v):
    if not v:
        return ''
    v = re.sub(r'\[\[(?:[^|\]]*\|)?([^\]]*)\]\]', r'\1', v)
    for _ in range(3):
        v = re.sub(r'\{\{\s*(?:nowrap|small|nobr|ubl|unbulleted list|plainlist|hlist|abbr|tooltip)\s*\|([^{}]*)\}\}', lambda m: m.group(1).replace('|', ', '), v, flags=re.I)
    v = re.sub(r'\{\{[^{}]*\}\}', '', v)
    v = re.sub(r'<br\s*/?>', ', ', v, flags=re.I)
    v = html.unescape(re.sub(r"<[^>]+>|'''?|&nbsp;", ' ', v))
    return re.sub(r'\s+', ' ', v).strip(' ,}')

def num(v):
    m = re.search(r'\d[\d,]*(?:\.\d+)?', plain(v))
    return float(m.group().replace(',', '')) if m else None

def height(b):
    if b.get('height_m') and (n := num(b['height_m'])):
        cm = n * 100 if n < 3 else n
    elif b.get('height_cm') and (n := num(b['height_cm'])):
        cm = n
    elif b.get('height_ft') and (n := num(b['height_ft'])):
        cm = n * 30.48 + (num(b.get('height_in')) or 0) * 2.54
    elif b.get('height'):
        raw = b['height']
        t = plain(raw)
        if m := re.search(r'\{\{\s*(?:convert|cvt|height)\s*\|([^}]*)\}\}', raw, re.I):
            g = m.group(1)
            if x := re.search(r'\bm\s*=\s*([\d.]+)', g): t = x.group(1) + ' m'
            elif x := re.search(r'\bcm\s*=\s*([\d.]+)', g): t = x.group(1) + ' cm'
            elif x := re.search(r'\bft\s*=\s*(\d+)(?:\D+in\s*=\s*([\d.]+))?', g): t = f'{x.group(1)} ft {x.group(2) or 0} in'
            else: t = ' '.join(x for x in g.split('|')[:4])
        if x := re.search(r'(\d)\s*(?:ft|feet|foot|\'|′)\s*(\d+(?:\.\d+)?)?', t): cm = int(x.group(1)) * 30.48 + float(x.group(2) or 0) * 2.54
        elif x := re.search(r'([12][.,]\d+)\s*m?', t): cm = float(x.group(1).replace(',', '.')) * 100
        elif x := re.search(r'(1[4-9]\d|2[01]\d)', t): cm = float(x.group(1))
        else: return None
    else:
        return None
    return round(cm) if 145 <= cm <= 220 else None

def bowling(v):
    """The arm, and what kind: fast, medium, offspin, legspin, orthodox (left-arm finger) or wrist (left-arm wrist)."""
    t = plain(v).lower().replace('-', ' ').replace('–', ' ')
    first = re.split(r',|/| and (?=right|left|slow|leg|off)|;', t)[0]
    for s in (first, t):
        left = 'left' in s
        if re.search(r'unorthodox|chinaman|wrist', s) and left: return 'L', 'wrist'
        if re.search(r'orthodox', s): return 'L', 'orthodox'
        if re.search(r'leg ?(break|spin|cutter)|googl|wrist', s): return ('L', 'wrist') if left else ('R', 'legspin')
        if re.search(r'off ?(break|spin|cutter)|finger', s): return ('L', 'orthodox') if left else ('R', 'offspin')
        if 'fast' in s and not re.search(r'medium fast', s): return ('L' if left else 'R'), 'fast'
        if re.search(r'medium|seam|swing|pace', s): return ('L' if left else 'R'), 'medium'
        if left and re.search(r'slow|spin', s): return 'L', 'orthodox'
    return None, None

def years(v):
    """'2007/08–2012, 2015' as [[2007, 2012], [2015, 2015]]; an open end is null."""
    out = []
    for part in re.split(r'[,;&]| and ', plain(v)):
        got = re.findall(r'((?:19|20)\d\d)(?:\s*/\s*(\d{2,4}))?', part)
        if not got:
            continue
        start = int(got[0][0])
        a, s = got[-1]
        end = int(a)
        if s and len(got) > 1:
            end = end // 100 * 100 + int(s[-2:]) if int(s[-2:]) >= end % 100 else end + 1
        if len(got) == 1 and re.search(r'(?:[–—-]|to)\s*(?:present|date)?\s*$', part.strip(), re.I):
            end = None
        # '2007–12'
        elif len(got) == 1 and (x := re.search(r'(?:19|20)\d\d\s*[–—-]\s*(\d\d)\s*$', part)):
            end = start // 100 * 100 + int(x.group(1))
        if end is None or start <= end <= 2027:
            out.append([start, end])
    return out

FORMAT = [(r'\btest', 'test'), (r't20i|twenty20 international|twenty 20 international', 't20i'), (r'\bodi\b|one[- ]day international', 'odi'), (r'first[- ]class|\bfc\b', 'fc'), (r'list[- ]a|\bla\b', 'la'), (r't20|twenty', 't20')]
def figures(b):
    out = {}
    for n in range(1, 7):
        c = plain(b.get(f'column{n}')).lower()
        f = next((name for pat, name in FORMAT if re.search(pat, c)), None)
        if not f or f in out:
            continue
        g = lambda k: num(b.get(f'{k}{n}'))
        h = re.findall(r'\d+', plain(b.get(f'100s_50s{n}') or b.get(f'100s/50s{n}')).replace(',', ''))
        out[f] = {k: v for k, v in {
            'm': g('matches'), 'runs': g('runs'), 'avg': g('bat_avg'), '100s': int(h[0]) if len(h) > 1 else None, '50s': int(h[1]) if len(h) > 1 else None, 'top': plain(b.get(f'top_score{n}')).replace('not out', '').replace(' ', '')[:5] or None,
            'balls': g('deliveries'), 'wkts': g('wickets'), 'bavg': g('bowl_avg'), 'best': (re.search(r'\d+/\d+', plain(b.get(f'best_bowling{n}'))) or [None])[0], 'fives': g('five_for')}.items() if v is not None}
    return out

def born(b, wd):
    v = b.get('birth_date', '')
    if m := re.search(r'\|\s*((?:18|19|20)\d\d)\s*\|\s*(\d{1,2})\s*\|\s*(\d{1,2})', v):
        return f'{int(m[1])}-{int(m[2]):02}-{int(m[3]):02}'
    if wd and re.match(r'\d{4}', wd):
        return wd[:10]
    m = re.search(r'(?:19|20)\d\d', v)
    return m.group() if m else None

def role(v, bat, bowl):
    t = plain(v).lower().replace('-', ' ')
    if 'keeper' in t and 'occasional' not in t and 'part time' not in t: return 'keeper'
    if re.search(r'all ?rounder', t): return 'allrounder'
    if re.search(r'bowler|spinner', t): return 'bowler'
    if re.search(r'bat|order|opener', t): return 'batter'
    return None

def main():
    db = sqlite3.connect(os.path.join(ROOT, 'work.db'))
    pages = {}
    with open(os.path.join(ROOT, 'raw/wikipedia.jsonl')) as f:
        for line in f:
            r = json.loads(line)
            if b := box(r['text']):
                pages[r['asked']] = (r['title'], b)
    ids = {}
    for pid, name, a, b2 in db.execute("select id, name, cricinfo, cricinfo2 from person where id in (select player from played)"):
        for c in (a, b2):
            if c: ids[c] = pid
    db.executescript('''drop table if exists who; create table who(id text primary key, name text, full_name text, wiki text, born text, died int, country text, birth_place text, hand text, arm text, bowls text, bowls_text text, role text, height int, clubs text, figures text, spans text, in_balls int);''')
    known = {p: n for p, n in db.execute('select id, name from person')}
    done, why = {}, Counter()
    with open(os.path.join(ROOT, 'raw/wikidata.csv'), newline='') as f:
        for r in csv.DictReader(f):
            pid = ids.get(r['ci'])
            page = pages.get(r['title'])
            if not page:
                why['no box'] += 1
                continue
            title, b = page
            if plain(b.get('female')).lower() in ('true', 'yes', 'y') or r['gender'].endswith('Q6581072'):
                continue
            key = pid or 'w' + r['ci']
            if key in done:
                continue
            hand = plain(b.get('batting')).lower()
            arm, kind = bowling(b.get('bowling'))
            clubs = [[plain(b.get(f'club{n}')), years(b.get(f'year{n}'))] for n in range(1, 40) if b.get(f'club{n}')]
            spans = {}
            for k in ('test', 'odi', 't20i'):
                y = lambda x: (lambda m: int(m.group()) if m else None)(re.search(r'(?:18|19|20)\d\d', plain(b.get(x))))
                s = y(f'{k}_debut_year') or y(f'{k}_debut_date') or y(f'one_{k}_year')
                if s: spans[k] = [s, y(f'last_{k}_year') or y(f'last_{k}_date')]
            h = height(b) or (round(float(r['height'])) if r['height'] and 145 <= float(r['height']) <= 220 else None)
            done[key] = (key, plain(b.get('name')) or re.sub(r' \(.*', '', title), plain(b.get('full_name') or b.get('fullname')) or None, title, born(b, r['dob']), 1 if b.get('death_date') else 0, plain(b.get('country')) or None, plain(b.get('birth_place')) or None,
                         'L' if 'left' in hand else 'R' if 'right' in hand else None, arm, kind, plain(b.get('bowling')) or None, role(b.get('role'), None, kind), h, json.dumps(clubs, ensure_ascii=False), json.dumps(figures(b)), json.dumps(spans), 1 if pid else 0)
    # One page can carry two ESPNcricinfo IDs; keep the person we have ball by ball.
    rows = list({r[3]: r for r in sorted(done.values(), key=lambda r: r[17])}.values())
    db.executemany(f"insert into who values ({','.join('?' * 18)})", rows)
    db.commit()
    print(len(pages), 'boxes', len(rows), 'people', sum(r[17] for r in rows), 'with ball-by-ball')
    for n, label in ((4, 'born'), (8, 'hand'), (10, 'bowling'), (12, 'role'), (13, 'height'), (6, 'country')):
        print(' ', label, f'{sum(1 for r in rows if r[n]) / max(1, len(rows)):.0%}', end='')
    print('\n  unread bowling:', Counter(r[11] for r in rows if r[11] and not r[10]).most_common(12))

if __name__ == '__main__':
    main()
