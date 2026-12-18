/**
 * Checks the Word Handoff puzzles the game will actually serve.
 *
 *   npm run handoff:check                 # import the pack into a scratch database
 *   npm run handoff:check -- data/glint.db # check what a real database holds
 *
 * Rebuilds the pack from the imported rows, runs the supplied validator
 * (server/handoff-data/validate.py) on it, and compares the totals with the
 * pack's own validation_report.json.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Db } from '../server/db.ts';
import { Content, PACK_FILE, importPack, readPack } from '../server/handoff-content.ts';

const dbFile = process.argv[2];
const db = new Db(dbFile ? resolve(dbFile) : ':memory:');
if (!dbFile) {
  const p = readPack();
  if (!p) {
    console.error(`No pack at ${PACK_FILE}`);
    process.exit(1);
  }
  const r = importPack(db.sql, p.pack, p.hash);
  console.log(`Imported ${r.imported} puzzles (${r.rejected.length} rejected) and ${r.phrases} phrases.`);
  for (const x of r.rejected) console.log(`  rejected ${x.id}: ${x.problems.join('; ')}`);
}
const content = new Content(db.sql);
const out = join(mkdtempSync(join(tmpdir(), 'handoff-')), 'imported.json');
writeFileSync(out, JSON.stringify(content.exportPack('imported'), null, 1));
console.log(`Exported ${content.size} imported puzzles to ${out}`);

const dir = resolve(PACK_FILE, '..');
const run = spawnSync('python3', ['-I', join(dir, 'validate.py'), out, '--report', `${out}.report.json`], { encoding: 'utf8' });
if (run.status !== 0) {
  console.error('validate.py failed:\n', run.stderr || run.stdout);
  process.exit(1);
}
const got = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'));
const want = JSON.parse(readFileSync(join(dir, 'validation_report.json'), 'utf8'));
const keys = ['puzzleCount', 'normal', 'hard', 'uniqueSolutions', 'verifiedPhraseEntries', 'candidateSequences', 'reachableDeadEnds'];
let ok = true;
for (const k of keys) {
  const same = got[k] === want[k];
  ok &&= same;
  console.log(`${same ? 'ok  ' : 'DIFF'} ${k}: ${got[k]}${same ? '' : ` (pack says ${want[k]})`}`);
}
const byId = new Map(want.puzzles.map((p: { id: string }) => [p.id, JSON.stringify(p)]));
const differing = got.puzzles.filter((p: { id: string }) => byId.get(p.id) !== JSON.stringify(p)).map((p: { id: string }) => p.id);
console.log(differing.length ? `DIFF per-puzzle results: ${differing.join(', ')}` : `ok   per-puzzle results match for all ${got.puzzles.length} puzzles (one route each)`);
process.exit(ok && !differing.length ? 0 : 1);
