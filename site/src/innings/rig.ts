import { Quaternion, Vector3 } from 'three';
import type { Figure } from './figure.ts';
import type { Pack } from './pack.ts';

/**
 * Bodies are posed in their own upright space: x to their left, y up, z the way they face, metres
 * for a 1.8 m player. The spine is given as turns; hands and feet as places, and the limbs find their own way.
 */
export interface Pose {
  /** the middle of the hips, and how they are turned, leaned and tilted (yaw, forward, sideways) */
  hips: Vector3;
  turn: [number, number, number];
  /** the chest on top of the hips */
  chest: [number, number, number];
  /** where the face points, in the same space */
  look: Vector3;
  feet: { L: Foot; R: Foot };
  hands: { L: Hand; R: Hand };
}
export interface Foot { at: Vector3; yaw: number; /** heel up, radians */ heel: number }
export interface Hand {
  /** a place, or when `arm` is set the way a straight arm points from the shoulder */
  at: Vector3;
  arm?: boolean;
  /** which way the elbow points */
  elbow: Vector3;
  /** the way the fingers point and the palm faces; null follows the arm */
  along: Vector3 | null;
  palm: Vector3 | null;
  /** 0 open, 1 a fist round a handle */
  grip: number;
}

const UP = new Vector3(0, 1, 0);
const X = new Vector3(1, 0, 0);
const Z = new Vector3(0, 0, 1);
const euler = ([yaw, fwd, side]: readonly [number, number, number]) =>
  new Quaternion().setFromAxisAngle(UP, yaw).multiply(new Quaternion().setFromAxisAngle(X, fwd)).multiply(new Quaternion().setFromAxisAngle(Z, side));

/** The turn that carries one pair of directions onto another: the first exactly, the second as near as can be. */
export function carry(a: Vector3, b: Vector3, a2: Vector3, b2: Vector3): Quaternion {
  const first = new Quaternion().setFromUnitVectors(a, a2);
  const side = b.clone().applyQuaternion(first);
  const flat = (v: Vector3) => v.clone().addScaledVector(a2, -v.dot(a2)).normalize();
  const [p, q] = [flat(side), flat(b2)];
  const angle = Math.atan2(p.clone().cross(q).dot(a2), p.dot(q));
  return new Quaternion().setFromAxisAngle(a2, angle).multiply(first);
}

const FINGERS = ['1', '2', '3', '4'];

export class Rig {
  private f: Figure;
  /** world turns away from rest, and joint places, in the body's space */
  private q = new Map<string, Quaternion>();
  private p = new Map<string, Vector3>();
  private len: Record<string, number> = {};
  private kids = new Map<string, string[]>();

  constructor(f: Figure) {
    this.f = f;
    const d = (a: string, b: string) => f.rest[a].at.distanceTo(f.rest[b].at);
    for (const s of ['L', 'R']) {
      this.len[`${s}arm`] = d(`${s}_UpperArm`, `${s}_Forearm`);
      this.len[`${s}fore`] = d(`${s}_Forearm`, `${s}_Hand`);
      this.len[`${s}thigh`] = d(`${s}_Thigh`, `${s}_Calf`);
      this.len[`${s}calf`] = d(`${s}_Calf`, `${s}_Foot`);
    }
    for (const { name, parent } of f.order) if (parent) this.kids.set(parent, [...(this.kids.get(parent) ?? []), name]);
  }

  private off(name: string, from: string) {
    return this.f.rest[name].at.clone().sub(this.f.rest[from].at);
  }
  private set(name: string, q: Quaternion, at?: Vector3) {
    const parent = this.f.order.find((o) => o.name === name)!.parent;
    this.q.set(name, q);
    this.p.set(name, at ?? this.p.get(parent!)!.clone().add(this.off(name, parent!).applyQuaternion(this.q.get(parent!)!)));
  }
  at(name: string) {
    return this.p.get(name)!;
  }

  /** Bends a two-part limb to reach a place, the joint kept to one side. */
  private limb(upper: string, lower: string, end: string, to: Vector3, pole: Vector3, a: number, b: number, hinge: Vector3) {
    const from = this.p.get(upper)!;
    const line = to.clone().sub(from);
    const far = Math.min(line.length(), (a + b) * 0.998);
    line.normalize();
    const bend = Math.acos(Math.max(-1, Math.min(1, (a * a + far * far - b * b) / (2 * a * far))));
    const out = pole.clone().addScaledVector(line, -pole.dot(line)).normalize();
    const mid = from.clone().addScaledVector(line, Math.cos(bend) * a).addScaledVector(out, Math.sin(bend) * a);
    const tip = from.clone().addScaledVector(line, far);
    const axis = out.clone().cross(line).normalize();
    const u = mid.clone().sub(from).normalize();
    const l = tip.clone().sub(mid).normalize();
    this.set(upper, carry(this.off(lower, upper).normalize(), hinge, u, axis));
    this.set(lower, carry(this.off(end, lower).normalize(), hinge, l, axis), mid);
    return tip;
  }

  pose(p: Pose) {
    const { rest } = this.f;
    this.q.clear();
    this.p.clear();
    const hips = euler(p.turn);
    const root = rest.Root.at;
    this.set('Root', hips, p.hips.clone());
    this.set('Pelvis', hips, p.hips.clone().add(rest.Pelvis.at.clone().sub(root).applyQuaternion(hips)));
    const chest = hips.clone().multiply(euler(p.chest));
    const names = ['Spine', 'Spine1', 'Spine2'];
    names.forEach((n, i) => this.set(n, hips.clone().slerp(chest, (i + 1) / 3)));
    // The neck shares the turn between the chest and where the eyes are.
    const eye = p.look.clone().sub(this.p.get('Spine2')!.clone().add(new Vector3(0, 0.36, 0))).normalize();
    const face = carry(Z, UP, eye, UP);
    this.set('Neck', chest.clone().slerp(face, 0.4));
    this.set('Head', chest.clone().slerp(face, 0.92));

    for (const s of ['L', 'R'] as const) {
      const m = s === 'L' ? 1 : -1;
      const hand = p.hands[s];
      const clav = `${s}_Clavicle`;
      const collar = this.p.get('Neck')!.clone().add(this.off(clav, 'Neck').applyQuaternion(chest));
      const flat = this.off(`${s}_UpperArm`, clav);
      // Shoulders follow a hand that reaches up, forward or across.
      const socket = collar.clone().add(flat.clone().applyQuaternion(chest));
      const long = this.len[`${s}arm`] + this.len[`${s}fore`];
      const reach = hand.arm ? hand.at.clone().multiplyScalar(long) : hand.at.clone().sub(socket);
      const rise = Math.max(0, Math.min(1, reach.y / 0.5)) * 0.5;
      const local = reach.clone().applyQuaternion(chest.clone().invert());
      const fwd = Math.max(-0.35, Math.min(0.5, local.z * 0.75)) + Math.max(0, -local.x * m) * 0.5;
      const lift = new Quaternion().setFromAxisAngle(Z, m * rise).premultiply(new Quaternion().setFromAxisAngle(UP, -m * Math.min(0.65, fwd)));
      this.set(clav, chest.clone().multiply(lift), collar);
      this.set(`${s}_UpperArm`, chest);
      const hinge = new Vector3(-1, 0, 0);
      const tip = this.limb(`${s}_UpperArm`, `${s}_Forearm`, `${s}_Hand`, hand.arm ? hand.at.clone().multiplyScalar(long).add(this.p.get(`${s}_UpperArm`)!) : hand.at, hand.elbow, this.len[`${s}arm`], this.len[`${s}fore`], hinge);
      const own = this.off(`${s}_Finger2`, `${s}_Hand`).normalize();
      const arm = this.q.get(`${s}_Forearm`)!;
      // At rest the palms face in and down.
      const inward = new Vector3(-m * 0.72, -0.62, 0).normalize();
      const q = hand.along && hand.palm ? carry(own, inward, hand.along.clone().normalize(), hand.palm.clone().normalize()) : arm.clone();
      this.set(`${s}_Hand`, q, tip);
      const across = own.clone().cross(inward).normalize();
      for (const n of FINGERS) {
        const curl = (k: number) => q.clone().multiply(new Quaternion().setFromAxisAngle(across, k * hand.grip + 0.12));
        this.set(`${s}_Finger${n}`, curl(1.15));
        this.set(`${s}_Finger${n}1`, curl(2.35));
        this.set(`${s}_Finger${n}2`, curl(3.1));
      }
      const thumb = (k: number) => q.clone().multiply(new Quaternion().setFromAxisAngle(own, -m * k * hand.grip * 0.9)).multiply(new Quaternion().setFromAxisAngle(across, k * hand.grip * 0.7));
      this.set(`${s}_Finger0`, thumb(0.5));
      this.set(`${s}_Finger01`, thumb(0.9));
      this.set(`${s}_Finger02`, thumb(1.2));

      const foot = p.feet[s];
      const turn = new Quaternion().setFromAxisAngle(UP, foot.yaw).multiply(new Quaternion().setFromAxisAngle(X, foot.heel));
      // Lifting the heel turns the foot about its toes.
      const toe = this.off(`${s}_Toe0`, `${s}_Foot`);
      const ankle = foot.at.clone().add(new Vector3(0, rest[`${s}_Foot`].at.y, 0));
      const level = new Quaternion().setFromAxisAngle(UP, foot.yaw);
      ankle.add(toe.clone().applyQuaternion(level)).sub(toe.clone().applyQuaternion(turn));
      this.set(`${s}_Thigh`, hips, this.p.get('Spine')!.clone().add(this.off(`${s}_Thigh`, 'Spine').applyQuaternion(hips)));
      const knee = new Vector3(Math.sin(foot.yaw), 0.05, Math.cos(foot.yaw)).addScaledVector(Z.clone().applyQuaternion(hips), 0.45);
      const end = this.limb(`${s}_Thigh`, `${s}_Calf`, `${s}_Foot`, ankle, knee, this.len[`${s}thigh`], this.len[`${s}calf`], new Vector3(1, 0, 0));
      this.set(`${s}_Foot`, turn, end);
      this.set(`${s}_Toe0`, foot.heel > 0 ? level : turn);
    }
    this.write();
  }

  /** Plays a captured motion. `phase` runs 0 to 1 round the clip. */
  clip(pack: Pack, phase: number, turn = 0, lift = 0) {
    const { frames, scale } = pack.header as { frames: number; scale: number };
    const quats = pack.array('quats');
    const height = pack.array('lift');
    const { order, rest } = this.f;
    const f = (((phase % 1) + 1) % 1) * frames;
    const [i, j] = [Math.floor(f) % frames, (Math.floor(f) + 1) % frames];
    const k = f - Math.floor(f);
    const yaw = new Quaternion().setFromAxisAngle(UP, turn);
    this.q.clear();
    this.p.clear();
    const n = order.length;
    const read = (frame: number, b: number) => new Quaternion().fromArray(quats as unknown as number[], (frame * n + b) * 4).normalize();
    order.forEach(({ name, parent }, b) => {
      const a = read(i, b);
      const c = read(j, b);
      if (a.dot(c) < 0) c.set(-c.x, -c.y, -c.z, -c.w);
      const world = yaw.clone().multiply(a.slerp(c, k));
      const q = world.multiply(rest[name].q.clone().invert());
      if (!parent) this.set(name, q, new Vector3(0, (height[i * 3 + 1] * (1 - k) + height[j * 3 + 1] * k) * scale + lift, 0));
      else this.set(name, q);
    });
    this.write();
  }

  /** What is on show now, to blend from. */
  snapshot() {
    return { q: new Map([...this.q].map(([k, v]) => [k, v.clone()])), root: this.p.get('Root')!.clone() };
  }
  /** Eases from an earlier pose into the current one: 0 is all the old. */
  blend(old: ReturnType<Rig['snapshot']>, k: number) {
    if (k >= 1 || !old.q.size) return;
    const now = this.snapshot();
    const root = old.root.clone().lerp(now.root, k);
    this.p.clear();
    for (const { name, parent } of this.f.order) this.set(name, old.q.get(name)!.clone().slerp(now.q.get(name)!, k), parent ? undefined : root);
    this.write();
  }

  private write() {
    const { bones, rest, order } = this.f;
    const world = new Map<string, Quaternion>();
    for (const { name, parent } of order) {
      const q = this.q.get(name)!.clone().multiply(rest[name].q);
      world.set(name, q);
      const b = bones[name];
      if (!parent) {
        b.quaternion.copy(q);
        b.position.copy(this.p.get(name)!);
      } else {
        const inv = world.get(parent)!.clone().invert();
        b.quaternion.copy(inv).multiply(q);
        b.position.copy(this.p.get(name)!).sub(this.p.get(parent)!).applyQuaternion(inv);
      }
    }
  }
}
