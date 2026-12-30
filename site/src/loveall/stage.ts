import {
  BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace, Scene, SphereGeometry, TorusGeometry, type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HALF_L, HALF_W, SERVICE, netHeight, type SurfaceName } from '../../../shared/loveall/physics.ts';

/** The court's x stays x; along the court becomes -z, so the near player looks into the screen. */
export const SURFACE: Record<SurfaceName, { court: string; round: string; wall: string; grain: number }> = {
  hard: { court: '#2a5fa8', round: '#3d7d62', wall: '#12344a', grain: 9 },
  clay: { court: '#b9582f', round: '#ad512b', wall: '#1d4636', grain: 20 },
  grass: { court: '#5c9a45', round: '#4a8a3b', wall: '#1b3f33', grain: 22 },
};

const W = 24;
const L = 42;

function noise(seed: number) {
  let a = seed;
  return () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
}

/** The whole floor, painted once: surface, wear, mowing stripes and lines. */
function floor(surface: SurfaceName): Texture {
  const k = 48;
  const c = document.createElement('canvas');
  c.width = W * k;
  c.height = L * k;
  const g = c.getContext('2d')!;
  const s = SURFACE[surface];
  const px = (x: number) => (x + W / 2) * k;
  const py = (y: number) => (L / 2 - y) * k;
  const r = noise(7);
  g.fillStyle = s.round;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = s.court;
  if (surface !== 'clay') g.fillRect(px(-HALF_W - (surface === 'grass' ? 1.4 : 1.37)), py(HALF_L), (HALF_W * 2 + 2.74) * k, HALF_L * 2 * k);
  if (surface === 'grass') {
    for (let i = 0; i < 14; i++) {
      g.fillStyle = i % 2 ? 'rgb(255 255 220 / 0.07)' : 'rgb(0 30 0 / 0.07)';
      g.fillRect(0, i * 3 * k, c.width, 3 * k);
    }
  }
  // soft blotches, so nothing is one flat colour
  for (let i = 0; i < 260; i++) {
    const x = r() * c.width;
    const y = r() * c.height;
    const q = (0.5 + r() * 2.2) * k;
    const b = g.createRadialGradient(x, y, 0, x, y, q);
    const tone = r() < 0.5 ? '0 0 0' : '255 255 255';
    b.addColorStop(0, `rgb(${tone} / ${surface === 'hard' ? 0.022 : 0.045})`);
    b.addColorStop(1, `rgb(${tone} / 0)`);
    g.fillStyle = b;
    g.fillRect(x - q, y - q, q * 2, q * 2);
  }
  // wear behind each baseline, where people stand
  for (const e of [-1, 1]) {
    for (let i = 0; i < 90; i++) {
      const x = px((r() + r() + r() - 1.5) * 3.6);
      const y = py(e * (HALF_L + 0.2 + (r() - 0.4) * 1.5));
      const q = (0.25 + r() * 0.7) * k;
      const b = g.createRadialGradient(x, y, 0, x, y, q);
      const tone = surface === 'grass' ? '176 140 82' : surface === 'clay' ? '226 150 108' : '220 230 240';
      b.addColorStop(0, `rgb(${tone} / ${surface === 'hard' ? 0.012 : 0.13})`);
      b.addColorStop(1, `rgb(${tone} / 0)`);
      g.fillStyle = b;
      g.fillRect(x - q, y - q, q * 2, q * 2);
    }
  }
  g.fillStyle = '#f7f8f4';
  const line = (x1: number, y1: number, x2: number, y2: number, w: number) => {
    const t = w / 2;
    g.fillRect(px(Math.min(x1, x2) - t), py(Math.max(y1, y2) + t), (Math.abs(x2 - x1) + w) * k, (Math.abs(y2 - y1) + w) * k);
  };
  const doubles = HALF_W + 1.37;
  for (const x of [-HALF_W, HALF_W, -doubles, doubles]) line(x, -HALF_L, x, HALF_L, 0.055);
  for (const y of [-SERVICE, SERVICE]) line(-HALF_W, y, HALF_W, y, 0.055);
  for (const y of [-HALF_L, HALF_L]) line(-doubles, y, doubles, y, 0.09);
  line(0, -SERVICE, 0, SERVICE, 0.055);
  line(0, HALF_L - 0.12, 0, HALF_L, 0.055);
  line(0, -HALF_L, 0, -HALF_L + 0.12, 0.055);
  // grain over everything, lines too
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * s.grain * 2;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function mesh(): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.strokeStyle = 'rgb(16 20 24 / 0.95)';
  g.lineWidth = 6;
  g.strokeRect(0, 0, 64, 64);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** A strip that follows the sag of the net between two heights. */
function strip(low: (x: number) => number, high: (x: number) => number, z = 0) {
  const n = 24;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const x = -6.4 + (12.8 * i) / n;
    pos.push(x, low(x), z, x, high(x), z);
    uv.push((x + 6.4) / 0.09, low(x) / 0.09, (x + 6.4) / 0.09, high(x) / 0.09);
    if (i < n) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function net(): Group {
  const g = new Group();
  // stretch the sag out to the doubles posts
  const top = (x: number) => netHeight(x * 0.8);
  const web = new Mesh(strip(() => 0.02, top), new MeshBasicMaterial({ map: mesh(), transparent: true, alphaTest: 0.05, side: DoubleSide, depthWrite: false }));
  const white = new MeshStandardMaterial({ color: '#f6f7f4', roughness: 0.8, side: DoubleSide });
  const tape = new Mesh(strip((x) => top(x) - 0.06, top, 0.012), white);
  const back = new Mesh(strip((x) => top(x) - 0.06, top, -0.012), white);
  tape.castShadow = true;
  const strap = new Mesh(new BoxGeometry(0.05, top(0), 0.03), white);
  strap.position.y = top(0) / 2;
  g.add(web, tape, back, strap);
  for (const x of [-6.4, 6.4]) {
    const post = new Mesh(new CylinderGeometry(0.045, 0.045, 1.12, 12), new MeshStandardMaterial({ color: '#23352f', roughness: 0.45, metalness: 0.4 }));
    post.position.set(x, 0.56, 0);
    post.castShadow = true;
    g.add(post);
  }
  // the net's own soft shadow
  const shade = new Mesh(new PlaneGeometry(12.8, 0.9), new MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.16, depthWrite: false }));
  shade.rotation.x = -Math.PI / 2;
  shade.position.set(-0.3, 0.006, -0.42);
  g.add(shade);
  return g;
}

function sign(text: string, back: string): Texture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = back;
  g.fillRect(0, 0, 1024, 128);
  g.fillStyle = '#fff';
  g.font = "800 72px 'Figtree Variable', system-ui, sans-serif";
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 512, 68);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const CROWD = ['#c3c8ca', '#96463c', '#3d5778', '#b8995c', '#4a6757', '#7d8187', '#d4cfc4', '#5f4a66', '#a76c56', '#2f3a47', '#5d7c93', '#dadcd8'];
const FACES = ['#8d5a3a', '#c68d68', '#6b4028', '#e0b092', '#a8704a'];

/** Someone sitting down: shoulders, arms in their lap and dark trousers, or a head with hair. */
function seated(): BufferGeometry {
  const shade = (g: BufferGeometry, k: number) => {
    const n = g.getAttribute('position').count;
    g.setAttribute('color', new BufferAttribute(new Float32Array(n * 3).fill(k), 3));
    return g;
  };
  const arm = (s: number) => shade(new CapsuleGeometry(0.05, 0.24, 1, 5).rotateX(-0.75).rotateZ(s * 0.25).translate(s * 0.2, -0.03, 0.12), 0.8);
  return mergeGeometries([
    shade(new CapsuleGeometry(0.155, 0.26, 3, 8).scale(1.12, 1, 0.72), 1),
    arm(-1),
    arm(1),
    shade(new BoxGeometry(0.32, 0.13, 0.4).translate(0, -0.25, 0.2), 0.22),
  ]);
}
function hairy(): BufferGeometry {
  const g = new SphereGeometry(0.105, 9, 7).scale(0.9, 1.12, 1);
  const p = g.getAttribute('position');
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.fill(p.getY(i) > 0.055 || p.getZ(i) < -0.03 ? 0.13 : 1, i * 3, i * 3 + 3);
  g.setAttribute('color', new BufferAttribute(c, 3));
  return g;
}

/** Stands on three sides, filled with people. They bob when a point is won. */
function stands(wall: string, text: string): { group: Group; cheer(t: number, on: number): void } {
  const group = new Group();
  const concrete = new MeshStandardMaterial({ color: '#7d868c', roughness: 0.95 });
  const seat = new MeshStandardMaterial({ color: '#2a4a5e', roughness: 0.9 });
  const boards = new MeshStandardMaterial({ color: wall, roughness: 0.85 });
  const r = noise(99);
  const people: { m: Matrix4; shirt: string; face: string; at: number }[] = [];
  const steps: BufferGeometry[] = [];
  const seats: BufferGeometry[] = [];
  const side = (length: number, rows: number, place: Matrix4) => {
    for (let i = 0; i < rows; i++) {
      const y = 1.25 + i * 0.52;
      const z = -i * 0.88;
      steps.push(new BoxGeometry(length, y, 0.88).translate(0, y / 2, z).applyMatrix4(place));
      seats.push(new BoxGeometry(length, 0.36, 0.08).translate(0, y + 0.22, z - 0.36).applyMatrix4(place));
      for (let x = -length / 2 + 0.4; x < length / 2 - 0.3; x += 0.62) {
        // aisles, and a few empty seats
        if (Math.abs(((x + 200) % 8.6) - 4.3) < 0.55 || r() < 0.13) continue;
        const m = new Matrix4().makeRotationY((r() - 0.5) * 0.5).setPosition(x + (r() - 0.5) * 0.12, y + 0.36 + r() * 0.07, z - 0.05);
        people.push({ m: place.clone().multiply(m), shirt: CROWD[Math.floor(r() * CROWD.length)], face: FACES[Math.floor(r() * FACES.length)], at: r() * 7 });
      }
    }
  };
  const far = -HALF_L - 7.2;
  const wide = 10.6;
  side(27, 15, new Matrix4().makeTranslation(0, 0, far - 0.6));
  side(36, 13, new Matrix4().makeRotationY(Math.PI / 2).setPosition(-wide - 0.6, 0, 1));
  side(36, 13, new Matrix4().makeRotationY(-Math.PI / 2).setPosition(wide + 0.6, 0, 1));
  const step = new Mesh(mergeGeometries(steps), concrete);
  step.receiveShadow = true;
  group.add(step, new Mesh(mergeGeometries(seats), seat));

  const wallAt = (length: number, x: number, z: number, turn: number, text: string) => {
    const w = new Mesh(new BoxGeometry(length, 1.3, 0.12), boards);
    w.position.set(x, 0.65, z);
    w.rotation.y = turn;
    w.receiveShadow = true;
    group.add(w);
    const n = Math.round(length / 9);
    const t = sign(text, wall);
    for (let i = 0; i < n; i++) {
      const p = new Mesh(new PlaneGeometry(8, 1), new MeshStandardMaterial({ map: t, roughness: 0.85 }));
      const o = (i - (n - 1) / 2) * (length / n);
      p.position.set(x + Math.cos(turn) * o + Math.sin(turn) * 0.07, 0.66, z - Math.sin(turn) * o + Math.cos(turn) * 0.07);
      p.rotation.y = turn;
      group.add(p);
    }
  };
  wallAt(wide * 2 + 0.6, 0, far, 0, text);
  wallAt(36, -wide, 1, Math.PI / 2, text);
  wallAt(36, wide, 1, -Math.PI / 2, text);

  const bodies = new InstancedMesh(seated(), new MeshStandardMaterial({ roughness: 0.95, vertexColors: true }), people.length);
  const heads = new InstancedMesh(hairy(), new MeshStandardMaterial({ roughness: 0.85, vertexColors: true }), people.length);
  const color = new Color();
  const lay = (t: number, on: number) => {
    const m = new Matrix4();
    people.forEach((p, i) => {
      const up = on * Math.max(0, Math.sin(t * 9 + p.at)) * 0.17;
      m.copy(p.m);
      m.elements[13] += up;
      bodies.setMatrixAt(i, m);
      m.elements[13] += 0.41;
      heads.setMatrixAt(i, m);
    });
    bodies.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true;
  };
  people.forEach((p, i) => {
    bodies.setColorAt(i, color.set(p.shirt));
    heads.setColorAt(i, color.set(p.face));
  });
  lay(0, 0);
  bodies.frustumCulled = heads.frustumCulled = false;
  group.add(bodies, heads);
  let still = true;
  return {
    group,
    cheer(t, on) {
      if (on <= 0 && still) return;
      still = on <= 0;
      lay(t, Math.max(0, on));
    },
  };
}

/** The umpire's chair and two benches. */
function furniture(): Group {
  const g = new Group();
  const wood = new MeshStandardMaterial({ color: '#d9d3c4', roughness: 0.7 });
  const dark = new MeshStandardMaterial({ color: '#24404f', roughness: 0.7 });
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m = wood) => {
    const b = new Mesh(new BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    b.castShadow = true;
    g.add(b);
  };
  for (const [x, z] of [[-7.5, -0.35], [-7.5, 0.35], [-8.2, -0.35], [-8.2, 0.35]]) box(0.07, 1.7, 0.07, x, 0.85, z);
  box(0.8, 0.08, 0.8, -7.85, 1.7, 0);
  box(0.08, 0.75, 0.8, -8.2, 2.1, 0);
  for (const y of [0.45, 0.85, 1.25]) box(0.05, 0.05, 0.7, -7.5, y, 0);
  const shirt = new Mesh(new CapsuleGeometry(0.19, 0.4, 4, 10), new MeshStandardMaterial({ color: '#1f3b52', roughness: 0.9 }));
  shirt.position.set(-7.95, 2.12, 0);
  const head = new Mesh(new SphereGeometry(0.12, 14, 10), new MeshStandardMaterial({ color: '#a8704a', roughness: 0.8 }));
  head.position.set(-7.93, 2.58, 0);
  const cap = new Mesh(new SphereGeometry(0.128, 14, 8, 0, 7, 0, 1.45), new MeshStandardMaterial({ color: '#f4f4ef', roughness: 0.8 }));
  cap.position.set(-7.93, 2.6, 0);
  g.add(shirt, head, cap);
  for (const z of [-3.4, 3.4]) {
    box(0.5, 0.07, 1.8, -8.4, 0.45, z, dark);
    box(0.06, 0.5, 1.8, -8.64, 0.72, z, dark);
    for (const e of [-0.8, 0.8]) box(0.4, 0.45, 0.06, -8.4, 0.22, z + e, dark);
  }
  return g;
}

export function makeRacket(color: string): Group {
  const g = new Group();
  const frame = new MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.25 });
  const hoop = new Mesh(new TorusGeometry(0.128, 0.0115, 8, 36), frame);
  hoop.scale.y = 1.3;
  hoop.position.y = 0.5;
  const grip = new Mesh(new CylinderGeometry(0.0155, 0.018, 0.2, 10), new MeshStandardMaterial({ color: '#23282c', roughness: 0.9 }));
  grip.position.y = 0.02;
  const shaft = new Mesh(new CylinderGeometry(0.0125, 0.0135, 0.12, 8), frame);
  shaft.position.y = 0.17;
  g.add(hoop, grip, shaft);
  for (const s of [-1, 1]) {
    const arm = new Mesh(new CylinderGeometry(0.0095, 0.0095, 0.17, 8), frame);
    arm.position.set(s * 0.042, 0.292, 0);
    arm.rotation.z = -s * 0.5;
    g.add(arm);
  }
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d')!;
  x.strokeStyle = '#f5f5ee';
  x.lineWidth = 2.4;
  for (let i = 8; i < 256; i += 15) {
    x.beginPath();
    x.moveTo(i, 0);
    x.lineTo(i, 256);
    x.moveTo(0, i);
    x.lineTo(256, i);
    x.stroke();
  }
  // an ellipse of strings that fills the hoop
  const disc = new BufferGeometry();
  const pos = [0, 0, 0];
  const uv = [0.5, 0.5];
  const idx: number[] = [];
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    pos.push(Math.cos(a) * 0.127, Math.sin(a) * 0.165, 0);
    uv.push(0.5 + Math.cos(a) / 2, 0.5 + Math.sin(a) / 2);
    if (i) idx.push(0, i, i + 1);
  }
  disc.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  disc.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  disc.setIndex(idx);
  const strings = new Mesh(disc, new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true, side: DoubleSide, depthWrite: false }));
  strings.position.y = 0.5;
  g.add(strings);
  g.traverse((o) => {
    if (o instanceof Mesh && o !== strings) o.castShadow = true;
  });
  return g;
}

const MOODS: { sky: [string, string, string]; sun: string; bright: number; air: string; sign: string; wall?: string }[] = [
  { sky: ['#1f8fe6', '#8fd6ff', '#e4f7ff'], sun: '#fff0d6', bright: 3.1, air: '#dcecff', sign: 'SEASIDE CUP' },
  { sky: ['#2a3358', '#6b7aa6', '#b9c3dc'], sun: '#cfdcff', bright: 2.3, air: '#c3cdf0', sign: 'STORM CUP', wall: '#2c2a5c' },
  { sky: ['#5a2f8c', '#ff8a5c', '#ffd98a'], sun: '#ffc98a', bright: 3.2, air: '#ffe0d0', sign: 'GOLDEN CUP', wall: '#7a1f3d' },
];

export interface Stage {
  scene: Scene;
  sun: DirectionalLight;
  /** `mood` is the cup being played: seaside, storm or sunset */
  dress(surface: SurfaceName, mood?: number): void;
  cheer(t: number, on: number): void;
}

export function makeStage(): Stage {
  const scene = new Scene();
  const sky = document.createElement('canvas');
  sky.width = 4;
  sky.height = 256;
  const g = sky.getContext('2d')!;
  const paint = (mood: number) => {
    const b = g.createLinearGradient(0, 0, 0, 256);
    MOODS[mood].sky.forEach((c, i) => b.addColorStop([0, 0.42, 0.5][i], c));
    g.fillStyle = b;
    g.fillRect(0, 0, 4, 256);
  };
  paint(0);
  const st = new CanvasTexture(sky);
  st.colorSpace = SRGBColorSpace;
  scene.add(new Mesh(new SphereGeometry(120, 24, 16), new MeshBasicMaterial({ map: st, side: BackSide, fog: false, toneMapped: false })));
  const air = new HemisphereLight('#dcecff', '#8a8468', 1.35);
  scene.add(air);
  const sun = new DirectionalLight('#fff0d6', 3.1);
  sun.position.set(-9, 17, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 17, bottom: -17, near: 2, far: 48 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  const ground = new Mesh(new PlaneGeometry(W, L), new MeshStandardMaterial({ roughness: 0.92 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground, net(), furniture());

  let crowd: ReturnType<typeof stands> | null = null;
  let now = '';
  return {
    scene,
    sun,
    dress(surface, mood = 0) {
      if (surface + mood === now) return;
      now = surface + mood;
      paint(mood);
      st.needsUpdate = true;
      sun.color.set(MOODS[mood].sun);
      sun.intensity = MOODS[mood].bright;
      air.color.set(MOODS[mood].air);
      const m = ground.material;
      m.map?.dispose();
      m.map = floor(surface);
      m.needsUpdate = true;
      if (crowd) scene.remove(crowd.group);
      crowd = stands(MOODS[mood].wall ?? SURFACE[surface].wall, MOODS[mood].sign);
      scene.add(crowd.group);
    },
    cheer: (t, on) => crowd?.cheer(t, on),
  };
}
