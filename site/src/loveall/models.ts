import { readModel, type Build, type Model } from './athlete.ts';
import man from './models/man.bin?url';
import stout from './models/stout.bin?url';
import woman from './models/woman.bin?url';

const FILES: Record<Build, string> = { man, woman, stout };
const models = new Map<Build, Promise<Model>>();

export function loadModel(build: Build): Promise<Model> {
  let m = models.get(build);
  if (!m) {
    m = fetch(FILES[build]).then(async (res) => {
      if (!res.ok || !res.body) throw new Error(`${build}: ${res.status}`);
      return readModel(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    });
    m.catch(() => models.delete(build));
    models.set(build, m);
  }
  return m;
}
