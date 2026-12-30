import { Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import type { Body } from './athlete.ts';
import { GRIP_TO_HEAD, READY, pose, type Kind, type Pose, type V3 } from './strokes.ts';

const Y = new Vector3(0, 1, 0);
const X = new Vector3(1, 0, 0);
const Z = new Vector3(0, 0, 1);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** The turn that takes one pair of directions to another: the first exactly, the second as near as it can. */
function aim(a: Vector3, b: Vector3, a2: Vector3, b2: Vector3): Quaternion {
  const basis = (u: Vector3, v: Vector3) => {
    const x = u.clone().normalize();
    const z = x.clone().cross(v).normalize();
    return new Matrix4().makeBasis(x, z.clone().cross(x), z);
  };
  const to = basis(a2, b2);
  const from = basis(a, b).transpose();
  return new Quaternion().setFromRotationMatrix(to.multiply(from));
}

export interface Stroke {
  kind: Kind;
  /** seconds from contact, negative before */
  t: number;
  /** where the ball is met, in the world */
  ball: Vector3 | null;
  /** the swing is under way, not just being prepared */
  live: boolean;
}
export interface Input {
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** the way the player faces across the net, as a turn about up: 0 looks down +z */
  yaw: number;
  stroke: Stroke | null;
  look: Vector3;
  /** bounce on the toes as the other player hits */
  split: number;
  /** how high that bounce goes, in metres */
  leap?: number;
}

interface Foot {
  at: Vector3;
  from: Vector3;
  yaw: number;
  lifted: boolean;
}

/** Moves one body: running feet that stay planted, a turning trunk, and arms that take the racket to the ball. */
export class Rig {
  private body: Body;
  private racket: Object3D;
  private left: boolean;
  /** -1 mirrors everything for a left-hander */
  private m: 1 | -1;
  private feet: Record<'L' | 'R', Foot>;
  private phase = 0;
  private now: Pose | null = null;
  private turn = 0;
  private lean = new Vector3();
  private world = new Map<string, Quaternion>();
  private place = new Map<string, Vector3>();
  private headAt = new Quaternion();
  private started = false;
  /** the middle of the strings, for checking contact */
  strings = new Vector3();

  constructor(body: Body, racket: Object3D, left: boolean) {
    this.body = body;
    this.racket = racket;
    this.left = left;
    this.m = left ? -1 : 1;
    const foot = (): Foot => ({ at: new Vector3(), from: new Vector3(), yaw: 0, lifted: false });
    this.feet = { L: foot(), R: foot() };
  }

  update(dt: number, i: Input) {
    const { rest } = this.body;
    const speed = Math.hypot(i.vx, i.vz);
    const s = i.stroke;

    // ---- which way the hips and shoulders face ----
    const running = clamp((speed - 1.6) / 2.6, 0, 1) * (s && s.t > -0.3 ? clamp(-s.t / 0.3 - 0.1, 0, 1) * 0.7 : 1);
    const heading = Math.atan2(i.vx, i.vz);
    let off = Math.atan2(Math.sin(heading - i.yaw), Math.cos(heading - i.yaw));
    // Backing up is done facing the net.
    if (Math.abs(off) > 2) off = Math.sign(off) * (Math.PI - Math.abs(off)) * -0.4;
    this.turn += (clamp(off, -1.25, 1.25) * running - this.turn) * ease(9, dt);

    // ---- the stroke ----
    const base = i.yaw;
    // r is the hitting side; the body looks down +z, so its right is -x.
    const toWorld = (p: V3, yaw = base) => {
      const r = -p[0] * this.m;
      return new Vector3(i.x + r * Math.cos(yaw) + p[1] * Math.sin(yaw), p[2], i.z - r * Math.sin(yaw) + p[1] * Math.cos(yaw));
    };
    const toBody = (w: Vector3): V3 => {
      const dx = w.x - i.x;
      const dz = w.z - i.z;
      const r = dx * Math.cos(base) - dz * Math.sin(base);
      return [-r * this.m, dx * Math.sin(base) + dz * Math.cos(base), w.y];
    };
    let want: Pose;
    if (s) want = pose(s.kind, s.t, s.ball && toBody(s.ball));
    else want = { hand: [...READY.hand], dir: [...READY.dir], chest: 0, hips: 0, lean: READY.lean, crouch: READY.crouch, off: { on: 1, place: [-0.1, 0.4, 1.1], hold: 'throat' } };
    if (!s && speed > 2.2) {
      // pump the arms a little on the run
      const k = Math.sin(this.phase * Math.PI * 2) * clamp((speed - 2.2) / 3, 0, 1);
      want.hand = [want.hand[0] + 0.1, want.hand[1] - 0.12 + k * 0.1, want.hand[2] + 0.06];
      want.off = { on: 0, place: [-0.24, 0.2 - k * 0.24, 1.12 - k * 0.05], hold: 'throat' };
      want.crouch = 0.07;
      want.lean = 0.22;
    }
    // Ease between poses, but once the swing is on its way follow it exactly.
    const tight = s?.live ? clamp(1 - (Math.abs(s.t) - 0.02) / 0.16, 0, 1) : 0;
    const k = Math.max(tight, ease(s?.live ? 30 : 13, dt));
    if (!this.now) this.now = want;
    else {
      const n = this.now;
      const mix = (a: number, b: number) => a + (b - a) * k;
      for (const j of [0, 1, 2] as const) {
        n.hand[j] = mix(n.hand[j], want.hand[j]);
        n.dir[j] = mix(n.dir[j], want.dir[j]);
        n.off.place[j] = mix(n.off.place[j], want.off.place[j]);
      }
      n.chest = mix(n.chest, want.chest);
      n.hips = mix(n.hips, want.hips);
      n.lean = mix(n.lean, want.lean);
      n.crouch = mix(n.crouch, want.crouch);
      n.off.on = mix(n.off.on, want.off.on);
      n.off.hold = want.off.hold;
    }
    const p = this.now;

    // ---- trunk ----
    // Turning to the hitting side is a turn towards -x for a right-hander.
    const hipYaw = base + this.turn - p.hips * this.m;
    const chestYaw = base + this.turn * 0.55 - p.chest * this.m;
    this.lean.lerp(new Vector3(i.vx, 0, i.vz).multiplyScalar(0.028), ease(7, dt));
    const tilt = (yaw: number, pitch: number, share: number) => {
      const q = new Quaternion().setFromAxisAngle(Y, yaw);
      const ahead = new Vector3(Math.sin(base), 0, Math.cos(base)).multiplyScalar(pitch).addScaledVector(this.lean, share);
      const a = ahead.length();
      return a < 1e-5 ? q : new Quaternion().setFromAxisAngle(new Vector3(ahead.z, 0, -ahead.x).normalize(), a).multiply(q);
    };
    const H = tilt(hipYaw, p.lean * 0.35, 0.6);
    const C = tilt(chestYaw, p.lean, 1);
    const S = H.clone().slerp(C, 0.5);
    const cycle = this.phase * Math.PI * 2;
    const bob = clamp(speed / 5, 0, 1) * 0.035 * Math.cos(cycle * 2);
    const hop = i.split > 0 ? Math.sin(i.split * Math.PI) * (i.leap ?? 0.07) : 0;
    const hipAt = new Vector3(i.x, rest.hips.y - 0.03 - p.crouch + bob + hop, i.z);
    // Sit back a little as the chest comes forward, and drop the weight behind the ball.
    hipAt.x -= Math.sin(base) * p.lean * 0.12;
    hipAt.z -= Math.cos(base) * p.lean * 0.12;
    this.world.clear();
    this.place.clear();
    const set = (name: string, q: Quaternion, at?: Vector3) => {
      this.world.set(name, q);
      if (at) this.place.set(name, at);
    };
    const follow = (child: string, parent: string) =>
      rest[child].clone().sub(rest[parent]).applyQuaternion(this.world.get(parent)!).add(this.place.get(parent)!);
    set('hips', H, hipAt);
    set('spine', S, follow('spine', 'hips'));
    set('chest', C, follow('chest', 'spine'));

    // ---- head: watch the ball ----
    const neck = follow('neck', 'chest');
    const gaze = i.look.clone().sub(neck).setY(i.look.y - neck.y - 0.12);
    const yaw = Math.atan2(gaze.x, gaze.z);
    const rel = clamp(Math.atan2(Math.sin(yaw - chestYaw), Math.cos(yaw - chestYaw)), -1.35, 1.35);
    const pitch = clamp(-Math.atan2(gaze.y, Math.hypot(gaze.x, gaze.z)), -0.75, 0.5);
    const wantHead = new Quaternion().setFromAxisAngle(Y, chestYaw + rel).multiply(new Quaternion().setFromAxisAngle(X, pitch));
    if (this.started) this.headAt.slerp(wantHead, ease(16, dt));
    else this.headAt.copy(wantHead);
    set('neck', C.clone().slerp(this.headAt, 0.45), neck);
    set('head', this.headAt.clone(), follow('head', 'neck'));

    // ---- feet ----
    this.walk(dt, i, speed, base + this.turn * 0.9 - p.hips * this.m * 0.7, hop);
    for (const side of ['L', 'R'] as const) this.leg(side, hipYaw);

    // ---- racket and arms ----
    const main = this.left ? 'L' : 'R';
    const other = this.left ? 'R' : 'L';
    const dir = this.vec(p.dir, base).normalize();
    const grip = toWorld(p.hand);
    const palm = s && (s.kind[0] === 'b') ? -1 : 1;
    const face = s ? clamp(1 - Math.abs(s.t) / 0.2, 0, 1) : 0;
    this.arm(main, grip, dir, new Vector3(Math.sin(base), 0, Math.cos(base)).multiplyScalar(palm), face, chestYaw, !!s && s.kind === 'overhead');
    // The racket goes in the hand that actually got there.
    const hand = this.world.get(`hand${main}`)!;
    const held = this.holdPoint(main).applyQuaternion(hand).add(this.place.get(`hand${main}`)!);
    this.racket.position.copy(held);
    const along = this.handleAxis(main).applyQuaternion(hand);
    const flat = this.palmAxis(main).applyQuaternion(hand);
    this.racket.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(along.clone().cross(flat).normalize(), along, flat));
    this.strings.copy(held).addScaledVector(along, GRIP_TO_HEAD);

    const second = held.clone().addScaledVector(along, p.off.hold === 'handle' ? 0.095 : 0.2);
    const rest2 = toWorld(p.off.place);
    const spot = rest2.lerp(second, p.off.on);
    this.arm(other, spot, along.clone().lerp(this.vec([-0.2, 0.75, 0.6], chestYaw).normalize(), 1 - p.off.on).normalize(), flat.clone().multiplyScalar(-1), 0, chestYaw, false);
    this.apply();
    this.started = true;
  }

  private vec(p: V3 | [number, number, number], yaw: number): Vector3 {
    const r = -p[0] * this.m;
    return new Vector3(r * Math.cos(yaw) + p[1] * Math.sin(yaw), p[2], -r * Math.sin(yaw) + p[1] * Math.cos(yaw));
  }

  // The hand at rest: the way it points, across it, and out of the palm.
  private ahead(s: string) {
    return this.body.rest[`hand${s}`].clone().sub(this.body.rest[`twist${s}`]).normalize();
  }
  private palmAxis(s: string) {
    // Arms rest hanging out to the sides with palms facing down and in.
    const a = this.ahead(s);
    const inward = new Vector3(s === 'R' ? 1 : -1, -0.75, 0.1);
    return inward.addScaledVector(a, -inward.dot(a)).normalize();
  }
  private handleAxis(s: string) {
    const a = this.ahead(s);
    // from the little finger to the first, tipped towards the fingertips
    const thumbward = a.clone().cross(this.palmAxis(s)).normalize();
    if (thumbward.z < 0) thumbward.negate();
    return thumbward.multiplyScalar(0.86).addScaledVector(a, 0.5).normalize();
  }
  private holdPoint(s: string) {
    return this.ahead(s).multiplyScalar(0.082).addScaledVector(this.palmAxis(s), 0.03);
  }

  private arm(s: 'L' | 'R', grip: Vector3, dir: Vector3, normal: Vector3, face: number, chestYaw: number, high: boolean) {
    const { rest } = this.body;
    const chest = this.world.get('chest')!;
    const out = s === 'R' ? -1 : 1;
    const side = new Vector3(out * Math.cos(chestYaw), 0, -out * Math.sin(chestYaw));
    const fwd = new Vector3(Math.sin(chestYaw), 0, Math.cos(chestYaw));
    const clavAt = rest[`clavicle${s}`].clone().sub(rest.chest).applyQuaternion(chest).add(this.place.get('chest')!);
    // The shoulder blade follows a reaching arm.
    const clavRest = rest[`arm${s}`].clone().sub(rest[`clavicle${s}`]).normalize().applyQuaternion(chest);
    const reach = grip.clone().sub(clavAt).normalize();
    const clavTo = clavRest.clone().lerp(reach, clamp(0.16 + reach.y * 0.32, 0.08, 0.42)).normalize();
    const clav = new Quaternion().setFromUnitVectors(clavRest, clavTo).multiply(chest);
    this.world.set(`clavicle${s}`, clav);
    this.place.set(`clavicle${s}`, clavAt);
    const shoulder = rest[`arm${s}`].clone().sub(rest[`clavicle${s}`]).applyQuaternion(clav).add(clavAt);

    const h0 = this.handleAxis(s);
    const n0 = this.palmAxis(s);
    const a0 = this.ahead(s);
    const p0 = a0.clone().addScaledVector(h0, -a0.dot(h0)).normalize();
    const hold = this.holdPoint(s);
    const elbowOut = side.clone().multiplyScalar(high ? 0.8 : 0.55).addScaledVector(fwd, high ? 0.1 : -0.35).addScaledVector(Y, high ? 0.15 : -0.75);

    // Twice round settles the wrist: the hand's roll depends on the forearm, and the forearm on the hand.
    let q = new Quaternion();
    let wrist = grip.clone();
    let elbow = shoulder.clone();
    let foreDir = grip.clone().sub(shoulder).normalize();
    for (let n = 0; n < 3; n++) {
      const natural = foreDir.clone().addScaledVector(dir, -foreDir.dot(dir));
      const flat = normal.clone().addScaledVector(dir, -normal.dot(dir));
      // the ahead direction that would show this palm normal
      const shown = aim(h0, n0, dir, flat.lengthSq() > 1e-6 ? flat : Y);
      const forced = p0.clone().applyQuaternion(shown);
      const w = Math.max(face, clamp((0.25 - natural.length()) * 4, 0, 1));
      const p = natural.normalize().multiplyScalar(1 - w).addScaledVector(forced, w);
      q = aim(h0, p0, dir, p.lengthSq() > 1e-6 ? p : forced);
      wrist = grip.clone().sub(hold.clone().applyQuaternion(q));
      [elbow, wrist] = this.bend(shoulder, wrist, rest[`arm${s}`].distanceTo(rest[`fore${s}`]), rest[`fore${s}`].distanceTo(rest[`hand${s}`]), elbowOut);
      foreDir = wrist.clone().sub(elbow).normalize();
    }
    const upDir = elbow.clone().sub(shoulder).normalize();
    const upRest = rest[`fore${s}`].clone().sub(rest[`arm${s}`]).normalize();
    const foreRest = rest[`hand${s}`].clone().sub(rest[`fore${s}`]).normalize();
    const hinge = upDir.clone().cross(foreDir);
    const hingeRest = upRest.clone().cross(Z).normalize();
    if (hinge.lengthSq() < 1e-5) hinge.copy(hingeRest).applyQuaternion(clav);
    hinge.normalize();
    const upQ = aim(upRest, hingeRest, upDir, hinge);
    const foreQ = aim(foreRest, hingeRest, foreDir, hinge);
    // Share the hand's roll with the lower forearm, as two bones turning round each other do.
    const local = foreQ.clone().invert().multiply(q);
    const d = foreRest.x * local.x + foreRest.y * local.y + foreRest.z * local.z;
    let roll = 2 * Math.atan2(d, local.w);
    if (roll > Math.PI) roll -= 2 * Math.PI;
    if (roll < -Math.PI) roll += 2 * Math.PI;
    const twist = foreQ.clone().multiply(new Quaternion().setFromAxisAngle(foreRest, roll * 0.55));
    const put = (b: string, r: Quaternion, at: Vector3) => {
      this.world.set(b, r);
      this.place.set(b, at);
    };
    put(`arm${s}`, upQ, shoulder);
    put(`fore${s}`, foreQ, elbow);
    put(`twist${s}`, twist, elbow.clone().addScaledVector(foreDir, rest[`fore${s}`].distanceTo(rest[`twist${s}`])));
    put(`hand${s}`, q, wrist);
  }

  /** Two bones reaching for a point: where the middle joint goes, and how far they got. */
  private bend(a: Vector3, to: Vector3, l1: number, l2: number, pole: Vector3): [Vector3, Vector3] {
    const d = to.clone().sub(a);
    const len = clamp(d.length(), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.995);
    d.normalize();
    const cos = clamp((l1 * l1 + len * len - l2 * l2) / (2 * l1 * len), -1, 1);
    const across = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    const mid = a.clone().addScaledVector(d, l1 * cos).addScaledVector(across, l1 * Math.sqrt(1 - cos * cos));
    return [mid, a.clone().addScaledVector(d, len)];
  }

  /** Each foot stays where it lands until its turn to step. */
  private walk(dt: number, i: Input, speed: number, yaw: number, hop: number) {
    const side = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const wide = 0.2 - clamp(speed - 2.5, 0, 2.5) * 0.04;
    const spot = (s: 'L' | 'R') => new Vector3(i.x, 0, i.z).addScaledVector(side, s === 'L' ? wide : -wide);
    if (!this.started) {
      for (const s of ['L', 'R'] as const) {
        this.feet[s].at.copy(spot(s));
        this.feet[s].yaw = yaw;
      }
    }
    const astray = Math.max(...(['L', 'R'] as const).map((s) => this.feet[s].at.clone().setY(0).distanceTo(spot(s))));
    const moving = speed > 0.25 || astray > 0.16;
    const rate = moving ? clamp(1.35 + speed * 0.17, 1.35, 2.35) : 0;
    const before = this.phase;
    this.phase = (this.phase + rate * dt) % 1;
    const v = new Vector3(i.vx, 0, i.vz);
    for (const s of ['L', 'R'] as const) {
      const foot = this.feet[s];
      const u = (this.phase + (s === 'L' ? 0 : 0.5)) % 1;
      const was = (before + (s === 'L' ? 0 : 0.5)) % 1;
      const SWING = 0.5 + clamp(speed - 3, 0, 3) * 0.03;
      if (!rate) {
        foot.at.y += (0 - foot.at.y) * ease(20, dt);
        foot.lifted = false;
        continue;
      }
      if (u < SWING) {
        if (!foot.lifted || u < was) {
          foot.from.copy(foot.at).setY(0);
          foot.lifted = true;
        }
        const k = u / SWING;
        const e = k * k * (3 - 2 * k);
        // land ahead of where the body will be, so it passes over the foot
        const ahead = ((1 - k) * SWING + (1 - SWING) * 0.5) / rate;
        const to = spot(s).addScaledVector(v, ahead);
        foot.at.lerpVectors(foot.from, to, e);
        foot.at.y = Math.sin(k * Math.PI) * clamp(0.05 + speed * 0.035, 0.05, 0.24);
        foot.yaw += Math.atan2(Math.sin(yaw - foot.yaw), Math.cos(yaw - foot.yaw)) * ease(14, dt);
      } else {
        foot.lifted = false;
        foot.at.y = 0;
      }
    }
    if (hop) for (const s of ['L', 'R'] as const) this.feet[s].at.y = Math.max(this.feet[s].at.y, hop);
  }

  private leg(s: 'L' | 'R', hipYaw: number) {
    const { rest } = this.body;
    const foot = this.feet[s];
    const hips = this.world.get('hips')!;
    const thigh = rest[`thigh${s}`].clone().sub(rest.hips).applyQuaternion(hips).add(this.place.get('hips')!);
    const point = new Vector3(Math.sin(foot.yaw), 0, Math.cos(foot.yaw));
    const l1 = rest[`thigh${s}`].distanceTo(rest[`shin${s}`]);
    const l2 = rest[`shin${s}`].distanceTo(rest[`foot${s}`]);
    const base = foot.at.clone();
    const ankle = base.clone().setY(base.y + rest[`foot${s}`].y);
    // Rise onto the toes when the hip has gone too far for a flat foot.
    const far = ankle.distanceTo(thigh) - (l1 + l2) * 0.985;
    const back = clamp(ankle.clone().sub(thigh).dot(point) * -1.1, -0.2, 0.9);
    const heel = clamp(Math.max(foot.at.y > 0.01 ? back * 1.2 + 0.15 : back * 0.8 - 0.12, far * 5), foot.at.y > 0.01 ? -0.25 : 0, 1.05);
    const ball = rest[`toe${s}`].z - rest[`foot${s}`].z;
    ankle.y += Math.sin(Math.max(0, heel)) * ball;
    ankle.addScaledVector(point, (1 - Math.cos(heel)) * ball);
    const pole = point.clone().multiplyScalar(0.8).add(new Vector3(Math.sin(hipYaw), 0, Math.cos(hipYaw)).multiplyScalar(0.5));
    const [knee, end] = this.bend(thigh, ankle, l1, l2, pole);
    const upDir = knee.clone().sub(thigh).normalize();
    const lowDir = end.clone().sub(knee).normalize();
    const back0 = new Vector3(0, 0, -1);
    const hinge = upDir.clone().cross(lowDir);
    const upRest = rest[`shin${s}`].clone().sub(rest[`thigh${s}`]).normalize();
    const lowRest = rest[`foot${s}`].clone().sub(rest[`shin${s}`]).normalize();
    const hingeRest = upRest.clone().cross(back0).normalize();
    if (hinge.lengthSq() < 1e-4) hinge.copy(upDir).cross(pole.clone().negate());
    hinge.normalize();
    const put = (b: string, r: Quaternion, at: Vector3) => {
      this.world.set(b, r);
      this.place.set(b, at);
    };
    put(`thigh${s}`, aim(upRest, hingeRest, upDir, hinge), thigh);
    put(`shin${s}`, aim(lowRest, hingeRest, lowDir, hinge), knee);
    // Feet rest turned out a touch already.
    const flat = new Quaternion().setFromAxisAngle(Y, foot.yaw);
    const q = flat.clone().multiply(new Quaternion().setFromAxisAngle(X, heel));
    put(`foot${s}`, q, end);
    put(`toe${s}`, heel > 0 && foot.at.y < 0.02 ? flat.clone().multiply(new Quaternion().setFromAxisAngle(X, heel * 0.25)) : q, rest[`toe${s}`].clone().sub(rest[`foot${s}`]).applyQuaternion(q).add(end));
  }

  /** World turns and places into each bone's own frame. */
  private apply() {
    const { bones, order } = this.body;
    for (const { name, parent } of order) {
      const q = this.world.get(name)!;
      const at = this.place.get(name)!;
      if (!parent) {
        bones[name].quaternion.copy(q);
        bones[name].position.copy(at);
        continue;
      }
      const inv = this.world.get(parent)!.clone().invert();
      bones[name].quaternion.copy(inv).multiply(q);
      bones[name].position.copy(at).sub(this.place.get(parent)!).applyQuaternion(inv);
    }
  }
}
