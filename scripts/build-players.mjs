// Turns Microsoft Rocketbox avatars (MIT licence, github.com/microsoft/Microsoft-Rocketbox) into the
// cricketers' body, heads and motions. Usage: node scripts/build-players.mjs <folder of av/ and anim/> [clips]
// where av/ holds <Avatar>__<file> and anim/ holds <clip>.fbx. Then run scripts/build-player-textures.py.
import fs from 'node:fs';
import zlib from 'node:zlib';
globalThis.window = globalThis;
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
const T = await import('three');
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');

const src = process.argv[2];
const out = new URL('../site/src/innings/models/', import.meta.url).pathname;
const BODY = 'Male_Adult_11';
const HEADS = ['Male_Adult_01', 'Male_Adult_04', 'Male_Adult_08', 'Male_Adult_10', 'Male_Adult_11', 'Male_Adult_12', 'Male_Adult_15', 'Male_Adult_16', 'Male_Adult_17', 'Medical_Male_01', 'Sports_Male_02', 'Sports_Male_03'];

const load = (path) => {
  const b = fs.readFileSync(path);
  const g = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '');
  g.updateMatrixWorld(true);
  return g;
};
const keep = (name) => /^Bip01(_(Pelvis|Spine\d?|Neck|Head|[LR]_(Thigh|Calf|Foot|Toe0|Clavicle|UpperArm|Forearm|Hand|Finger\d+)))?$/.test(name);
const avatar = (name) => {
  const g = load(`${src}/av/${name}__${name}.fbx`);
  let mesh;
  g.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
  mesh.skeleton.update();
  return { g, mesh };
};

const base = avatar(BODY);
const bones = [];
// Parents first, and the root even though no skin hangs from it.
base.g.traverse((o) => { if (o.isBone && keep(o.name)) bones.push(o); });
const index = new Map(bones.map((b, i) => [b.name, i]));
/** the kept bone a bone hangs from: faces ride on the head */
const owner = (b) => { while (b && !index.has(b.name)) b = b.parent; return b ? index.get(b.name) : 0; };
const rest = new Map(bones.map((b) => [b.name, b.matrixWorld.clone()]));

/** Welds the triangles whose material passes, moved from its own skeleton's rest to the shared one. */
function part({ mesh }, wanted) {
  const { geometry: geo, skeleton } = mesh;
  const mats = [].concat(mesh.material);
  const at = geo.attributes;
  const own = skeleton.bones.map((b) => (keep(b.name) ? b : (() => { let p = b; while (!keep(p.name)) p = p.parent; return p; })()));
  const move = own.map((b) => (rest.get(b.name) ?? b.matrixWorld).clone().multiply(b.matrixWorld.clone().invert()));
  const seen = new Map();
  const v = { position: [], normal: [], uv: [], joints: [], weights: [], index: [] };
  const [p, n, q, m] = [new T.Vector3(), new T.Vector3(), new T.Vector3(), new T.Vector3()];
  for (const grp of geo.groups) {
    if (!wanted(mats[grp.materialIndex].name)) continue;
    for (let i = grp.start; i < grp.start + grp.count; i++) {
      p.fromBufferAttribute(at.position, i);
      mesh.applyBoneTransform(i, p);
      p.applyMatrix4(mesh.matrixWorld);
      n.fromBufferAttribute(at.normal, i).transformDirection(mesh.matrixWorld);
      const w = [];
      for (let k = 0; k < 4; k++) {
        const x = at.skinWeight.getComponent(i, k);
        if (x > 0.004) w.push([at.skinIndex.getComponent(i, k), x]);
      }
      const sum = w.reduce((s, [, x]) => s + x, 0);
      q.set(0, 0, 0);
      m.set(0, 0, 0);
      const by = new Map();
      for (const [b, x] of w) {
        q.addScaledVector(p.clone().applyMatrix4(move[b]), x / sum);
        m.addScaledVector(n.clone().transformDirection(move[b]), x / sum);
        const o = owner(skeleton.bones[b]);
        by.set(o, (by.get(o) ?? 0) + x / sum);
      }
      m.normalize();
      const js = [...by].sort((a, b) => b[1] - a[1]);
      const row = [q.x, q.y, q.z].map((x) => Math.round(x * 100)).join() + '|' + [m.x, m.y, m.z].map((x) => Math.round(x * 20)).join() + '|' + [at.uv.getX(i), at.uv.getY(i)].map((x) => Math.round(x * 8192)).join();
      let id = seen.get(row);
      if (id === undefined) {
        id = v.position.length / 3;
        seen.set(row, id);
        v.position.push(...[q.x, q.y, q.z].map((x) => Math.round(x * 100)));
        v.normal.push(...[m.x, m.y, m.z].map((x) => Math.round(x * 127)));
        v.uv.push(...[at.uv.getX(i), 1 - at.uv.getY(i)].map((x) => Math.round(Math.min(1, Math.max(0, x)) * 65535)));
        const bytes = js.map(([, x]) => Math.round(x * 255));
        bytes[0] += 255 - bytes.reduce((s, x) => s + x, 0);
        for (let k = 0; k < 4; k++) { v.joints.push(js[k]?.[0] ?? 0); v.weights.push(bytes[k] ?? 0); }
      }
      v.index.push(id);
    }
  }
  return v;
}

const TYPES = { position: ['Int16', Int16Array, 3], normal: ['Int8', Int8Array, 3], uv: ['Uint16', Uint16Array, 2], joints: ['Uint8', Uint8Array, 4], weights: ['Uint8', Uint8Array, 4], index: ['Uint16', Uint16Array, 1], quats: ['Int16', Int16Array, 4], lift: ['Int16', Int16Array, 3] };
function write(name, header, arrays) {
  const chunks = [];
  let at = 0;
  header.arrays = {};
  for (const [key, data] of Object.entries(arrays)) {
    const kind = key.split('.').at(-1);
    const [type, Ctor, size] = TYPES[kind];
    const buf = Buffer.from(new Ctor(data).buffer);
    header.arrays[key] = { type, size, offset: at, length: data.length };
    const pad = (4 - (buf.length % 4)) % 4;
    chunks.push(buf, Buffer.alloc(pad));
    at += buf.length + pad;
  }
  let json = JSON.stringify(header);
  while (json.length % 4) json += ' ';
  const head = Buffer.alloc(4);
  head.writeUInt32LE(json.length);
  const z = zlib.gzipSync(Buffer.concat([head, Buffer.from(json), ...chunks]), { level: 9 });
  fs.writeFileSync(`${out}${name}.bin`, z);
  console.log(name, z.length, Object.entries(arrays).map(([k, d]) => `${k}:${d.length}`).join(' '));
}

const pos = new T.Vector3();
const quat = new T.Quaternion();
const spare = new T.Vector3();
const skeleton = bones.map((b) => {
  let p = b.parent;
  while (p && !index.has(p.name)) p = p.parent;
  b.matrixWorld.decompose(pos, quat, spare);
  return { name: b.name.replace(/^Bip01_?/, '') || 'Root', parent: p ? index.get(p.name) : -1, at: pos.toArray().map((x) => +(x / 100).toFixed(5)), q: quat.toArray().map((x) => +x.toFixed(6)) };
});
write('body', { scale: 0.0001, bones: skeleton }, part(base, (m) => /body/i.test(m)));

const only = process.argv[3];
const heads = {};
for (const name of only === 'clips' ? [] : HEADS) {
  const a = name === BODY ? base : avatar(name);
  const solid = part(a, (m) => /head/i.test(m));
  const hair = part(a, (m) => /opacity/i.test(m));
  const arrays = {};
  for (const [k, d] of Object.entries(solid)) arrays[`solid.${k}`] = d;
  if (hair.index.length) for (const [k, d] of Object.entries(hair)) arrays[`hair.${k}`] = d;
  heads[name] = [].concat(a.mesh.material).map((m) => m.name);
  write(`head-${name.toLowerCase().replace(/_/g, '')}`, { scale: 0.0001 }, arrays);
}
console.log(JSON.stringify(heads));

for (const f of fs.readdirSync(`${src}/anim`).filter((x) => x.endsWith('.fbx'))) {
  const g = load(`${src}/anim/${f}`);
  const clip = g.animations[0];
  const mix = new T.AnimationMixer(g);
  mix.clipAction(clip).play();
  const nodes = new Map();
  g.traverse((o) => { if (index.has(o.name)) nodes.set(o.name, o); });
  const frames = Math.max(2, Math.round(clip.duration * 30));
  const quats = [];
  const lift = [];
  const last = bones.map(() => null);
  for (let i = 0; i < frames; i++) {
    mix.setTime((i / frames) * clip.duration);
    g.updateMatrixWorld(true);
    // World turns, so a clip can be played on any copy of the skeleton.
    bones.forEach((b, k) => {
      const o = nodes.get(b.name);
      const q = o ? o.getWorldQuaternion(new T.Quaternion()) : new T.Quaternion();
      if (last[k] && last[k].dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      last[k] = q;
      quats.push(...q.toArray().map((x) => Math.round(x * 32767)));
    });
    nodes.get('Bip01').getWorldPosition(pos);
    lift.push(...pos.toArray().map((x) => Math.round(x * 100)));
  }
  write(`clip-${f.replace(/(\.max)?\.fbx$/, '').replace(/^m_/, '').replace(/_/g, '')}`, { frames, seconds: clip.duration, scale: 0.0001 }, { quats, lift });
}
