import initSqlJs from 'sql.js/dist/sql-wasm-browser.js';
import wasm from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { answers, Nope } from '../../../shared/innings/answers.ts';
import { disk } from './disk.ts';
import type { KeptLibrary } from './kept.ts';

/** Answers what the server would, from the phone's own copy of the player library. */
const book = (async () => {
  const kept = await disk.get('library') as KeptLibrary | undefined;
  if (!kept) throw new Error('No library here');
  const raw = new Uint8Array(kept.size);
  const from = new Response(kept.zipped).body!.pipeThrough(new DecompressionStream('gzip')).getReader();
  let n = 0;
  for (let r = await from.read(); !r.done; r = await from.read()) { raw.set(r.value, n); n += r.value.length; }
  if (n !== kept.size) throw new Error('The library is damaged');
  const SQL = await initSqlJs({ locateFile: () => wasm });
  const db = new SQL.Database(raw);
  return answers(<T>(sql: string, ...args: (string | number)[]) => {
    const st = db.prepare(sql);
    try {
      st.bind(args);
      const out: T[] = [];
      while (st.step()) out.push(st.getAsObject() as T);
      return out;
    } finally {
      st.free();
    }
  });
})();
self.addEventListener('message', (e: MessageEvent<{ id: number; path: string }>) => {
  const { id, path } = e.data;
  const [what, query] = path.split('?') as [string, string | undefined];
  book.then((b) => self.postMessage({ id, got: b.answer(what, Object.fromEntries(new URLSearchParams(query ?? ''))) }))
    .catch((x: Error) => self.postMessage({ id, error: x.message, status: x instanceof Nope ? x.status : 0 }));
});
