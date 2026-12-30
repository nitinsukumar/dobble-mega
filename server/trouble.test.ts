import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Db } from './db.ts';
import { buildServer } from './index.ts';

test('a broken page can report itself without signing in, but not endlessly', async () => {
  const app = buildServer(new Db(':memory:'));
  const lines: Record<string, any>[] = [];
  app.log.warn = ((o: object) => void lines.push(o)) as typeof app.log.warn;
  const post = (body: object) => app.inject({ method: 'POST', url: '/glint/api/trouble', payload: body, headers: { 'user-agent': 'Old Phone' } });
  assert.equal((await post({ page: '/stack/r/ABCD', stage: 'failed', what: 'x\nfake log line'.padEnd(900, '.'), screen: '360x740@2' })).statusCode, 200);
  const t = lines[0]!.trouble;
  assert.equal(t.page, '/stack/r/', 'no room codes');
  assert.equal(t.browser, 'Old Phone');
  assert.ok(t.what.startsWith('x fake') && t.what.length === 600);
  const codes = [];
  for (let i = 0; i < 14; i++) codes.push((await post({})).statusCode);
  assert.equal(codes.filter((c) => c === 429).length, 3);
  assert.equal((await post({ what: 'y'.repeat(9000) })).statusCode, 413);
  await app.close();
});
