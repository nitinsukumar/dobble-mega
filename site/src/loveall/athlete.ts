import { Bone, BufferAttribute, BufferGeometry, Color, Matrix4, MeshStandardMaterial, Skeleton, SkinnedMesh, Vector3 } from 'three';

/** The parts scripts/build-athletes.py marks, in its order. */
const PARTS = ['skin', 'shirt', 'shorts', 'shoe', 'sole', 'sock', 'hair', 'eye', 'trim', 'lips'] as const;
export type Build = 'man' | 'woman' | 'stout';
export type Look = Record<(typeof PARTS)[number], string>;

interface Header {
  scale: number;
  count: number;
  bones: { name: string; parent: number; at: [number, number, number] }[];
  arrays: Record<string, { type: 'Uint16' | 'Int16' | 'Int8' | 'Uint8'; size: number; offset: number; length: number }>;
}
export interface Model {
  header: Header;
  array(name: string): Uint16Array | Int16Array | Int8Array | Uint8Array;
}

const TYPES = { Uint16: Uint16Array, Int16: Int16Array, Int8: Int8Array, Uint8: Uint8Array };

/** Reads one file made by scripts/build-athletes.py, already unzipped. */
export function readModel(buf: ArrayBuffer): Model {
  const n = new DataView(buf).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as Header;
  return {
    header,
    array(name) {
      const a = header.arrays[name];
      return new TYPES[a.type](buf, 4 + n + a.offset, a.length);
    },
  };
}

export interface Body {
  mesh: SkinnedMesh;
  bones: Record<string, Bone>;
  /** where each joint is when standing at rest */
  rest: Record<string, Vector3>;
  order: { name: string; parent: string | null }[];
}

export function makeBody(model: Model, look: Look, painted = true): Body {
  const { header } = model;
  const g = new BufferGeometry();
  const ints = model.array('position');
  const pos = new Float32Array(ints.length);
  for (let i = 0; i < ints.length; i++) pos[i] = ints[i] * header.scale;
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(model.array('normal'), 3, true));
  g.setAttribute('skinIndex', new BufferAttribute(model.array('joints'), 4));
  g.setAttribute('skinWeight', new BufferAttribute(model.array('weights'), 4, true));
  g.setIndex(new BufferAttribute(model.array('index'), 1));

  const part = model.array('part');
  const palette = PARTS.map((p) => new Color(look[p]));
  const color = new Float32Array(part.length * 3);
  const head = header.bones.find((b) => b.name === 'head')!.at;
  const c = new Color();
  for (let i = 0; i < part.length; i++) {
    c.copy(palette[part[i]]);
    const [x, y, z] = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    if (painted && part[i] === 0 && y > head[1] - 0.02) {
      // brows, lips and a little shade under the chin, painted on
      const up = y - head[1];
      const ax = Math.abs(x);
      if (z > head[2] + 0.06) {
        if (ax > 0.012 && ax < 0.052 && Math.abs(up - 0.098 - (ax < 0.036 ? (ax - 0.012) * 0.2 : 0.005 - (ax - 0.036) * 0.3)) < 0.0042) c.lerp(palette[6], 0.75);
        if (ax < 0.024 && Math.abs(up - 0.018) < 0.007) c.lerp(new Color('#9c4a44'), 0.4);
      }
    }
    color.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new BufferAttribute(color, 3));

  const list = header.bones.map((b) => {
    const bone = new Bone();
    bone.name = b.name;
    return bone;
  });
  const rest: Record<string, Vector3> = {};
  header.bones.forEach((b, i) => {
    rest[b.name] = new Vector3(...b.at);
    if (b.parent < 0) list[i].position.set(...b.at);
    else {
      const p = header.bones[b.parent].at;
      list[i].position.set(b.at[0] - p[0], b.at[1] - p[1], b.at[2] - p[2]);
      list[b.parent].add(list[i]);
    }
  });
  const mesh = new SkinnedMesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 }));
  mesh.add(list[0]);
  const inverses = header.bones.map((b) => new Matrix4().makeTranslation(-b.at[0], -b.at[1], -b.at[2]));
  mesh.bind(new Skeleton(list, inverses), new Matrix4());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return {
    mesh,
    rest,
    bones: Object.fromEntries(list.map((b) => [b.name, b])),
    order: header.bones.map((b) => ({ name: b.name, parent: b.parent < 0 ? null : header.bones[b.parent].name })),
  };
}
