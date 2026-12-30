/** Reads the gzipped files made by scripts/build-players.mjs. */
export interface Pack {
  header: { scale: number; frames?: number; seconds?: number; bones?: { name: string; parent: number; at: [number, number, number]; q: [number, number, number, number] }[]; arrays: Record<string, { type: keyof typeof TYPES; size: number; offset: number; length: number }> };
  array(name: string): InstanceType<(typeof TYPES)[keyof typeof TYPES]>;
  has(name: string): boolean;
}
const TYPES = { Uint16: Uint16Array, Int16: Int16Array, Int8: Int8Array, Uint8: Uint8Array };

export function readPack(buf: ArrayBuffer): Pack {
  const n = new DataView(buf).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as Pack['header'];
  return {
    header,
    array(name) {
      const a = header.arrays[name];
      return new TYPES[a.type](buf, 4 + n + a.offset, a.length);
    },
    has: (name) => name in header.arrays,
  };
}

const files = import.meta.glob<string>('./models/*', { eager: true, query: '?url', import: 'default' });
export const urlOf = (name: string) => files[`./models/${name}`];
const packs = new Map<string, Promise<Pack>>();
export function loadPack(name: string): Promise<Pack> {
  let p = packs.get(name);
  if (!p) {
    p = fetch(urlOf(`${name}.bin`)).then(async (res) => {
      if (!res.ok || !res.body) throw new Error(`${name}: ${res.status}`);
      return readPack(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    });
    p.catch(() => packs.delete(name));
    packs.set(name, p);
  }
  return p;
}
