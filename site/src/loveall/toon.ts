import {
  BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, DataTexture, DoubleSide, Group, Mesh, MeshStandardMaterial, MeshToonMaterial, NearestFilter,
  RedFormat, SphereGeometry, TorusGeometry, Vector3, type Material,
} from 'three';
import type { Character } from '../../../shared/loveall/people.ts';
import { makeBody, type Body, type Look, type Model } from './athlete.ts';

/** How much bigger than life heads, hands and feet are. */
const HEAD = 1.72;
const HAND = 1.4;
const FOOT = 1.38;

let steps: DataTexture | null = null;
/** Three flat tones of light, like a painted cartoon. */
function shades() {
  if (!steps) {
    steps = new DataTexture(new Uint8Array([120, 195, 255, 255]), 4, 1, RedFormat);
    steps.minFilter = steps.magFilter = NearestFilter;
    steps.needsUpdate = true;
  }
  return steps;
}
const toon = (color: string, more: object = {}) => new MeshToonMaterial({ color, gradientMap: shades(), ...more });

const lookOf = (c: Character): Look => ({
  skin: c.skin, shirt: c.shirt, shorts: c.shorts, hair: c.hair, trim: c.shorts === '#ffffff' ? '#ffe45c' : c.shorts, shoe: c.shirt, sole: '#ffffff', sock: '#ffffff', eye: '#ffffff', lips: '#9c4a44',
});

/** A cartoon player: the same skeleton as a real one, so every stroke still meets the ball. */
export function makeCharacter(model: Model, c: Character): Body {
  const body = makeBody(model, lookOf(c), false);
  const { mesh, rest } = body;
  const g = mesh.geometry;
  const pos = g.getAttribute('position') as BufferAttribute;
  const joints = g.getAttribute('skinIndex') as BufferAttribute;
  const weights = g.getAttribute('skinWeight') as BufferAttribute;
  const part = model.array('part');
  const names = body.order.map((b) => b.name);
  const share = (i: number, want: (n: string) => boolean) => {
    let w = 0;
    for (let k = 0; k < 4; k++) if (want(names[joints.getComponent(i, k)])) w += weights.getComponent(i, k);
    return Math.min(1, w);
  };
  const eyes = { L: new Vector3(), R: new Vector3() };
  const seen = { L: 0, R: 0 };
  const box = { top: -9, wide: 0, front: -9, back: 9 };
  const v = new Vector3();
  const grow = (i: number, w: number, about: Vector3, kx: number, ky = kx, kz = kx) => {
    v.x += (v.x - about.x) * (kx - 1) * w;
    v.y += (v.y - about.y) * (ky - 1) * w;
    v.z += (v.z - about.z) * (kz - 1) * w;
  };
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const head = share(i, (n) => n === 'head');
    if (head) grow(i, head, rest.head, HEAD * 1.05, HEAD * 0.96, HEAD);
    for (const s of ['L', 'R'] as const) {
      const hand = share(i, (n) => n === `hand${s}`);
      if (hand) grow(i, hand, rest[`hand${s}`], HAND);
      const foot = share(i, (n) => n === `foot${s}` || n === `toe${s}`);
      if (foot) grow(i, foot, rest[`foot${s}`].clone().setY(0), FOOT, 1.25, FOOT);
    }
    pos.setXYZ(i, v.x, v.y, v.z);
    if (head > 0.95) {
      box.top = Math.max(box.top, v.y);
      box.wide = Math.max(box.wide, Math.abs(v.x));
      if (Math.abs(v.x) < 0.05) box.front = Math.max(box.front, v.z);
      box.back = Math.min(box.back, v.z);
      if (part[i] === 7) {
        const s = v.x > 0 ? 'L' : 'R';
        eyes[s].add(v);
        seen[s]++;
      }
    }
  }
  pos.needsUpdate = true;
  // The file's normals are packed into bytes, too small to add up in.
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  (mesh.material as Material).dispose();
  mesh.material = new MeshToonMaterial({ vertexColors: true, gradientMap: shades() });

  // Everything below hangs from the head, whose bone starts at `rest.head`.
  const o = rest.head;
  const extra = new Group();
  const add = (geo: BufferGeometry, m: Material, x: number, y: number, z: number, turn: [number, number, number] = [0, 0, 0]) => {
    const it = new Mesh(geo, m);
    it.position.set(x, y, z);
    it.rotation.set(...turn);
    it.castShadow = true;
    extra.add(it);
    return it;
  };
  const top = box.top - o.y;
  const W = box.wide;
  const mid = (box.front + box.back) / 2 - o.z;
  const deep = (box.front - box.back) / 2;
  const eyeY = seen.L ? eyes.L.y / seen.L - o.y : top * 0.5;
  const eyeX = seen.L ? eyes.L.x / seen.L : W * 0.4;
  const eyeZ = (seen.L ? eyes.L.z / seen.L : box.front - 0.03) - o.z;
  const white = toon('#ffffff');
  const ink = toon('#1c1420');
  const hair = toon(c.hair);
  const shirt = toon(c.shirt);
  const face = eyeZ + 0.022;
  for (const s of [-1, 1]) {
    // big bright eyes, brows and cheeks
    if (c.face !== 'shades') {
      add(new SphereGeometry(0.036, 18, 14).scale(0.92, 1.3, 0.55), white, s * eyeX, eyeY + 0.006, face);
      add(new SphereGeometry(0.0185, 14, 10).scale(1, 1.35, 0.5), ink, s * eyeX * 0.94, eyeY + 0.002, face + 0.0165);
      add(new SphereGeometry(0.006, 8, 6), white, s * eyeX * 0.94 + 0.006, eyeY + 0.014, face + 0.027);
    }
    const angry = c.name === 'The Professor' || c.kind === 'Power' ? 0.4 : -0.12;
    add(new CapsuleGeometry(0.0095, 0.05, 4, 8), hair, s * eyeX, eyeY + 0.068, face + 0.012, [0, 0, Math.PI / 2 + s * angry]);
  }
  add(new SphereGeometry(0.024, 14, 10).scale(1, 0.9, 1), toon(c.skin), 0, eyeY - 0.055, box.front - o.z - 0.004);

  // ---- faces ----
  const lipY = eyeY - 0.096;
  const front = box.front - o.z;
  // a grin, or a crooked one
  const evil = c.name === 'The Professor';
  if (c.face !== 'beard') {
    add(new SphereGeometry(0.037, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, evil ? 0.45 : 0.8, 0.45), toon('#7a2030'), 0, lipY + 0.006, front - 0.022, [-0.1, 0, evil ? 0.22 : 0]);
    add(new BoxGeometry(0.06, 0.009, 0.012), white, 0, lipY + 0.002, front - 0.012, [-0.1, 0, evil ? 0.22 : 0]);
  }
  if (c.face === 'moustache') for (const s of [-1, 1]) add(new CapsuleGeometry(0.017, 0.055, 5, 10), hair, s * 0.036, lipY + 0.01, front - 0.012, [0, s * 0.45, Math.PI / 2 - s * 0.32]);
  if (c.face === 'beard') {
    add(new SphereGeometry(W * 0.78, 18, 12, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55).scale(1, 1.15, 0.9), hair, 0, lipY + 0.012, front - W * 0.62);
    for (const s of [-1, 1]) add(new CapsuleGeometry(0.018, 0.06, 5, 10), hair, s * 0.036, lipY + 0.016, front - 0.004, [0, s * 0.4, Math.PI / 2 - s * 0.25]);
  }
  if (c.face === 'shades') {
    for (const s of [-1, 1]) add(new SphereGeometry(0.052, 16, 12).scale(1.05, 0.78, 0.35), ink, s * eyeX * 1.05, eyeY + 0.004, face + 0.012);
    add(new BoxGeometry(W * 1.9, 0.014, 0.014), ink, 0, eyeY + 0.02, face + 0.004);
  }
  if (c.face === 'monocle') {
    const gold = new MeshStandardMaterial({ color: '#ffd35a', metalness: 0.7, roughness: 0.25 });
    add(new TorusGeometry(0.052, 0.0065, 8, 26), gold, -eyeX, eyeY + 0.004, face + 0.024);
    add(new CylinderGeometry(0.0028, 0.0028, 0.13, 6), gold, -eyeX - 0.045, eyeY - 0.07, face + 0.012, [0, 0, -0.12]);
  }

  // ---- hats and hair ----
  const crown = (m: Material, from = 0.42, k = 1.09) => add(new SphereGeometry(1, 26, 14, 0, Math.PI * 2, 0, Math.PI * from).scale(W * k, W * k * 1.02, deep * k), m, 0, top - W * 0.9, mid);
  const belt = (m: Material, y: number, h: number, k = 1.08) => add(new CylinderGeometry(1, 1, h, 28, 1, true).scale(W * k, 1, deep * k), m, 0, y, mid);
  const high = eyeY + 0.115;
  switch (c.hat) {
    case 'cap':
      crown(shirt);
      add(new CylinderGeometry(W * 0.92, W * 0.92, 0.014, 24, 1, false, -Math.PI / 2, Math.PI), shirt, 0, high + 0.01, mid + deep * 0.75, [0.16, 0, 0]);
      add(new SphereGeometry(0.014, 10, 8), white, 0, top + 0.022, mid);
      break;
    case 'sun': {
      const straw = toon('#ffe08a');
      crown(straw);
      add(new CylinderGeometry(W * 1.95, W * 2.05, 0.016, 30), straw, 0, high + 0.018, mid);
      belt(shirt, high + 0.045, 0.04, 1.1);
      break;
    }
    case 'beret':
      add(new SphereGeometry(1, 24, 14).scale(W * 1.35, W * 0.42, deep * 1.25), shirt, 0.045, top - 0.012, mid - 0.01, [0, 0, -0.24]);
      add(new CapsuleGeometry(0.008, 0.03, 4, 8), shirt, 0.055, top + 0.085, mid - 0.01);
      break;
    case 'band':
      belt(c.left ? white : toon('#ffe45c'), high, 0.045);
      for (const s of [-1, 1]) add(new ConeGeometry(0.03, 0.15, 4).scale(1, 1, 0.3), c.left ? white : toon('#ffe45c'), s * 0.05, high - 0.06, mid - deep * 1.12, [0.35, 0, s * 0.45]);
      if (c.left) add(new SphereGeometry(0.075, 14, 10).scale(0.8, 2.3, 0.8), hair, 0, high - 0.09, mid - deep * 1.25, [0.25, 0, 0]);
      else for (const [x, z, a] of [[-0.05, 0.05, 0.4], [0.02, 0.06, -0.1], [0.075, 0.02, -0.5], [0, -0.04, 0.1]]) add(new ConeGeometry(0.05, 0.13, 7), hair, x, top + 0.03, mid + z, [z * 5, 0, a]);
      break;
    case 'hard': {
      const shell = toon('#ffc531');
      crown(shell, 0.45, 1.14);
      add(new CylinderGeometry(W * 1.32, W * 1.36, 0.014, 28), shell, 0, high + 0.012, mid + 0.02);
      add(new TorusGeometry(W * 1.12, 0.016, 8, 24, Math.PI).scale(1, 1.02, 1), shell, 0, top - W * 0.9, mid, [0, Math.PI / 2, 0]);
      for (const k of [0, 1, 2, 3]) add(new SphereGeometry(0.055 - k * 0.004, 12, 10), hair, W * 0.75, high - 0.1 - k * 0.075, mid - deep * 0.95);
      break;
    }
    case 'horns': {
      const steel = new MeshStandardMaterial({ color: '#c8d2dc', metalness: 0.55, roughness: 0.35 });
      crown(steel, 0.45, 1.13);
      belt(toon('#ffc531'), high + 0.006, 0.034, 1.15);
      for (const s of [-1, 1]) {
        add(new CylinderGeometry(0.026, 0.044, 0.11, 12), white, s * (W * 1.12 + 0.045), high + 0.05, mid, [0, 0, -s * 1.15]);
        add(new ConeGeometry(0.027, 0.13, 12), white, s * (W * 1.12 + 0.105), high + 0.125, mid, [0, 0, -s * 0.15]);
      }
      break;
    }
    case 'turban': {
      const cloth = toon('#ff9d2e');
      for (let i = 0; i < 4; i++) add(new TorusGeometry(W * (0.98 - i * 0.17), 0.046, 10, 28).scale(1, deep / W, 1), cloth, 0, high + 0.022 + i * 0.045, mid, [Math.PI / 2, i % 2 ? 0.14 : -0.14, 0]);
      add(new SphereGeometry(W * 0.5, 14, 10), cloth, 0, high + 0.13, mid);
      add(new SphereGeometry(0.024, 12, 8), new MeshStandardMaterial({ color: '#36e07a', metalness: 0.3, roughness: 0.15 }), 0, high + 0.05, mid + deep * 1.24);
      break;
    }
    case 'bun':
      add(new SphereGeometry(0.1, 18, 12), hair, 0, top + 0.055, mid - 0.03);
      add(new TorusGeometry(0.062, 0.017, 8, 20), toon('#ffb3d9'), 0, top - 0.005, mid - 0.03, [Math.PI / 2 - 0.15, 0, 0]);
      for (const s of [-1, 1]) add(new TorusGeometry(0.03, 0.006, 6, 18), new MeshStandardMaterial({ color: '#ffd35a', metalness: 0.6, roughness: 0.3 }), s * W * 1.03, eyeY - 0.09, mid);
      break;
    case 'scholar': {
      const black = toon('#3a1a5c');
      crown(black, 0.4);
      add(new BoxGeometry(W * 2.5, 0.018, W * 2.5), black, 0, top + 0.02, mid, [0.08, Math.PI / 4, 0]);
      const gold = toon('#ffd35a');
      add(new CylinderGeometry(0.005, 0.005, 0.15, 6), gold, W * 1.45, top - 0.05, mid + 0.07);
      add(new ConeGeometry(0.022, 0.06, 10), gold, W * 1.45, top - 0.14, mid + 0.07);
      for (const s of [-1, 1]) add(new SphereGeometry(0.07, 14, 10).scale(0.8, 1.2, 1), hair, s * W * 1.02, eyeY + 0.03, mid - 0.02);
      break;
    }
    case 'bow':
      for (const s of [-1, 1]) add(new ConeGeometry(0.06, 0.12, 12).scale(1, 1, 0.55), toon('#ffe45c'), s * 0.058, top + 0.03, mid + 0.02, [0, 0, s * Math.PI / 2]);
      add(new SphereGeometry(0.028, 12, 8), toon('#ffe45c'), 0, top + 0.03, mid + 0.02);
      add(new SphereGeometry(0.08, 14, 10).scale(0.8, 2, 0.8), hair, 0, high - 0.08, mid - deep * 1.18, [0.3, 0, 0]);
      break;
  }
  body.bones.head.add(extra);

  if (c.cape) {
    const cape = new CylinderGeometry(0.2, 0.42, 0.95, 18, 6, true, Math.PI * 0.58, Math.PI * 0.84);
    const m = new Mesh(cape, toon(c.cape, { side: DoubleSide }));
    m.position.set(0, -0.2, 0.02);
    m.castShadow = true;
    body.bones.chest.add(m);
  }
  return body;
}
