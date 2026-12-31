import { Matrix4, Quaternion, Vector3 } from 'three';
import type { ShotId } from '../../../shared/innings/batting.ts';
import type { Hand, Pose } from './rig.ts';

/**
 * Batting, for a right-hander. The body faces the off side: x is towards the bowler, y up, z towards
 * the off, from the ground between the feet at the stance. Times are seconds from the bat meeting the ball.
 */
type V3 = readonly [number, number, number];
export interface BatKey {
  t: number;
  hips: V3;
  turn: V3;
  chest: V3;
  /** front foot and back foot: x, height, z, yaw, heel */
  front: readonly [number, number, number, number, number];
  back: readonly [number, number, number, number, number];
  /** the top of the handle, the way the toe points, the way the face looks */
  grip: V3;
  toe: V3;
  face: V3;
}
const STANCE: Omit<BatKey, 't'> = {
  hips: [-0.01, 0.86, -0.08], turn: [0.12, 0.34, 0], chest: [0.1, 0.36, 0.02],
  front: [0.19, 0, 0.0, 0.3, 0], back: [-0.19, 0, 0.0, 0.02, 0],
  grip: [0.0, 0.79, 0.3], toe: [-0.32, -0.94, 0.06], face: [0.94, -0.32, 0.1],
};
const LIFT: Partial<BatKey> = {
  hips: [-0.05, 0.87, -0.09], turn: [0.02, 0.3, 0], chest: [-0.14, 0.32, 0.02],
  grip: [-0.2, 1.06, 0.24], toe: [-0.72, 0.62, 0.02], face: [0.5, 0.6, 0.62],
};
const k = (t: number, o: Partial<BatKey>): BatKey => ({ ...STANCE, ...o, t });

/** The ball where it is met, in the batter's space, and which way it is meant to go. */
export interface Meet { ball: Vector3; way: Vector3; loft: boolean }
const v = (x: V3) => new Vector3(...x);
const arr = (a: Vector3): V3 => [a.x, a.y, a.z];
const SWEET = 0.66;
/** Where the top of the handle must be for the middle of the bat to be on the ball. */
const gripFor = (ball: Vector3, toe: V3, face: V3): V3 => arr(ball.clone().addScaledVector(v(toe).normalize(), -SWEET).addScaledVector(v(face).normalize(), -0.045));

/** Where each shot's bat can sensibly go: a wild swing at a ball it can't reach still looks like the shot. */
const REACH: Partial<Record<ShotId, { x: [number, number]; y: [number, number]; z: [number, number]; hands: V3 }>> = {
  square: { x: [-0.1, 0.3], y: [0.35, 1.35], z: [0.72, 1.4], hands: [-0.24, 1.08, 0.24] },
  late: { x: [-0.45, 0.1], y: [0.25, 1.0], z: [0.6, 1.2], hands: [-0.26, 1.02, 0.22] },
  pull: { x: [0.3, 0.7], y: [0.75, 1.6], z: [0.12, 0.8], hands: [-0.2, 1.24, 0.16] },
  sweep: { x: [0.85, 1.2], y: [0.12, 0.7], z: [0.05, 0.8], hands: [0.36, 0.78, 0.12] },
  reverse: { x: [0.8, 1.15], y: [0.12, 0.7], z: [0.1, 0.8], hands: [0.34, 0.8, 0.05] },
};
const over_ = (ball: Vector3) => Math.max(-0.06, Math.min(0.2, ball.z * 0.4));
const within = (n: number, [a, b]: [number, number]) => Math.max(a, Math.min(b, n));

/** Shots that are another with a different finish, or simply hit from somewhere else. */
const LIKE: Partial<Record<ShotId, ShotId>> = { hook: 'pull', upper: 'square', slog: 'sweep', paddle: 'sweep', inside: 'cover', helicopter: 'flick' };
export function batting(shot: ShotId, m: Meet): BatKey[] {
  const id = LIKE[shot] ?? shot;
  const can = REACH[id];
  const ball = can ? new Vector3(within(m.ball.x, can.x), within(m.ball.y, can.y), within(m.ball.z, can.z)) : new Vector3(Math.max(0.3, m.ball.x), Math.min(1.25, m.ball.y), within(m.ball.z, [-0.1, 1.15]));
  /** A cross bat points from the hands to the ball. */
  const across = (): V3 => arr(ball.clone().sub(v(can!.hands)).normalize());
  const way = m.way.clone().setY(0).normalize();
  const hold = (key: BatKey): BatKey[] => [key, { ...key, t: key.t + 0.45 }];
  const lift = k(-0.17, LIFT);
  const face = (y: number): V3 => [way.x, y, way.z];
  if (id === 'defend' || id === 'straight' || id === 'cover' || id === 'on' || id === 'flick' || id === 'scoop') {
    const leg = id === 'flick';
    const still = id === 'defend';
    // The front foot goes to the pitch of the ball, just inside its line.
    const step = Math.max(0.35, Math.min(0.86, ball.x - 0.24));
    const over = Math.max(-0.12, Math.min(0.42, ball.z - (leg ? 0.06 : 0.27)));
    const front = [step, 0, over, still ? 0.35 : leg ? 1.0 : 0.55, 0] as const;
    const body: Partial<BatKey> = {
      hips: [step * 0.62, 0.76, -0.08 + over * 0.5], turn: [0.25, 0.34, 0], chest: [0.12, 0.42, 0.05], front, back: [-0.21, 0, 0, 0.1, 0.42],
    };
    const toe: V3 = [still ? -0.3 : -0.16, -0.98, 0.1];
    const f = face(still ? -0.35 : m.loft ? 0.28 : -0.1);
    const contact = k(0, { ...body, grip: gripFor(ball, toe, f), toe, face: f });
    const down = k(-0.07, { ...body, grip: [ball.x - 0.34, 1.0, ball.z - 0.05], toe: [-0.95, -0.12, 0.06], face: [0.15, 0.9, 0.3], chest: [0.02, 0.4, 0.05] });
    const start = { ...lift, front: [step * 0.55, 0.05, over * 0.6, 0.35, -0.15] as const, hips: [step * 0.3, 0.83, -0.08] as V3 };
    if (still) return [k(-0.5, {}), k(-0.3, LIFT), { ...start, t: -0.17 }, k(-0.07, { ...body, grip: [ball.x - 0.2, 0.98, ball.z - 0.02], toe: [-0.62, -0.78, 0.06], face: [0.78, -0.5, 0.1] }), ...hold(contact)];
    if (id === 'scoop') {
      const low = k(0, { ...body, hips: [step * 0.5, 0.6, -0.05], chest: [0.4, 0.55, 0], toe: [0.75, -0.62, 0.15], face: [0.55, 0.8, 0], grip: gripFor(ball, [0.75, -0.62, 0.15], [0.55, 0.8, 0]) });
      return [k(-0.5, {}), start, low, k(0.12, { ...low, grip: [step * 0.55, 1.2, 0.3], toe: [0.5, 0.8, 0.1], face: [-0.8, 0.5, 0] }), ...hold(k(0.26, { ...low, grip: [step * 0.4, 1.35, 0.22], toe: [-0.3, 0.95, -0.1], face: [-0.9, -0.3, 0] }))];
    }
    const open = Math.atan2(way.z, way.x); // 0 straight, positive to the off
    const reach = m.loft ? 1.0 : 0.8;
    const through = k(0.09, {
      ...body, hips: [step * 0.7, 0.78, -0.06 + over * 0.5], turn: [0.45 - open * 0.2, 0.28, 0], chest: [0.35 - open * 0.25, 0.34, 0.06],
      grip: [ball.x - 0.05 + way.x * 0.1, 1.08, ball.z * 0.6 + way.z * 0.2 + 0.05], toe: [way.x * 0.95, 0.1 * reach, way.z * 0.95], face: [-0.1 * way.x, 1, -0.1 * way.z],
    });
    const high = m.loft || leg;
    const finish = k(0.25, {
      ...body, hips: [step * 0.74, 0.82, -0.06 + over * 0.5], turn: [0.6 - open * 0.25, 0.2, 0], chest: [0.55 - open * 0.3, 0.2, 0.06], back: [-0.17, 0, 0.02, 0.35, 0.75],
      grip: high ? [step * 0.78, 1.5, 0.0] : [step * 0.8 + 0.2, 1.42, 0.12 + way.z * 0.2], toe: high ? [-0.55, 0.35, -0.75] : [0.12 + way.x * 0.12, 0.95, -0.12 + way.z * 0.1], face: high ? [-0.5, -0.85, 0] : [-0.95, 0.12, 0.05],
    });
    if (shot === 'helicopter') {
      // The wrists carry it on round, up and over the head.
      const over = { ...body, hips: [step * 0.7, 0.82, -0.08 + over_(ball)] as V3, turn: [0.75, 0.12, 0] as V3, chest: [0.55, 0.1, 0] as V3, back: [-0.17, 0, 0.02, 0.5, 0.8] as const };
      return [k(-0.5, {}), start, down, contact, k(0.09, { ...over, grip: [step * 0.8 + 0.1, 1.2, 0.1], toe: [0.9, 0.35, -0.3], face: [-0.3, 0.9, 0.2] }), k(0.2, { ...over, grip: [step * 0.7, 1.62, 0.04], toe: [0.1, 0.65, -0.75], face: [-0.9, 0.2, -0.1] }), ...hold(k(0.32, { ...over, grip: [step * 0.62, 1.66, 0.06], toe: [-0.85, 0.3, -0.4], face: [-0.2, -0.9, 0.3] }))];
    }
    return [k(-0.5, {}), start, down, contact, through, ...hold(finish)];
  }
  // Back foot, or down on one knee.
  if (id === 'sweep') {
    const toe = across();
    const f: V3 = [0.6, shot === 'slog' ? 0.32 : -0.1, -0.6];
    const knee: Partial<BatKey> = { hips: [0.28, 0.5, -0.06], turn: [0.35, 0.3, 0], chest: [0.15, 0.42, 0], front: [0.72, 0, 0.12, 1.0, 0], back: [-0.3, 0, -0.02, 0.5, 1.1] };
    return [
      k(-0.5, {}), { ...lift, ...knee, grip: [-0.05, 0.98, 0.12], toe: [-0.6, 0.75, 0.25], hips: [0.1, 0.72, -0.08] }, k(-0.06, { ...knee, grip: [0.1, 0.72, 0.28], toe: [-0.45, -0.15, 0.88], face: [0.85, 0, 0.5] }),
      k(0, { ...knee, grip: gripFor(ball, toe, f), toe, face: f }), k(0.1, { ...knee, chest: [0.6, 0.35, 0], grip: [0.55, 0.82, 0.12], toe: [0.75, 0.15, -0.6], face: [-0.5, 0.1, -0.8] }),
      ...(shot === 'paddle' ? hold(k(0.16, { ...knee, chest: [0.6, 0.35, 0], grip: [0.5, 0.78, 0.08], toe: [0.5, -0.3, -0.78], face: [-0.3, 0.6, -0.6] })) : hold(k(0.24, { ...knee, chest: [0.75, 0.25, 0], grip: shot === 'slog' ? [0.34, 1.34, -0.1] : [0.42, 1.12, -0.1], toe: [-0.4, 0.45, -0.8], face: [-0.7, -0.6, 0] }))),
    ];
  }
  if (id === 'reverse') {
    // Down on one knee like a sweep, with the bat coming round the other way.
    const toe = across();
    const f: V3 = [0.6, m.loft ? 0.3 : -0.05, 0.7];
    const knee: Partial<BatKey> = { hips: [0.28, 0.52, -0.06], turn: [0.0, 0.32, 0], chest: [-0.1, 0.42, 0], front: [0.72, 0, 0.1, 0.5, 0], back: [-0.3, 0, -0.02, 0.3, 1.1] };
    return [
      k(-0.5, {}), { ...lift, ...knee, hips: [0.1, 0.72, -0.08], turn: [0.35, 0.3, 0], grip: [0.05, 1.0, 0.02], toe: [-0.35, 0.72, -0.55], face: [0.6, 0.1, -0.7] },
      k(-0.06, { ...knee, turn: [0.15, 0.32, 0], grip: [0.24, 0.84, 0.0], toe: [0.45, -0.1, -0.85], face: [0.8, 0, 0.45] }), k(0, { ...knee, grip: gripFor(ball, toe, f), toe, face: f }),
      k(0.1, { ...knee, turn: [-0.25, 0.3, 0], chest: [-0.3, 0.36, 0], grip: [0.4, 0.84, 0.3], toe: [0.25, 0.1, 0.95], face: [-0.7, 0.3, 0.3] }), ...hold(k(0.24, { ...knee, turn: [-0.4, 0.26, 0], chest: [-0.4, 0.3, 0], grip: [0.18, 1.08, 0.42], toe: [-0.6, 0.35, 0.7], face: [-0.5, -0.6, -0.4] })),
    ];
  }
  const deep = -0.36;
  if (id === 'punch') {
    // Up on the toes, back and across, and a straight bat with hardly any follow-through.
    const toe: V3 = [-0.12, -0.98, 0.1];
    const f = face(m.loft ? 0.25 : -0.12);
    const body: Partial<BatKey> = { hips: [-0.17, 0.92, -0.06], turn: [0.15, 0.2, 0], chest: [0.1, 0.26, 0], front: [0.02, 0.02, 0.03, 0.35, 0.3], back: [deep + 0.04, 0, 0.1, 0.05, 0.15] };
    const c = k(0, { ...body, grip: gripFor(ball, toe, f), toe, face: f });
    return [
      k(-0.5, {}), { ...lift, ...body, grip: [-0.26, 1.2, 0.2] }, k(-0.07, { ...body, grip: [ball.x - 0.3, 1.16, ball.z - 0.03], toe: [-0.9, -0.3, 0.06], face: [0.35, -0.85, 0.2] }), c,
      ...hold(k(0.12, { ...body, grip: [ball.x + 0.02 + way.x * 0.1, 1.24, ball.z * 0.8 + way.z * 0.12], toe: [way.x * 0.75, -0.35, way.z * 0.75], face: [way.x * 0.4, 0.9, way.z * 0.4] })),
    ];
  }
  if (id === 'glance') {
    const toe: V3 = [-0.05, -0.98, 0.16];
    const f: V3 = [0.5, -0.1, -0.85];
    const body: Partial<BatKey> = { hips: [-0.16, 0.9, -0.12], turn: [0.35, 0.2, 0], chest: [0.3, 0.28, 0], front: [0.06, 0, 0.02, 0.8, 0.2], back: [deep + 0.06, 0, 0.04, 0.5, 0] };
    const c = k(0, { ...body, grip: gripFor(ball, toe, f), toe, face: f });
    return [k(-0.5, {}), { ...lift, ...body, grip: LIFT.grip!, toe: LIFT.toe! }, c, ...hold(k(0.16, { ...body, chest: [0.6, 0.25, 0], grip: [0.18, 1.12, 0.05], toe: [0.35, -0.62, -0.7], face: [0.1, 0.5, -0.85] }))];
  }
  if (id === 'pull') {
    const toe = across();
    const f: V3 = [0.75, m.loft ? 0.25 : -0.25, -0.35];
    const body: Partial<BatKey> = { hips: [-0.2, 0.92, -0.2], turn: [0.55, 0.12, 0], chest: [0.35, 0.18, 0], front: [0.12, 0, -0.12, 1.1, 0.15], back: [deep, 0, 0.05, 0.6, 0.1] };
    return [
      k(-0.5, {}), { ...lift, ...body, turn: [0.1, 0.18, 0], chest: [-0.2, 0.2, 0], grip: [-0.28, 1.26, 0.1], toe: [-0.6, 0.78, 0.1], face: [0.4, 0.4, 0.8] },
      k(-0.06, { ...body, turn: [0.3, 0.14, 0], chest: [0.05, 0.18, 0], grip: [-0.1, 1.2, 0.22], toe: [-0.62, 0.15, 0.78], face: [0.75, 0, 0.6] }),
      k(0, { ...body, grip: gripFor(ball, toe, f), toe, face: f }),
      k(0.09, { ...body, turn: [0.9, 0.1, 0], chest: [0.7, 0.14, 0], grip: [0.28, 1.26, 0.02], toe: [0.72, 0.1, -0.68], face: [-0.6, 0, -0.75] }),
      ...hold(k(0.25, { ...body, turn: [1.15, 0.06, 0], chest: [0.75, 0.08, 0], back: [deep, 0, 0.05, 0.9, 0.6], grip: [0.0, 1.46, -0.3], toe: [-0.7, 0.2, -0.65], face: [-0.5, -0.4, 0.7] })),
    ];
  }
  const late = id === 'late';
  const toe = across();
  const f: V3 = late ? [0.5, 0.25, 0.85] : [0.72, m.loft ? 0.35 : -0.28, 0.62];
  const body: Partial<BatKey> = { hips: [-0.24, 0.84, 0.0], turn: [-0.2, 0.34, 0], chest: [-0.15, 0.4, 0], front: [0.08, 0, 0.02, 0.2, 0.35], back: [deep, 0, 0.24, -0.15, 0] };
  return [
    k(-0.5, {}), { ...lift, ...body, grip: [-0.34, 1.26, 0.16], toe: [-0.45, 0.88, -0.05], face: [0.5, 0.2, 0.85] },
    k(-0.06, { ...body, grip: [-0.26, 1.18, 0.3], toe: [-0.6, 0.12, 0.78], face: [0.7, 0.1, 0.65] }),
    k(0, { ...body, grip: gripFor(ball, toe, f), toe, face: f }),
    ...(late
      ? hold(k(0.14, { ...body, grip: [-0.12, 0.86, 0.42], toe: [0.1, -0.85, 0.5], face: [0.3, 0.4, 0.85] }))
      : [k(0.1, { ...body, turn: [0, 0.3, 0], chest: [0.15, 0.32, 0], grip: [0.0, 1.0, 0.36], toe: [0.82, 0.02, 0.55], face: [-0.4, 0.3, 0.85] }), ...hold(k(0.26, { ...body, turn: [0.15, 0.24, 0], chest: [0.4, 0.2, 0], grip: [0.12, 1.42, 0.12], toe: [0.15, 0.7, -0.66], face: [-0.9, 0.3, 0.1] }))]),
  ];
}
export const stance = (): BatKey => k(-9, {});
export const lifted = (): BatKey => k(-9, LIFT);
/** Leaving one alone: hands high, bat out of the way. */
export const leave = (): BatKey[] => [k(-0.5, {}), k(-0.3, LIFT), k(0, { hips: [-0.02, 0.86, -0.02], chest: [0, 0.3, 0], front: [0.32, 0, 0.12, 0.3, 0], grip: [-0.12, 1.42, 0.14], toe: [-0.3, 0.95, -0.1], face: [0.6, 0.2, 0.75] }), k(0.5, { hips: [-0.02, 0.86, -0.02], front: [0.32, 0, 0.12, 0.3, 0], grip: [-0.12, 1.42, 0.14], toe: [-0.3, 0.95, -0.1], face: [0.6, 0.2, 0.75] })];

const NUMS = ['hips', 'turn', 'chest', 'front', 'back', 'grip'] as const;
const frame = (toe: V3, face: V3) => {
  const y = v(toe).normalize().negate();
  const z = v(face).addScaledVector(y, -v(face).dot(y)).normalize();
  const x = y.clone().cross(z);
  return new Quaternion().setFromRotationMatrix(MAT.makeBasis(x, y, z));
};
const MAT = new Matrix4();

export interface BatPose { pose: Pose; grip: Vector3; bat: Quaternion }
/** The body and bat at a moment, eased through the keys. */
export function batAt(keys: BatKey[], t: number, look: Vector3): BatPose {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1].t) i++;
  const [a, b] = [keys[i], keys[Math.min(i + 1, keys.length - 1)]];
  const [p, n] = [keys[Math.max(0, i - 1)], keys[Math.min(i + 2, keys.length - 1)]];
  const span = Math.max(1e-6, b.t - a.t);
  const u = Math.max(0, Math.min(1, (t - a.t) / span));
  const slope = (x: number, y: number, z: number, t0: number, t1: number, t2: number) => (t2 - t0 < 1e-6 ? 0 : (y - x) * (z - y) <= 0 ? 0 : (z - x) / (t2 - t0));
  const mix = (f: (key: BatKey) => number) => {
    const [y0, y1] = [f(a), f(b)];
    const m0 = i === 0 ? 0 : slope(f(p), y0, y1, p.t, a.t, b.t) * span;
    const m1 = i + 2 >= keys.length ? 0 : slope(y0, y1, f(n), a.t, b.t, n.t) * span;
    const [u2, u3] = [u * u, u * u * u];
    return (2 * u3 - 3 * u2 + 1) * y0 + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * y1 + (u3 - u2) * m1;
  };
  const got = Object.fromEntries(NUMS.map((name) => [name, a[name].map((_, j) => mix((key) => key[name][j] as number))])) as Record<(typeof NUMS)[number], number[]>;
  const [qa, qb] = [frame(a.toe, a.face), frame(b.toe, b.face)];
  const bat = qa.slerp(qb, u);
  const grip = new Vector3(...(got.grip as [number, number, number]));
  return { pose: hold(got, grip, bat, look), grip, bat };
}

function hold(g: Record<(typeof NUMS)[number], number[]>, grip: Vector3, bat: Quaternion, look: Vector3): Pose {
  const down = new Vector3(0, -1, 0).applyQuaternion(bat);
  const hips = new Vector3(...(g.hips as [number, number, number]));
  const hand = (left: boolean): Hand => {
    // The top hand is the front one; the thumbs of both point down the handle.
    const spot = grip.clone().addScaledVector(down, left ? 0.06 : 0.165).add(new Vector3(0, 0, -0.012).applyQuaternion(bat));
    const shoulder = hips.clone().add(new Vector3(left ? 0.22 : -0.2, 0.52, 0.06));
    const along = spot.clone().sub(shoulder);
    along.addScaledVector(down, -along.dot(down)).normalize();
    const palm = left ? along.clone().cross(down) : down.clone().cross(along);
    return {
      at: spot.clone().addScaledVector(along, -0.082).addScaledVector(palm, -0.03),
      elbow: left ? new Vector3(0.75, 0.25, 0.1) : new Vector3(-0.7, -0.6, -0.15),
      along, palm, grip: 1,
    };
  };
  const foot = (f: number[]) => ({ at: new Vector3(f[0], f[1], f[2]), yaw: f[3], heel: f[4] });
  return { hips, turn: g.turn as [number, number, number], chest: g.chest as [number, number, number], look, feet: { L: foot(g.front), R: foot(g.back) }, hands: { L: hand(true), R: hand(false) } };
}

/**
 * Bowling, right arm. z is towards the batter from where the front foot lands, x to the bowler's left.
 * Times are seconds from letting go.
 */
interface BowlKey {
  t: number;
  hips: V3;
  turn: V3;
  chest: V3;
  left: readonly [number, number, number, number, number];
  right: readonly [number, number, number, number, number];
  /** the way each straight arm points from its shoulder, and how bent it is */
  l: V3;
  r: V3;
  lb: number;
  rb: number;
}
const PACE: BowlKey[] = [
  { t: -0.46, hips: [0.02, 1.0, -2.45], turn: [-0.3, 0.05, 0], chest: [-0.15, 0.05, 0], left: [0.1, 0.02, -2.55, 0, 0.9], right: [-0.12, 0.42, -2.1, -0.2, 0.3], l: [0.2, 0.25, 0.95], r: [-0.25, -0.35, 0.8], lb: 0.75, rb: 0.7 },
  { t: -0.32, hips: [0.02, 1.12, -1.75], turn: [-0.85, -0.02, 0], chest: [-0.3, -0.08, 0.05], left: [0.12, 0.45, -1.75, -0.3, 0.8], right: [-0.1, 0.24, -1.45, -1.1, 0.3], l: [0.15, 0.85, 0.5], r: [0.05, 0.2, 0.9], lb: 0.85, rb: 0.6 },
  { t: -0.2, hips: [0.02, 0.95, -1.18], turn: [-1.05, -0.05, 0], chest: [-0.35, -0.2, 0.1], left: [0.12, 0.5, -0.85, -0.2, -0.1], right: [-0.04, 0, -1.3, -1.25, 0], l: [0.05, 0.92, 0.38], r: [-0.25, -0.8, -0.2], lb: 0.97, rb: 0.9 },
  { t: -0.1, hips: [0.02, 0.91, -0.62], turn: [-0.75, 0.0, 0], chest: [-0.35, -0.12, 0.05], left: [0.06, 0.05, -0.06, 0, -0.3], right: [-0.05, 0, -1.28, -1.0, 0.55], l: [0.1, 0.3, 0.95], r: [-0.25, -0.35, -0.9], lb: 0.98, rb: 0.98 },
  { t: -0.045, hips: [0.01, 0.92, -0.38], turn: [-0.35, 0.12, 0], chest: [-0.1, 0.02, -0.05], left: [0.05, 0, 0, 0, 0], right: [-0.05, 0.06, -1.2, -0.7, 1.0], l: [0.3, -0.5, 0.7], r: [-0.3, 0.5, -0.8], lb: 0.85, rb: 1 },
  { t: 0, hips: [0.0, 0.93, -0.2], turn: [0.05, 0.2, 0], chest: [0.2, 0.18, -0.12], left: [0.05, 0, 0, 0, 0], right: [-0.05, 0.16, -1.0, -0.4, 1.1], l: [0.45, -0.75, -0.1], r: [-0.12, 0.98, 0.16], lb: 0.7, rb: 1 },
  { t: 0.07, hips: [0.0, 0.92, 0.08], turn: [0.35, 0.35, 0], chest: [0.4, 0.42, -0.1], left: [0.05, 0, 0, 0, 0.25], right: [-0.1, 0.3, -0.55, -0.1, 1.0], l: [0.4, -0.5, -0.75], r: [0.1, 0.1, 1], lb: 0.85, rb: 0.98 },
  { t: 0.17, hips: [0.02, 0.88, 0.5], turn: [0.45, 0.5, 0], chest: [0.45, 0.55, 0], left: [0.05, 0, 0.02, 0, 0.8], right: [-0.12, 0.28, 0.35, 0.1, 0.3], l: [0.35, 0.15, -0.95], r: [0.5, -0.75, 0.15], lb: 0.9, rb: 0.95 },
  { t: 0.31, hips: [0.05, 0.86, 1.05], turn: [0.25, 0.42, 0], chest: [0.3, 0.42, 0], left: [0.1, 0.3, 0.6, 0, 0.9], right: [-0.1, 0, 1.25, 0, 0], l: [0.4, -0.3, -0.6], r: [0.35, -0.75, -0.3], lb: 0.75, rb: 0.75 },
  { t: 0.5, hips: [0.06, 0.92, 1.75], turn: [0, 0.25, 0], chest: [0.05, 0.25, 0], left: [0.12, 0, 2.05, 0, 0], right: [-0.1, 0.22, 1.35, 0, 0.8], l: [0.25, -0.75, -0.3], r: [-0.25, -0.65, 0.45], lb: 0.7, rb: 0.65 },
  { t: 0.75, hips: [0.05, 0.93, 2.35], turn: [0, 0.12, 0], chest: [0, 0.15, 0], left: [0.13, 0, 2.3, 0, 0.1], right: [-0.12, 0, 2.6, 0, 0], l: [0.3, -0.9, 0.15], r: [-0.3, -0.9, 0.2], lb: 0.85, rb: 0.85 },
  { t: 1.2, hips: [0.02, 0.9, 2.5], turn: [0, 0.18, 0], chest: [0, 0.2, 0], left: [0.17, 0, 2.5, 0.15, 0], right: [-0.17, 0, 2.55, -0.15, 0], l: [0.25, -0.75, 0.6], r: [-0.25, -0.75, 0.6], lb: 0.75, rb: 0.75 },
];
const BKEYS = ['hips', 'turn', 'chest', 'left', 'right', 'l', 'r'] as const;
/** When the action takes over from the run. */
export const GATHER = -0.46;

export function bowlingAt(t: number, spin: boolean, look: Vector3, wrist: number): Pose {
  // A spinner's action is the same shape, slower and with a shorter jump.
  const s = spin ? t / 1.35 : t;
  let i = 0;
  while (i < PACE.length - 2 && s > PACE[i + 1].t) i++;
  const [a, b] = [PACE[i], PACE[i + 1]];
  const u = Math.max(0, Math.min(1, (s - a.t) / (b.t - a.t)));
  const e = i === 0 || i === PACE.length - 2 ? u : u;
  const [p, n] = [PACE[Math.max(0, i - 1)], PACE[Math.min(PACE.length - 1, i + 2)]];
  const mix = (f: (key: BowlKey) => number) => {
    const span = b.t - a.t;
    const m0 = i === 0 ? (f(b) - f(a)) : ((f(b) - f(p)) / (b.t - p.t)) * span;
    const m1 = n === b ? 0 : ((f(n) - f(a)) / (n.t - a.t)) * span;
    const [u2, u3] = [e * e, e * e * e];
    return (2 * u3 - 3 * u2 + 1) * f(a) + (u3 - 2 * u2 + e) * m0 + (3 * u2 - 2 * u3) * f(b) + (u3 - u2) * m1;
  };
  const g = Object.fromEntries(BKEYS.map((name) => [name, a[name].map((_, j) => mix((key) => key[name][j] as number))])) as Record<(typeof BKEYS)[number], number[]>;
  const arm = (d: number[], bend: number, left: boolean): Hand => ({
    at: new Vector3(d[0], d[1], d[2]).normalize().multiplyScalar(Math.min(0.998, bend)), arm: true,
    elbow: left ? new Vector3(0.6, -0.5, -0.5) : new Vector3(-0.6, -0.4, -0.6), along: null, palm: null, grip: left ? 0.35 : s < 0.01 ? 0.6 + wrist * 0 : 0.2,
  });
  const hop = spin ? 0.94 : 1;
  const foot = (f: number[]) => ({ at: new Vector3(f[0], Math.max(0, f[1]) * hop, f[2]), yaw: f[3], heel: f[4] });
  return {
    hips: new Vector3(g.hips[0], spin ? Math.min(0.95, g.hips[1]) : g.hips[1], g.hips[2]), turn: g.turn as [number, number, number], chest: g.chest as [number, number, number], look,
    feet: { L: foot(g.left), R: foot(g.right) },
    hands: { L: arm(g.l, mix((x) => x.lb), true), R: arm(g.r, mix((x) => x.rb), false) },
  };
}
