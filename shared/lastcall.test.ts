import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  allocate, bestMiss, boardAt, checkWord, dailyCycle, dailyRunId, daysSinceAnchor, feasiblePrefix, legalWords, parsePack, previewAt, utcDateKey,
} from './lastcall.ts';

const kit = (p: string) => readFileSync(new URL(`../lastcall-kit/${p}`, import.meta.url), 'utf8');
const pack = parsePack(JSON.parse(kit('content/sequences.json')), kit('content/words.txt'), kit('content/familiar.txt'));

test('pack loads lc-en-v1 with 600 runs', () => {
  assert.equal(pack.version, 'lc-en-v1');
  assert.equal(pack.runs.length, 600);
  assert.equal(pack.words.size, 6070);
  assert.equal(pack.familiar.size, 2413);
  assert.ok(pack.runs.every((r) => r.stream.length === 19));
});

test('every supplied scoring case', () => {
  const { cases } = JSON.parse(kit('qa/scoring_cases.json')) as { cases: { board: string; input: string; seen: string[]; score?: number; error?: string }[] };
  assert.equal(cases.length, 19);
  for (const c of cases) {
    const r = checkWord(c.board, c.input, new Set(c.seen), pack.words);
    if (c.score !== undefined) assert.deepEqual(r.ok && r.points, c.score, JSON.stringify(c));
    else assert.deepEqual(!r.ok && r.error, c.error, JSON.stringify(c));
  }
});

test('rescue flag marks use of the outgoing tile', () => {
  const eel = checkWord('LEVEL', 'eel', new Set(), pack.words);
  const eve = checkWord('LEVEL', 'eve', new Set(), pack.words);
  assert.ok(eel.ok && eel.rescue && eel.word === 'EEL');
  assert.ok(eve.ok && !eve.rescue);
});

test('trims only ASCII whitespace', () => {
  assert.deepEqual(checkWord('HSTAR', '\t star\r\n', new Set(), pack.words).ok, true);
  assert.deepEqual(checkWord('HSTAR', '\u00a0star', new Set(), pack.words), { ok: false, error: 'characters' });
});

test('allocate takes the outgoing tile first and names missing letters', () => {
  assert.deepEqual(allocate('LEVEL', 'EEL'), { tiles: [true, true, false, true, false], missing: [] });
  assert.deepEqual(allocate('HSTAR', 'STARE'), { tiles: [false, true, true, true, true], missing: ['E'] });
  assert.deepEqual(allocate('LEVEL', 'LL'), { tiles: [true, false, false, false, true], missing: [] });
  assert.deepEqual(allocate('LEVEL', 'LLL').missing, ['L']);
});

test('feasible prefix', () => {
  assert.equal(feasiblePrefix('HSTAR', 'RA'), true);
  assert.equal(feasiblePrefix('HSTAR', 'TRASH'), true);
  assert.equal(feasiblePrefix('HSTAR', 'AA'), false);
  assert.equal(feasiblePrefix('HSTAR', 'R'), false);
  assert.equal(feasiblePrefix('HSTAR', 'RASHX'), false);
  assert.equal(feasiblePrefix('HSTAR', 'R4'), false);
});

test('board and preview', () => {
  const s = 'ABCDEFGHIJKLMNOPQRS';
  assert.equal(boardAt(s, 0), 'ABCDE');
  assert.equal(boardAt(s, 14), 'OPQRS');
  assert.equal(previewAt(s, 0), 'F');
  assert.equal(previewAt(s, 13), 'S');
  assert.equal(previewAt(s, 14), null);
});

test('daily calendar anchors and rollovers', () => {
  const cycle = dailyCycle(pack);
  assert.equal(cycle.length, 600);
  assert.equal(new Set(cycle).size, 600);
  assert.deepEqual(cycle.slice(0, 12).map((id) => id[4]), ['E', 'M', 'E', 'M', 'H', 'E', 'M', 'E', 'M', 'H', 'E', 'M']);
  assert.equal(dailyRunId(pack, '2026-12-19'), 'LC1-E001');
  assert.equal(dailyRunId(pack, '2026-12-20'), 'LC1-M001');
  assert.equal(daysSinceAnchor('2028-08-10'), 600);
  const day599 = utcDateKey(Date.UTC(2026, 11, 19) + 599 * 86_400_000);
  assert.equal(dailyRunId(pack, day599), 'LC1-M250');
  assert.equal(dailyRunId(pack, utcDateKey(Date.UTC(2026, 11, 19) + 600 * 86_400_000)), 'LC1-E001');
  assert.equal(dailyRunId(pack, '2026-12-18'), cycle[599]);
  const midnight = Date.UTC(2026, 11, 20);
  assert.equal(utcDateKey(midnight - 1), '2026-12-19');
  assert.equal(utcDateKey(midnight), '2026-12-20');
});

test('legal words respect tiles and used words', () => {
  const all = legalWords('HSTAR', new Set(), pack.words);
  assert.ok(all.includes('TRASH') && all.includes('RASH') && all.includes('STAR'));
  assert.ok(!legalWords('HSTAR', new Set(['TRASH']), pack.words).includes('TRASH'));
});

test('best missed opportunity', () => {
  const stream = 'HSTAREXXXXXXXXXXXXX';
  const played: (string | null)[] = Array(15).fill(null);
  played[0] = 'STAR';
  const miss = bestMiss(stream, played, pack)!;
  // beat 0 best is TRASH 7 (familiar) vs STAR 4 → gain 3; beat 1 missed entirely: STARE-family 7 → gain 7
  assert.equal(miss.beat, 1);
  assert.equal(miss.played, null);
  assert.equal(miss.gain, miss.bestPoints);
  assert.equal(miss.bestPoints, 7);
  // ties among 7-pointers: familiar first, then ASCII order
  const sevens = legalWords('STARE', new Set(['STAR']), pack.words).filter((w) => checkWord('STARE', w, new Set(), pack.words).ok && w.length === 5 && w.includes('S'));
  const fam = sevens.filter((w) => pack.familiar.has(w)).sort();
  assert.equal(miss.best, (fam.length ? fam : sevens.sort())[0]);
});

test('best miss tie-breaks to the earliest beat and returns null when nothing was missed', () => {
  const stream = 'HSTARHSTARHSTARHSTA';
  const played: (string | null)[] = Array(15).fill(null);
  const m = bestMiss(stream, played, pack)!;
  assert.equal(m.beat, 0);
  // play the best word every beat → nothing missed (each board may change, so derive from bestMiss itself)
  const s2 = 'HSTARE' + 'X'.repeat(13);
  const best: (string | null)[] = [];
  const used = new Set<string>();
  for (let i = 0; i < 15; i++) {
    const b = boardAt(s2, i);
    const ws = legalWords(b, used, pack.words).map((w) => ({ w, p: (checkWord(b, w, new Set(), pack.words) as { points: number }).points }));
    ws.sort((x, y) => y.p - x.p);
    best.push(ws[0]?.w ?? null);
    if (ws[0]) used.add(ws[0].w);
  }
  assert.equal(bestMiss(s2, best, pack), null);
});
