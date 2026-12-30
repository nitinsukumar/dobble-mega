import { Bone, BufferAttribute, BufferGeometry, CanvasTexture, Color, Group, Matrix4, MeshStandardMaterial, Quaternion, SRGBColorSpace, Skeleton, SkinnedMesh, TextureLoader, Vector3, type Texture } from 'three';
import { loadPack, urlOf, type Pack } from './pack.ts';

import { FACES, type FaceId, type Kit } from './people.ts';

export interface Person { face: FaceId; kit: Kit; tall: number; broad: number }

export interface Figure {
  group: Group;
  bones: Record<string, Bone>;
  /** each joint's place and turn when standing in the model's own rest */
  rest: Record<string, { at: Vector3; q: Quaternion }>;
  order: { name: string; parent: string | null }[];
  head: Group;
  dispose(): void;
}

const load = (url: string, color = false) =>
  new TextureLoader().loadAsync(url).then((t) => {
    t.flipY = false;
    if (color) t.colorSpace = SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  });
const image = (url: string) =>
  new Promise<HTMLImageElement>((done, fail) => {
    const i = new Image();
    i.onload = () => done(i);
    i.onerror = () => fail(new Error(url));
    i.src = url;
  });
const shared = new Map<string, Promise<Texture>>();
const share = (url: string, color = false) => {
  let t = shared.get(url);
  if (!t) shared.set(url, (t = load(url, color)));
  return t;
};

let cloth: Promise<{ detail: Uint8ClampedArray; mask: Uint8ClampedArray }> | null = null;
const SIZE = 1024;
const pixels = async (url: string) => {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = false;
  g.drawImage(await image(url), 0, 0, SIZE, SIZE);
  return g.getImageData(0, 0, SIZE, SIZE).data;
};

const painted = new Map<string, Promise<CanvasTexture>>();
/** The same shirt on the same skin is only painted once. */
function dressed(kit: Kit, skin: string): Promise<CanvasTexture> {
  const key = JSON.stringify([kit, skin]);
  const had = painted.get(key);
  painted.delete(key);
  const t = had ?? paint(kit, skin);
  painted.set(key, t);
  if (painted.size > 40) {
    const [old, tex] = painted.entries().next().value!;
    painted.delete(old);
    // Anyone still wearing it has it sent to the graphics card again.
    void tex.then((x) => x.dispose());
  }
  return t;
}
/** Paints a kit: flat colours, then the folds of real cloth and the marks of real skin over them. */
async function paint(kit: Kit, skin: string): Promise<CanvasTexture> {
  cloth ??= Promise.all([pixels(urlOf('body-detail.webp')), pixels(urlOf('body-mask.webp'))]).then(([detail, mask]) => ({ detail, mask }));
  const { detail, mask } = await cloth;
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = kit.shirt;
  g.fillRect(0, 0, SIZE, SIZE);
  // The shirt lies open: its back is the upper half, upside down, and its front the lower.
  g.fillStyle = kit.trim;
  g.fillRect(SIZE * 0.31, 0, SIZE * 0.022, SIZE * 0.86);
  g.fillRect(SIZE * 0.668, 0, SIZE * 0.022, SIZE * 0.86);
  if (kit.name || kit.number) {
    g.save();
    g.translate(SIZE / 2, SIZE * 0.4);
    g.rotate(Math.PI);
    if (kit.mirror) g.scale(-1, 1);
    g.textAlign = 'center';
    g.fillStyle = kit.trim;
    g.font = '700 38px system-ui, sans-serif';
    if (kit.name) g.fillText(kit.name.toUpperCase(), 0, 60, 230);
    g.font = '800 128px system-ui, sans-serif';
    if (kit.number) g.fillText(kit.number, 0, 185, 230);
    g.restore();
    if (kit.number) {
      // Small on the chest too.
      g.save();
      g.translate(SIZE * 0.415, SIZE * 0.63);
      if (kit.mirror) g.scale(-1, 1);
      g.textAlign = 'center';
      g.fillStyle = kit.trim;
      g.font = '800 44px system-ui, sans-serif';
      g.fillText(kit.number, 0, 0);
      g.restore();
    }
  }
  const img = g.getImageData(0, 0, SIZE, SIZE);
  const d = img.data;
  const rgb = (s: string) => {
    const n = parseInt(s.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  };
  const [sleeve, legs, arm, shoe] = [kit.sleeve, kit.trousers, skin, kit.shoe].map(rgb);
  for (let i = 0; i < d.length; i += 4) {
    const [r, gg, b] = [mask[i], mask[i + 1], mask[i + 2]];
    const flat = r > 128 && gg > 128 ? shoe : gg > 128 ? legs : b > 200 ? arm : b > 60 ? sleeve : null;
    const k = detail[i] / 128;
    for (let j = 0; j < 3; j++) d[i + j] = (flat ? flat[j] : d[i + j]) * k;
  }
  g.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function geometry(pack: Pack, group: string, shape?: (p: Vector3) => void): BufferGeometry {
  const g = new BufferGeometry();
  const ints = pack.array(`${group}position`);
  const pos = new Float32Array(ints.length);
  const p = new Vector3();
  for (let i = 0; i < ints.length; i += 3) {
    p.set(ints[i], ints[i + 1], ints[i + 2]).multiplyScalar(pack.header.scale);
    shape?.(p);
    p.toArray(pos, i);
  }
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(pack.array(`${group}normal`), 3, true));
  g.setAttribute('uv', new BufferAttribute(pack.array(`${group}uv`), 2, true));
  g.setAttribute('skinIndex', new BufferAttribute(pack.array(`${group}joints`), 4));
  g.setAttribute('skinWeight', new BufferAttribute(pack.array(`${group}weights`), 4, true));
  g.setIndex(new BufferAttribute(pack.array(`${group}index`), 1));
  return g;
}

/** The helmet's inside, about the head joint: hair that would poke through is tucked under it. */
export const SHELL = { at: new Vector3(0, 0.105, 0.012), r: new Vector3(0.098, 0.122, 0.121) };

export async function makeFigure(person: Person, helmet = false): Promise<Figure> {
  const face = FACES[person.face];
  const [body, head, normal, skin, bumps, kit] = await Promise.all([
    loadPack('body'), loadPack(face.file), share(urlOf('body-normal.webp')), share(urlOf(`${face.file}.webp`), true), share(urlOf(`${face.file}-n.webp`)), dressed(person.kit, face.skin),
  ]);
  const bones: Record<string, Bone> = {};
  const rest: Figure['rest'] = {};
  const list: Bone[] = [];
  const names = body.header.bones!;
  for (const b of names) {
    const bone = new Bone();
    bone.name = b.name;
    bones[b.name] = bone;
    rest[b.name] = { at: new Vector3(...b.at), q: new Quaternion(...b.q) };
    list.push(bone);
    if (b.parent >= 0) list[b.parent].add(bone);
  }
  const inverses = names.map((b) => new Matrix4().compose(rest[b.name].at, rest[b.name].q, new Vector3(1, 1, 1)).invert());
  const skeleton = new Skeleton(list, inverses);
  const group = new Group();
  group.add(list[0]);
  const made: { dispose(): void }[] = [];
  const add = (g: BufferGeometry, m: MeshStandardMaterial) => {
    const mesh = new SkinnedMesh(g, m);
    mesh.bind(skeleton, new Matrix4());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    made.push(g, m);
    return mesh;
  };
  add(geometry(body, ''), new MeshStandardMaterial({ map: kit, normalMap: normal, roughness: 0.82 }));
  const at = rest.Head.at;
  const tuck = helmet
    ? (p: Vector3) => {
        const x = (p.x - at.x - SHELL.at.x) / SHELL.r.x;
        const y = (p.y - at.y - SHELL.at.y) / SHELL.r.y;
        const z = (p.z - at.z - SHELL.at.z) / SHELL.r.z;
        const d = Math.hypot(x, y, z);
        if (y > -0.35 && d > 0.96 && (z < 0.55 || y > 0.3)) p.set(at.x + SHELL.at.x + (x / d) * SHELL.r.x * 0.96, at.y + SHELL.at.y + (y / d) * SHELL.r.y * 0.96, at.z + SHELL.at.z + (z / d) * SHELL.r.z * 0.96);
      }
    : undefined;
  add(geometry(head, 'solid.', tuck), new MeshStandardMaterial({ map: skin, normalMap: bumps, roughness: 0.62 }));
  if (head.has('hair.position') && !helmet) {
    const map = await share(urlOf(`${face.file}-h.webp`), true);
    const m = new MeshStandardMaterial({ map, alphaTest: 0.45, roughness: 0.8 });
    add(geometry(head, 'hair.'), m);
  }
  const holder = new Group();
  // Things worn on the head hang here, in upright axes about the head joint.
  holder.quaternion.copy(rest.Head.q).invert();
  bones.Head.add(holder);
  group.scale.setScalar(person.tall / 1.8);
  return {
    group, bones, rest, head: holder,
    order: names.map((b) => ({ name: b.name, parent: b.parent < 0 ? null : names[b.parent].name })),
    dispose: () => made.forEach((x) => x.dispose()),
  };
}
export const tint = (s: string) => new Color(s);
