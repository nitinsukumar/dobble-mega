import {
  BoxGeometry, BufferGeometry, CanvasTexture, CapsuleGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial, Shape, SphereGeometry, SRGBColorSpace,
  TorusGeometry, Vector2, Vector3,
} from 'three';
import { SHELL, type Figure } from './figure.ts';

const mat = (color: string, roughness = 0.75, more = {}) => new MeshStandardMaterial({ color, roughness, ...more });
const mesh = (g: BufferGeometry, m: MeshStandardMaterial, at?: [number, number, number], turn?: [number, number, number]) => {
  const o = new Mesh(g, m);
  if (at) o.position.set(...at);
  if (turn) o.rotation.set(...turn);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
};
/** Hangs things from a joint in upright axes, as if the body stood at rest. */
const hang = (f: Figure, bone: string) => {
  const g = new Group();
  g.quaternion.copy(f.rest[bone].q).invert();
  f.bones[bone].add(g);
  return g;
};
const canvas = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

export const BAT = { length: 0.88, handle: 0.3, sweet: 0.66 };
/** A bat with the top of its handle at the origin, its toe down -y and its face towards +z. */
export function makeBat(accent = '#d2222c'): Group {
  const g = new Group();
  const blade = BAT.length - BAT.handle;
  const wood = canvas(128, 512, (c) => {
    c.fillStyle = '#e2c795';
    c.fillRect(0, 0, 128, 512);
    for (let x = 8; x < 128; x += 13) {
      c.strokeStyle = `rgb(150 105 55 / ${0.2 + ((x * 7) % 10) / 60})`;
      c.lineWidth = 1.4;
      c.beginPath();
      c.moveTo(x, 0);
      c.bezierCurveTo(x + 3, 170, x - 4, 340, x + 2, 512);
      c.stroke();
    }
    c.fillStyle = 'rgb(160 60 50 / 0.14)';
    for (let i = 0; i < 9; i++) c.fillRect(30 + ((i * 37) % 60), 230 + ((i * 53) % 190), 12, 9);
  });
  // Across the blade: a flat face, thick edges and a spine down the back.
  const half = 0.054;
  const cut = new Shape();
  cut.moveTo(-half, 0.004);
  cut.quadraticCurveTo(0, 0.009, half, 0.004);
  cut.lineTo(half, -0.024);
  cut.quadraticCurveTo(half * 0.55, -0.034, 0, -0.056);
  cut.quadraticCurveTo(-half * 0.55, -0.034, -half, -0.024);
  cut.closePath();
  const body = new ExtrudeGeometry(cut, { depth: blade, steps: 14, bevelEnabled: false, curveSegments: 6 });
  body.rotateX(Math.PI / 2);
  const p = body.attributes.position;
  const uv = body.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const k = -p.getY(i) / blade; // 0 at the shoulder, 1 at the toe
    const narrow = k < 0.09 ? 0.45 + 0.55 * Math.sin((k / 0.09) * Math.PI * 0.5) : k > 0.95 ? 1 - ((k - 0.95) / 0.05) ** 2 * 0.28 : 1;
    const thick = p.getZ(i) < 0 ? 0.45 + 0.75 * Math.exp(-(((k - 0.66) / 0.3) ** 2)) : 1;
    p.setXYZ(i, p.getX(i) * narrow, p.getY(i) - BAT.handle, p.getZ(i) * thick);
    uv.setXY(i, p.getX(i) / 0.11 + 0.5, 1 - k);
  }
  body.computeVertexNormals();
  g.add(mesh(body, new MeshStandardMaterial({ map: wood, roughness: 0.55 })));
  const label = canvas(128, 256, (c) => {
    c.fillStyle = accent;
    c.beginPath();
    c.moveTo(14, 20);
    c.lineTo(114, 4);
    c.lineTo(114, 190);
    c.lineTo(64, 250);
    c.lineTo(14, 190);
    c.fill();
    c.fillStyle = '#fff';
    c.font = '800 34px system-ui';
    c.textAlign = 'center';
    c.save();
    c.translate(76, 108);
    c.rotate(-Math.PI / 2);
    c.fillText('INNINGS', 0, 0);
    c.restore();
  });
  const sticker = new MeshStandardMaterial({ map: label, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
  const front = mesh(new BoxGeometry(0.075, 0.17, 0.001), sticker, [0, -BAT.handle - 0.16, 0.0085]);
  front.castShadow = false;
  g.add(front);
  g.add(mesh(new CapsuleGeometry(0.0165, BAT.handle - 0.02, 4, 10), mat('#23262b', 0.95), [0, -BAT.handle / 2, -0.012]));
  for (let i = 0; i < 9; i++) g.add(mesh(new TorusGeometry(0.0165, 0.0018, 4, 12), mat(accent, 0.9), [0, -0.03 - i * 0.027, -0.012], [Math.PI / 2, 0, 0]));
  return g;
}

/** Batting pads, thigh to instep, on both shins. */
export function wearPads(f: Figure, color = '#f3f3ee', trim = '#20304f') {
  const ribs = canvas(256, 256, (c) => {
    c.fillStyle = color;
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9; i++) {
      const x = 12 + i * 29;
      const s = c.createLinearGradient(x - 14, 0, x + 14, 0);
      s.addColorStop(0, 'rgb(40 45 60 / 0.42)');
      s.addColorStop(0.22, 'rgb(255 255 255 / 0)');
      s.addColorStop(0.8, 'rgb(255 255 255 / 0)');
      s.addColorStop(1, 'rgb(40 45 60 / 0.42)');
      c.fillStyle = s;
      c.fillRect(x - 14, 0, 28, 256);
    }
    c.fillStyle = trim;
    c.fillRect(0, 0, 256, 7);
  });
  const face = new MeshStandardMaterial({ map: ribs, roughness: 0.7, side: DoubleSide });
  const plain = mat(color, 0.75);
  const strap = mat('#dfe0dc', 0.9);
  for (const s of ['L', 'R']) {
    const knee = f.rest[`${s}_Calf`].at;
    const ankle = f.rest[`${s}_Foot`].at;
    const g = hang(f, `${s}_Calf`);
    const tall = knee.y - ankle.y;
    const slope = Math.atan2(ankle.x - knee.x, tall);
    const pad = new Group();
    pad.rotation.z = slope;
    g.add(pad);
    const shin = new CylinderGeometry(0.083, 0.07, tall + 0.03, 18, 6, true, -1.75, 3.5);
    pad.add(mesh(shin, face, [0, -tall / 2 - 0.03, 0.012]));
    // Three rolls across the knee, and a flap over the thigh.
    for (let i = 0; i < 3; i++) pad.add(mesh(new CapsuleGeometry(0.03, 0.085, 4, 10), plain, [0, 0.055 - i * 0.043, 0.082 - Math.abs(i - 1) * 0.006], [0, 0, Math.PI / 2]));
    const flap = new CylinderGeometry(0.096, 0.088, 0.13, 16, 3, true, -1.25, 2.5);
    const top = hang(f, `${s}_Thigh`);
    const from = f.rest[`${s}_Thigh`].at;
    top.add(mesh(flap, face, [knee.x - from.x, knee.y - from.y + 0.135, 0.012]));
    for (const y of [-0.13, -0.3]) pad.add(mesh(new TorusGeometry(0.066, 0.009, 5, 18, Math.PI), strap, [0, y, 0.0], [Math.PI / 2, 0, Math.PI]));
  }
}

/** Padded gloves: a roll on each finger joint and a block over the back of the hand. */
export function wearGloves(f: Figure, color = '#f5f5f0', trim = '#20304f') {
  const white = mat(color, 0.8);
  const dark = mat(trim, 0.8);
  for (const s of ['L', 'R']) {
    const wrist = f.rest[`${s}_Hand`].at;
    const roll = (bone: string, to: Vector3, r: number, m = white) => {
      const from = f.rest[bone].at;
      const line = to.clone().sub(from);
      const o = mesh(new CapsuleGeometry(r, line.length() * 0.75, 3, 8), m);
      o.position.copy(line).multiplyScalar(0.5);
      o.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), line.normalize());
      hang(f, bone).add(o);
    };
    for (const n of ['1', '2', '3', '4']) {
      const [a, b, c] = [`${s}_Finger${n}`, `${s}_Finger${n}1`, `${s}_Finger${n}2`];
      roll(a, f.rest[b].at, 0.0145);
      roll(b, f.rest[c].at, 0.0138);
      roll(c, f.rest[c].at.clone().multiplyScalar(2).sub(f.rest[b].at), 0.0125);
    }
    roll(`${s}_Finger0`, f.rest[`${s}_Finger01`].at, 0.016);
    roll(`${s}_Finger01`, f.rest[`${s}_Finger02`].at, 0.015);
    const knuckle = f.rest[`${s}_Finger2`].at.clone().add(f.rest[`${s}_Finger3`].at).multiplyScalar(0.5);
    const palm = knuckle.clone().sub(wrist);
    const back = mesh(new CapsuleGeometry(0.03, 0.03, 4, 10), white);
    back.scale.set(1, 1, 1.35);
    back.position.copy(palm).multiplyScalar(0.55);
    back.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), palm.clone().normalize());
    hang(f, `${s}_Hand`).add(back);
    const elbow = f.rest[`${s}_Forearm`].at;
    const cuff = mesh(new CylinderGeometry(0.041, 0.037, 0.075, 14, 1, true), new MeshStandardMaterial({ color: trim, roughness: 0.85, side: DoubleSide }));
    const arm = elbow.clone().sub(wrist).normalize();
    cuff.position.copy(arm).multiplyScalar(0.025);
    cuff.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), arm);
    hang(f, `${s}_Hand`).add(cuff);
    void dark;
  }
}

/** A helmet with a peak and a grille, on the head holder. */
export function wearHelmet(f: Figure, color = '#16305f') {
  const shell = new MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.05, side: DoubleSide });
  const steel = mat('#c9ced4', 0.3, { metalness: 0.75 });
  const g = new Group();
  g.position.copy(SHELL.at);
  f.head.add(g);
  const [a, b, c] = [SHELL.r.x * 1.13, SHELL.r.y * 1.1, SHELL.r.z * 1.13];
  const dome = new SphereGeometry(1, 36, 26);
  const p = dome.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    // Cut up over the brow in front, down behind the ears and neck.
    const low = z > 0.35 ? 0.2 : z > -0.1 ? 0.2 - ((0.35 - z) / 0.45) * 0.85 : -0.68;
    if (y < low) {
      const k = Math.sqrt(Math.max(0, 1 - low * low)) / Math.max(0.05, Math.hypot(x, z));
      x *= k;
      z *= k;
      y = low;
    }
    p.setXYZ(i, x * a, y * b, z * c);
  }
  dome.computeVertexNormals();
  g.add(mesh(dome, shell));
  const brim = new Shape();
  brim.absellipse(0, 0, a * 0.98, 0.075, 0, Math.PI, false, 0);
  const peak = new ExtrudeGeometry(brim, { depth: 0.006, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2, curveSegments: 18 });
  g.add(mesh(peak, shell, [0, b * 0.24, c * 0.74], [Math.PI / 2 + 0.2, 0, 0]));
  for (let i = 0; i < 4; i++) {
    const wide = 1.0 - i * 0.045;
    const bar = mesh(new TorusGeometry(a * 1.03 * wide, 0.0027, 6, 30, Math.PI), steel, [0, -0.028 - i * 0.021, 0.02], [Math.PI / 2, 0, 0]);
    bar.scale.set(1, 1.24, 1);
    g.add(bar);
  }
  for (const x of [-1, 1]) for (const k of [0.42]) {
    const w = a * 1.0;
    g.add(mesh(new CylinderGeometry(0.0024, 0.0024, 0.072, 6), steel, [x * w * k, -0.058, 0.02 + a * 1.24 * Math.sqrt(1 - k * k)], [0.05, 0, 0]));
  }
}

export function wearCap(f: Figure, color = '#16305f') {
  const cloth = new MeshStandardMaterial({ color, roughness: 0.9, side: DoubleSide });
  const g = new Group();
  g.position.copy(SHELL.at);
  f.head.add(g);
  const [a, b, c] = [SHELL.r.x * 1.07, SHELL.r.y * 1.02, SHELL.r.z * 1.07];
  const crown = new SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, 1.3);
  crown.scale(a, b, c);
  g.add(mesh(crown, cloth, [0, 0.004, 0], [-0.12, 0, 0]));
  const brim = new Shape();
  brim.absellipse(0, 0, a * 0.86, 0.075, 0, Math.PI, false, 0);
  g.add(mesh(new ExtrudeGeometry(brim, { depth: 0.004, bevelEnabled: false, curveSegments: 16 }), cloth, [0, b * 0.36, c * 0.8], [Math.PI / 2 + 0.22, 0, 0]));
}

export function makeBall(color = '#a3131c') {
  const g = new Group();
  g.add(mesh(new SphereGeometry(0.036, 24, 18), mat(color, 0.35)));
  for (const y of [-0.0045, 0, 0.0045]) g.add(mesh(new TorusGeometry(Math.sqrt(0.0363 ** 2 - y * y), 0.0011, 4, 36), mat('#f3ead6', 0.7), [0, y, 0], [Math.PI / 2, 0, 0]));
  return g;
}

export function tintBall(ball: Group, kind: 'red' | 'white' | 'pink') {
  const [skin, seam] = { red: ['#a3131c', '#f3ead6'], white: ['#f6f4ee', '#2f6b46'], pink: ['#ff4f86', '#1d1d1d'] }[kind];
  ball.children.forEach((c, i) => ((c as Mesh).material as MeshStandardMaterial).color.set(i ? seam : skin));
}

export interface Wicket { group: Group; stumps: Mesh[]; bails: Mesh[]; reset(): void }
export function makeWicket(): Wicket {
  const wood = mat('#e6c98f', 0.5);
  const group = new Group();
  const profile = [[0.0, 0], [0.018, 0], [0.018, 0.66], [0.02, 0.665], [0.018, 0.7], [0.009, 0.705], [0.009, 0.7], [0.016, 0.711], [0, 0.711]].map(([x, y]) => new Vector2(x, y));
  const stumps = [-0.096, 0, 0.096].map((x) => {
    const s = mesh(new LatheGeometry(profile, 14), wood, [x, 0, 0]);
    group.add(s);
    return s;
  });
  const bails = [-0.048, 0.048].map((x) => {
    const b = mesh(new CapsuleGeometry(0.0085, 0.085, 3, 8), wood, [x, 0.719, 0], [0, 0, Math.PI / 2]);
    group.add(b);
    return b;
  });
  return {
    group, stumps, bails,
    reset() {
      stumps.forEach((s, i) => { s.position.set((i - 1) * 0.096, 0, 0); s.rotation.set(0, 0, 0); });
      bails.forEach((b, i) => { b.position.set(i ? 0.048 : -0.048, 0.719, 0); b.rotation.set(0, 0, Math.PI / 2); });
    },
  };
}
