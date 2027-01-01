/** What the phone keeps: saved games and the player library. A browser database, because a few careers are more than localStorage holds. */
export interface Disk {
  all(start: string): Promise<[string, unknown][]>;
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}
const NAME = 'innings';
let opening: Promise<IDBDatabase> | null = null;
let ready: IDBDatabase | null = null;
const open = () => (opening ??= new Promise<IDBDatabase>((ok, fail) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => void r.result.createObjectStore('kept');
  r.onsuccess = () => {
    ready = r.result;
    const shut = () => { ready = null; opening = null; };
    ready.onversionchange = () => { r.result.close(); shut(); };
    // iPhones close it on a page that's been away a long time.
    ready.onclose = shut;
    ok(r.result);
  };
  r.onerror = () => { opening = null; fail(r.error ?? new Error('closed')); };
}));
async function use<T>(mode: IDBTransactionMode, what: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  // Straight away when it can be, so what's kept is how things stood at the time.
  const go = (d: IDBDatabase) => new Promise<T>((ok, fail) => {
    const t = d.transaction('kept', mode);
    const r = what(t.objectStore('kept'));
    t.oncomplete = () => ok(r.result);
    t.onabort = t.onerror = () => fail(t.error ?? r.error ?? new Error('Not kept'));
  });
  if (ready) {
    try {
      return await go(ready);
    } catch (e) {
      if ((e as Error).name !== 'InvalidStateError') throw e;
      ready = null;
      opening = null;
    }
  }
  return go(await open());
}
export const disk: Disk = {
  async all(start) {
    const range = IDBKeyRange.bound(start, `${start}\uffff`);
    const keys = await use('readonly', (s) => s.getAllKeys(range));
    const values = await use('readonly', (s) => s.getAll(range) as IDBRequest<unknown[]>);
    return keys.map((k, n) => [String(k), values[n]]);
  },
  get: (key) => use('readonly', (s) => s.get(key) as IDBRequest<unknown>),
  put: async (key, value) => void (await use('readwrite', (s) => s.put(value, key))),
  del: async (key) => void (await use('readwrite', (s) => s.delete(key))),
};
