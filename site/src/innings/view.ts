import {
  ACESFilmicToneMapping, AdditiveBlending, ConeGeometry, DoubleSide, Mesh, MeshBasicMaterial, PCFShadowMap, PerspectiveCamera, Quaternion, RingGeometry, Scene, SphereGeometry, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { HZ, PITCH, type PitchName, type V } from '../../../shared/innings/flight.ts';
import type { Side } from '../../../shared/innings/batting.ts';
import type { Fielder } from '../../../shared/innings/field.ts';
import type { Result } from '../../../shared/innings/nets.ts';
import type { Delivery } from '../../../shared/innings/bowling.ts';
import { makeFigure, type Figure } from './figure.ts';
import type { Play } from '../../../shared/innings/field.ts';
import { THROW, wander, type Chance, type Shy } from '../../../shared/innings/catching.ts';
import { RUN, type FaceId, type Kit } from './people.ts';
import { tintBall, makeBall, makeBat, makeWicket, wearCap, wearGloves, wearHelmet, wearPads } from './gear.ts';
import { buildGround, type Sky } from './ground.ts';
import { batAt, batting, bowlingAt, GATHER, leave, lifted, stance, type BatKey } from './moves.ts';
import { loadPack, type Pack } from './pack.ts';
import { Rig, type Pose } from './rig.ts';

/** From the game's x, y, z to the scene's. */
const place = (p: V, to = new Vector3()) => to.set(p.x, p.z, -p.y);
const BASE = { x: -0.36, y: 1.12 };

export interface Look {
  batter: { face: FaceId; kit: Kit; cap: string };
  partner?: { face: FaceId; kit: Kit; side: Side };
  bowler: { face: FaceId; kit: Kit; arm?: 1 | -1 };
  /** the rest of the fielding side */
  faces?: FaceId[];
  side: Side; spin: boolean; pitch: PitchName; sky?: Sky;
  ball?: 'red' | 'white' | 'pink';
}
export interface Moment {
  phase: 'wait' | 'run' | 'flight' | 'done';
  /** seconds from the ball being let go; negative in the run-up */
  t: number;
  delivery: Delivery | null;
  /** once the bat has been swung, or the ball has gone by */
  result: Result | null;
  /** when the swing began, seconds from release; null for a leave */
  swung: number | null;
  /** the ring's closing: 1 wide open to 0 closed, null for none */
  ring: number | null;
  /** show where it will pitch */
  mark: boolean;
  dt: number;
  /** whose eyes: behind the batter unless said */
  from?: 'bowler';
  /** where a bowler is aiming, on the pitch */
  aim?: { x: number; y: number } | null;
  /** the two batters running: how many done, and how far through the next */
  running?: { runs: number; k: number } | null;
  /** a catch in your hands; `t` is seconds since it was hit */
  grab?: { c: Chance; hands: { u: number; z: number }; t: number; how: 'held' | 'dropped' | 'missed' | null; who?: string } | null;
  /** a throw at the stumps: when it was let go, and where it was aimed */
  shy?: { s: Shy; mark: { u: number; z: number }; t: number; thrown: number | null; hit: boolean } | null;
}
/** Step, from the bat, at which the fielder lets the throw go. */
const thrownAt = (p: Play) => p.back - (Math.hypot(p.at.x, p.at.y - (p.end ? PITCH : 0)) / 27) * HZ;
const FUMBLE = 0.8 * HZ;
const CLOSE = new Set(['Keeper', 'Slip', 'Second slip', 'Third slip', 'Gully', 'Leg slip', 'Short leg', 'Silly point']);
interface Man { figure: Figure; rig: Rig; name: string; home: Fielder; x: number; z: number; yaw: number; phase: number; settled: boolean }

export class View {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(46, 1, 0.25, 900);
  private ground;
  private ball = makeBall();
  private near = makeWicket();
  private far = makeWicket();
  private bat = makeBat();
  private bat2 = makeBat();
  private partner!: { figure: Figure; rig: Rig };
  private halo: Mesh<RingGeometry, MeshBasicMaterial>;
  private halo2: Mesh<RingGeometry, MeshBasicMaterial>;
  private stand: 'near' | 'far' = 'near';
  private batter!: { figure: Figure; rig: Rig };
  private bowler!: { figure: Figure; rig: Rig };
  private men: Man[] = [];
  private run!: Pack;
  private jog!: Pack;
  private marker: Mesh<RingGeometry, MeshBasicMaterial>;
  private ring: Mesh<RingGeometry, MeshBasicMaterial>;
  private trail: Mesh<SphereGeometry, MeshBasicMaterial>[] = [];
  private look!: Look;
  private keys: BatKey[] | null = null;
  private keysFor: Result | null | 'leave' = null;
  private from = new Vector3(0.5, 2.75, 8.2);
  private to = new Vector3(0, 0.95, -12);
  private broken = -1;
  private joy = 0;
  private slow = 0;
  /** This phone couldn't keep up last time, so it starts light. */
  private light = (() => { try { return localStorage.getItem('innings.light') === '1'; } catch { return false; } })();
  private ratio = this.light ? 1 : Math.min(devicePixelRatio, 2);
  ready = false;
  canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new WebGLRenderer({ canvas, antialias: !this.light, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.shadowMap.enabled = !this.light;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.ground = buildGround(this.scene, true);
    this.far.group.position.z = -PITCH;
    this.scene.add(this.near.group, this.far.group, this.ball);
    const flat = (color: string, inner: number, outer: number) => {
      const m = new Mesh(new RingGeometry(inner, outer, 48), new MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, side: DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 }));
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      m.renderOrder = 3;
      this.scene.add(m);
      return m;
    };
    this.marker = flat('#ffe14d', 0.08, 0.13);
    this.ring = flat('#ffffff', 0.93, 1);
    this.halo = flat('#ffe14d', 0.84, 1);
    this.halo2 = flat('#ffffff', 0.94, 1);
    for (const h of [this.halo, this.halo2]) h.material.depthTest = false;
    for (let i = 0; i < 26; i++) {
      const s = new Mesh(new SphereGeometry(0.034 * (1 - i / 30), 8, 6), new MeshBasicMaterial({ color: '#ffd9c4', transparent: true, opacity: 0.2 * (1 - i / 26), depthWrite: false, blending: AdditiveBlending }));
      this.scene.add(s);
      this.trail.push(s);
    }
  }

  /** Everyone made so far, latest last, so a change of strike or an old bowler coming back costs nothing. */
  private known = new Map<string, { figure: Figure; rig: Rig }>();
  private menKey = '';
  private async person(kind: string, who: { face: FaceId; kit: Kit; cap?: string }, make: () => Promise<Figure>): Promise<{ figure: Figure; rig: Rig }> {
    const key = JSON.stringify([kind, who]);
    let got = this.known.get(key);
    this.known.delete(key);
    if (!got) {
      const figure = await make();
      got = { figure, rig: new Rig(figure) };
    }
    this.known.set(key, got);
    return got;
  }

  async cast(look: Look, men: Fielder[]) {
    this.ready = false;
    [this.run, this.jog] = await Promise.all([loadPack('clip-runfast01'), loadPack('clip-runneutral01')]);
    const plain: Kit = { ...look.bowler.kit, name: undefined, number: undefined, mirror: undefined };
    const faces: FaceId[] = look.faces?.length ? look.faces : ['tom', 'jack', 'will', 'ben'];
    const padded = (who: { face: FaceId; kit: Kit }, cap: string, tall: number) => async () => {
      const f = await makeFigure({ face: who.face, kit: who.kit, tall, broad: 1 }, true);
      wearHelmet(f, cap);
      wearPads(f);
      wearGloves(f);
      return f;
    };
    const second = look.partner ?? { face: 'rohan' as FaceId, kit: { ...look.batter.kit, name: undefined, number: '45', mirror: false }, side: 1 as Side };
    const rest = men.filter((m) => m.name !== 'Bowler');
    const menKey = JSON.stringify([plain, faces, rest.length]);
    const [bat, two, bowl, others] = await Promise.all([
      this.person('bat', look.batter, padded(look.batter, look.batter.cap, 1.8)),
      this.person('bat', { face: second.face, kit: second.kit, cap: look.batter.cap }, padded(second, look.batter.cap, 1.8)),
      this.person('bowl', { face: look.bowler.face, kit: look.bowler.kit }, () => makeFigure({ face: look.bowler.face, kit: look.bowler.kit, tall: 1.86, broad: 1 })),
      menKey === this.menKey ? null : Promise.all(rest.map((_, i) => makeFigure({ face: faces[i % faces.length], kit: plain, tall: 1.76 + (i % 4) * 0.035, broad: 1 }))),
    ]);
    this.look = look;
    for (const old of [this.batter, this.partner, this.bowler]) if (old) this.scene.remove(old.figure.group);
    this.batter = bat;
    this.partner = two;
    this.bowler = bowl;
    two.figure.group.add(this.bat2);
    bat.figure.group.add(this.bat);
    const turn = (f: Figure, way: number) => { f.group.scale.x = Math.abs(f.group.scale.x) * way; };
    turn(bat.figure, look.side);
    turn(two.figure, second.side);
    turn(bowl.figure, look.bowler.arm ?? 1);
    this.scene.add(two.figure.group, bat.figure.group, bowl.figure.group);
    if (others) {
      for (const old of this.men) {
        this.scene.remove(old.figure.group);
        old.figure.dispose();
      }
      this.menKey = menKey;
      this.men = rest.map((home, i) => {
        const figure = others[i];
        if (home.name === 'Keeper') {
          wearPads(figure);
          wearGloves(figure, '#e8b23a', '#8a3b1c');
        }
        wearCap(figure, look.bowler.kit.trim);
        this.scene.add(figure.group);
        return { figure, rig: new Rig(figure), name: home.name, home, x: home.x, z: -home.y, yaw: 0, phase: 0, settled: false };
      });
    } else this.place(men);
    // Forget whoever hasn't been seen for longest.
    const busy = [bat, two, bowl];
    for (const [key, who] of this.known) {
      if (this.known.size <= 10) break;
      if (busy.includes(who)) continue;
      this.known.delete(key);
      who.figure.dispose();
    }
    this.release = null;
    this.ground.dress(look.pitch, look.sky ?? 'sun');
    tintBall(this.ball, look.ball ?? 'red');
    this.newBall();
    this.ready = true;
  }
  private signs: Mesh[] = [];
  /** Rings to aim at and cones to go round, for training. An empty list clears them. */
  marks(list: readonly { x: number; y: number; r: number; long?: number; kind: 'ring' | 'cone' | 'spot' }[]) {
    for (const s of this.signs) { this.scene.remove(s); s.geometry.dispose(); (s.material as MeshBasicMaterial).dispose(); }
    this.signs = list.map((k) => {
      const cone = k.kind === 'cone';
      const s = new Mesh(cone ? new ConeGeometry(k.r, 0.28, 20) : new RingGeometry(k.kind === 'spot' ? 0 : k.r * 0.9, k.r, 48), new MeshBasicMaterial({ color: cone ? '#ff7a2e' : k.kind === 'spot' ? '#ffffff' : '#ffe14d', toneMapped: false, side: DoubleSide, transparent: !cone, opacity: cone ? 1 : 0.95, depthWrite: cone, polygonOffset: !cone, polygonOffsetFactor: -12, polygonOffsetUnits: -12 }));
      if (!cone) { s.rotation.x = -Math.PI / 2; s.scale.y = (k.long ?? k.r) / k.r; }
      s.position.set(k.x, cone ? 0.14 : 0.012, -k.y);
      this.scene.add(s);
      return s;
    });
  }
  /** Moves the fielders to new places. The keeper is always first. */
  place(men: Fielder[]) {
    men.filter((m) => m.name !== 'Bowler').forEach((home, i) => {
      const m = this.men[i];
      if (m) Object.assign(m, { name: home.name, home, settled: false });
    });
  }

  newBall() {
    this.keys = null;
    this.keysFor = null;
    this.broken = -1;
    this.stand = 'near';
    this.going = null;
    this.joy = 0;
    this.near.reset();
    this.far.reset();
    for (const m of this.men) {
      m.x = m.home.x;
      m.z = -m.home.y;
      m.settled = false;
    }
  }

  resize(w: number, h: number) {
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // A tall screen needs a wider view to keep both batter and bowler in it.
    this.camera.fov = w / h < 0.8 ? 38 : 30;
    this.camera.updateProjectionMatrix();
  }

  /** Where the ball is, for a moment in the flight or after the hit. */
  private ballAt(m: Moment): Vector3 | null {
    const d = m.delivery;
    if (!d || m.t < 0) return null;
    const i = m.t * HZ;
    const r = m.result;
    const read = (at: V[], x: number) => {
      const k = Math.min(at.length - 1, Math.max(0, Math.floor(x)));
      return place(at[k]).lerp(place(at[Math.min(at.length - 1, k + 1)]), Math.min(1, x - k));
    };
    if (r?.play && r.contact && i >= r.contact.step) {
      const j = i - r.contact.step;
      const { by, step, hit, caught, chance, end } = r.play;
      const p = read(hit.at, by ? Math.min(j, step) : j);
      if (!by || caught || j < step) return p;
      if (chance && j < step + FUMBLE) {
        const s = (j - step) / HZ;
        return p.setY(Math.max(0.04, p.y - 4.9 * s * s));
      }
      const go = thrownAt(r.play);
      if (j <= go) return p.setY(Math.max(0.1, chance ? 0.2 : p.y));
      // In to the stumps, flat and hard.
      const k = Math.min(1, (j - go) / Math.max(1, r.play.back - go));
      const to = new Vector3(0, 0.45, end ? -PITCH : 0);
      const arc = p.distanceTo(to) * 0.05;
      p.y = 1.7;
      return p.lerp(to, k).setY(1.7 + (0.45 - 1.7) * k + Math.sin(k * Math.PI) * arc);
    }
    if (r?.out === 'lbw' && i >= r.step) {
      // Off the pad, it drops at their feet.
      const p = read(d.path.at, r.step);
      const s = (i - r.step) / HZ;
      return p.set(p.x + Math.min(0.5, s * 0.9) * this.look.side, Math.max(0.036, p.y - 4.9 * s * s), p.z - Math.min(0.5, s));
    }
    if (r?.out === 'bowled' && i > r.step) return read(d.path.at, r.step).add(new Vector3((i - r.step) * 0.002, 0, (i - r.step) * 0.004));
    return read(d.path.at, i);
  }

  draw(m: Moment) {
    if (!this.ready) return;
    const { look } = this;
    let ball = this.ballAt(m);
    this.halo.visible = this.halo2.visible = false;
    if (m.grab) ball = this.grabBall(m.grab);
    if (m.shy) ball = this.shyBall(m.shy);
    this.bowler.figure.group.visible = !m.shy;
    this.partner.figure.group.visible = !m.shy;
    this.drawBowler(m, ball);
    this.drawBatter(m, ball);
    this.drawPartner(m);
    this.drawField(m, ball);
    if (m.grab) this.drawGrab(m.grab, ball!);
    if (m.shy) this.drawShy(m.shy);

    this.ball.visible = !!ball || m.phase === 'run' || m.phase === 'wait';
    if (ball) {
      // Out of the hand: the first few steps slide from the fingers to the true path.
      this.ball.position.copy(ball);
      // A real ball is a speck from here; let it look a little bigger the further away it is.
      this.ball.scale.setScalar(Math.max(1.15, this.camera.position.distanceTo(ball) * (m.grab ? 0.17 : m.from === 'bowler' ? 0.07 : 0.085)));
      this.ball.rotation.x -= m.dt * (look.spin ? 34 : 60);
    } else {
      this.ball.scale.setScalar(1.15);
      const { figure } = this.bowler;
      figure.group.updateMatrixWorld(true);
      figure.bones.R_Finger21.getWorldPosition(this.ball.position);
    }
    this.trail.forEach((s, k) => {
      const back = ball && m.t - (k + 1) * 0.0042 > 0 ? this.ballAt({ ...m, t: m.t - (k + 1) * 0.0042 }) : null;
      s.visible = !!back && back.distanceTo(ball!) > 0.06 + k * 0.01;
      if (back) {
        s.position.copy(back);
        s.scale.setScalar(this.ball.scale.x);
      }
    });

    const d = m.delivery;
    const live = m.phase === 'flight' && !!d && m.t >= 0;
    const before = live && m.t * HZ < (d.path.bounces[0] ?? 0) + 30;
    this.marker.visible = m.mark && !!before && !m.result?.contact;
    const spot = m.aim ?? d?.pitch;
    if (m.aim) this.marker.visible = true;
    if (spot) this.marker.position.set(spot.x, 0.012, -spot.y);
    this.marker.scale.setScalar(m.from === 'bowler' ? 1.5 : 1);
    this.ring.visible = m.ring !== null && (live || !!m.aim);
    if (this.ring.visible && spot) {
      const k = m.ring!;
      this.ring.position.set(spot.x, 0.014, -spot.y);
      this.ring.scale.setScalar(0.14 + Math.max(0, k) * 0.95);
      this.ring.material.color.set(k <= 0.06 ? '#6dff8a' : '#ffffff');
    }

    const r = m.result;
    if (r?.out === 'bowled' && m.t * HZ >= r.step && this.broken < 0) this.broken = 0;
    if (r?.out === 'run out' && m.t * HZ >= r.contact!.step + r.play!.back && this.broken < 0) {
      this.broken = 0;
      this.stand = r.play!.end ? 'far' : 'near';
    }
    if (m.shy?.hit && this.broken < 0 && m.shy.thrown !== null && m.shy.t >= m.shy.thrown + throwSecs(m.shy.s)) {
      this.broken = 0;
      this.stand = m.shy.s.stumps.y ? 'far' : 'near';
    }
    if (this.broken >= 0) {
      this.broken += m.dt;
      const b = this.broken;
      const hit = r?.out === 'bowled' ? d!.path.at[r.step].x : 0;
      const down = this[this.stand];
      down.stumps.forEach((s, i) => {
        const off = Math.abs((i - 1) * 0.096 - hit);
        if (off < 0.1) {
          const k = Math.min(1, b * 3.2);
          s.rotation.x = k * (1.15 - off * 4);
          s.position.z = k * 0.55;
          s.position.y = Math.max(0, Math.sin(Math.min(1, b * 2) * Math.PI) * 0.12);
        }
      });
      down.bails.forEach((x, i) => {
        x.position.y = Math.max(0.01, 0.72 + b * (2.6 + i) - 4.9 * b * b);
        x.position.z = Math.min(1.6, b * 2.2);
        x.rotation.y = b * 9;
      });
    }
    this.moveCamera(m, ball);
    const big = r && !r.out && r.runs >= 4 && m.phase === 'done';
    this.joy += ((big ? 1 : 0) - this.joy) * Math.min(1, m.dt * 4);
    this.ground.cheer(this.joy);
    this.renderer.render(this.scene, this.camera);
  }

  private drawBatter(m: Moment, ball: Vector3 | null) {
    const { figure, rig } = this.batter;
    const { side } = this.look;
    const s = figure.group.scale.y;
    if (m.shy) {
      // Running for their ground.
      const { s: y, t } = m.shy;
      const to = y.stumps.y ? -1 : 1;
      const left = Math.max(-1.6, 6.6 * (y.home - t));
      // On the far side of the stumps from the throw, so the ball doesn't go through them.
      this.runner(this.batter, this.bat, y.man.x > 0 ? -1.1 : 1.1, (y.stumps.y ? PITCH - 1.22 : 1.22) + to * left, y.stumps.y ? 1 : -1, t * 1.55, 1);
      return;
    }
    if (m.running && this.runBetween(m, 0)) return;
    // Facing the off side; a left-hander is the same player in a mirror.
    figure.group.rotation.y = (side * Math.PI) / 2;
    figure.group.position.set(BASE.x * side, 0, -BASE.y);
    /** the game's place in the batter's own space */
    const own = (p: V) => new Vector3((p.y - BASE.y) / s, p.z / s, (p.x * side - BASE.x) / s);
    const r = m.result;
    if (r && this.keysFor !== r) {
      this.keysFor = r;
      this.began = m.t;
      const c = r.contact;
      if (!c) this.keys = leave();
      else {
        const off = c.v ? c.v : { x: 0.2 * side, y: 1, z: 0 };
        this.keys = batting(c.shot.id, { ball: own(c.at), way: new Vector3(off.y, 0, off.x * side), loft: c.loft });
      }
    }
    // Eyes on the ball, or on the hand it will come from.
    const eye = ball ? own({ x: ball.x, y: -ball.z, z: ball.y }) : own({ x: 0.5, y: PITCH - 1, z: 2 });
    if (eye.x < 0.6 && m.t > 0) eye.set(0.6, 0.6, 0.5);
    let keys: BatKey[];
    let t: number;
    if (this.keys && r) {
      keys = this.keys;
      const c = r.contact;
      const at = (c ? c.step : r.step) / HZ;
      // The arms go when the flick does; if that was early or late the bat meets nothing, or not cleanly.
      const slip = c ? Math.max(-0.12, Math.min(0.12, c.error)) : 0;
      t = m.t - at - (c?.v ? 0 : slip);
    } else {
      // Tapping the crease, then the bat goes up as the bowler lets go.
      const up = Math.max(0, Math.min(1, (m.t + 0.12) / 0.26));
      const tap = m.phase === 'run' || m.phase === 'wait' ? Math.max(0, Math.sin(performance.now() / 260)) ** 6 * 0.1 : 0;
      // Straight back over the stumps, not round by the off side.
      keys = [{ ...stance(), t: 0 }, { ...stance(), t: 0.5, grip: [-0.1, 0.9, 0.27], toe: [-0.98, -0.16, 0.02], face: [0.2, -0.95, 0.2], chest: [-0.03, 0.34, 0.02] }, { ...lifted(), t: 1 }];
      t = up > 0 ? up * up * (3 - 2 * up) : tap;
    }
    const b = batAt(keys, t, eye);
    rig.pose(b.pose);
    // Slide from the waiting pose into the shot.
    if (this.keys && r) {
      const since = m.t - this.began;
      const ease = r.contact ? 0.07 : 0.14;
      if (since < ease) {
        const k = Math.max(0, since / ease);
        rig.blend(this.wait, k);
        b.grip.lerpVectors(this.waitBat.grip, b.grip, k);
        b.bat.copy(this.waitBat.bat.clone().slerp(b.bat, k));
      }
    } else {
      this.wait = rig.snapshot();
      this.waitBat = { grip: b.grip.clone(), bat: b.bat.clone() };
    }
    this.bat.position.copy(b.grip);
    this.bat.quaternion.copy(b.bat);
  }
  private began = 0;

  /** One batter on the run, bat in hand. `way` is 1 towards the bowler's end; `k` eases into the stride. */
  private runner(who: { figure: Figure; rig: Rig }, bat: ReturnType<typeof makeBat>, x: number, y: number, way: number, phase: number, k: number, old?: ReturnType<Rig['snapshot']>) {
    const g = who.figure.group;
    g.position.set(x, 0, -y);
    g.rotation.y = way > 0 ? Math.PI : 0;
    who.rig.clip(this.run, phase);
    if (old && k < 1) who.rig.blend(old, k);
    this.carryBat(who.rig, bat);
  }
  private carryBat(rig: Rig, bat: ReturnType<typeof makeBat>) {
    const h = rig.at('R_Hand');
    bat.position.set(h.x, h.y, h.z + 0.05);
    // Held by the handle, blade forward and down.
    bat.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), new Vector3(-0.12, -0.42, 0.9).normalize());
  }
  private going: { old: [ReturnType<Rig['snapshot']>, ReturnType<Rig['snapshot']>]; from: number } | null = null;
  /** Places a batter (0 the striker, 1 the other) part way through a run. False when nobody has set off. */
  private runBetween(m: Moment, which: 0 | 1): boolean {
    const { runs, k } = m.running!;
    if (!runs && k <= 0) return false;
    this.going ??= { old: [this.batter.rig.snapshot(), this.partner.rig.snapshot()], from: m.t };
    const who = which ? this.partner : this.batter;
    const bat = which ? this.bat2 : this.bat;
    const crossed = runs % 2 === 1;
    const out = which === 0 ? !crossed : crossed;
    // Both start and finish just inside their ground.
    const ends = [1.05, PITCH - 1.05];
    const y = out ? ends[0] + (ends[1] - ends[0]) * k : ends[1] + (ends[0] - ends[1]) * k;
    const lane = which ? -1.35 : 1.05;
    const start = which ? -1.35 : BASE.x * this.look.side;
    const x = runs ? lane : start + (lane - start) * Math.min(1, k * 5);
    if (k <= 0) {
      who.figure.group.position.set(x, 0, -y);
      who.figure.group.rotation.y = out ? Math.PI : 0;
      who.rig.pose(standing(0, V(0, 1.3, 12)));
      this.carryBat(who.rig, bat);
    } else this.runner(who, bat, x, y, out ? 1 : -1, k * 4.4 + which * 0.4, (m.t - this.going.from) / 0.22, this.going.old[which]);
    return true;
  }
  private drawPartner(m: Moment) {
    if (!this.partner.figure.group.visible || (m.running && this.runBetween(m, 1))) return;
    // Backing up, watching the bowler's arm.
    const g = this.partner.figure.group;
    g.position.set(-1.35, 0, -(PITCH - 0.75));
    g.rotation.y = 0;
    this.partner.rig.pose(standing(Math.sin(performance.now() / 800) * 0.006, V(m.t < 0 ? 1.5 : 0, 1.2, m.t < 0 ? -2 : 12)));
    this.carryBat(this.partner.rig, this.bat2);
  }

  /** The fielder a drill or a chance belongs to. */
  private hero(name?: string) {
    return this.men.find((x) => x.name === name) ?? this.men.find((x) => x.name === 'Slip') ?? this.men[1];
  }
  private grabBall({ c, t, how }: NonNullable<Moment['grab']>): Vector3 {
    const { at } = c.hit;
    const i = Math.max(0, t * HZ);
    const j = how === 'missed' ? i : Math.min(i, c.step);
    const k = Math.min(at.length - 1, Math.floor(j));
    const p = place(at[k]).lerp(place(at[Math.min(at.length - 1, k + 1)]), Math.min(1, j - k));
    if (how === 'dropped' && i > c.step) {
      const s = (i - c.step) / HZ;
      p.y = Math.max(0.04, p.y - 4.9 * s * s);
      p.x += c.way.x * s * 0.8;
      p.z -= c.way.y * s * 0.8;
    }
    return p;
  }
  private drawGrab({ c, hands, t, how, who }: NonNullable<Moment['grab']>, ball: Vector3) {
    const man = this.hero(who);
    const g = man.figure.group;
    const right = new Vector3(c.way.y, 0, c.way.x);
    const face = new Vector3(c.way.x, 0, -c.way.y);
    // The feet do most of the work sideways; the arms do the rest.
    const slide = hands.u * 0.62;
    g.position.set(c.man.x, 0, -c.man.y).addScaledVector(right, slide);
    g.rotation.y = Math.atan2(face.x, face.z);
    const s = g.scale.y;
    man.rig.pose(catching((-(hands.u - slide)) / s, hands.z / s));
    man.settled = false;
    man.x = g.position.x;
    man.z = g.position.z;
    man.yaw = g.rotation.y;
    const at = new Vector3(c.man.x, hands.z, -c.man.y).addScaledVector(right, hands.u).addScaledVector(face, 0.5);
    if (how === 'held' && t * HZ >= c.step) ball.copy(at);
    const left = c.step / HZ - t;
    this.halo.visible = how === null;
    this.halo2.visible = how === null && t > 0 && left < 0.9;
    for (const h of [this.halo, this.halo2]) {
      h.position.copy(at);
      h.quaternion.copy(this.camera.quaternion);
    }
    this.halo.scale.setScalar(0.2);
    this.halo.material.color.set(Math.abs(left) < 0.09 ? '#6dff8a' : '#ffe14d');
    this.halo2.scale.setScalar(0.2 + Math.min(0.55, Math.max(0, left) * 0.7));
  }
  private shyBall({ s, mark, t, thrown }: NonNullable<Moment['shy']>): Vector3 {
    const from = new Vector3(s.man.x, 1.75, -s.man.y);
    if (thrown === null || t < thrown) {
      const rig = this.hero('Cover').rig;
      const g = this.hero('Cover').figure.group;
      g.updateMatrixWorld(true);
      return this.men.length && rig.at('R_Hand') ? rig.at('R_Hand').clone().applyMatrix4(g.matrixWorld) : from;
    }
    const k = (t - thrown) / throwSecs(s);
    const to = this.shyAt(s, mark);
    return from.lerp(to, k).setY(Math.max(0.05, 1.75 + (to.y - 1.75) * k + Math.sin(Math.min(1, k) * Math.PI) * 0.5));
  }
  private shyAt(s: Shy, mark: { u: number; z: number }) {
    const d = Math.hypot(s.man.x - s.stumps.x, s.man.y - s.stumps.y);
    const way = { x: (s.stumps.x - s.man.x) / d, y: (s.stumps.y - s.man.y) / d };
    return new Vector3(s.stumps.x + way.y * mark.u, mark.z, -(s.stumps.y - way.x * mark.u));
  }
  private drawShy({ s, mark, t, thrown }: NonNullable<Moment['shy']>) {
    const man = this.hero('Cover');
    const g = man.figure.group;
    g.position.set(s.man.x, 0, -s.man.y);
    g.rotation.y = Math.atan2(s.stumps.x - s.man.x, s.man.y - s.stumps.y);
    man.rig.pose(throwing(thrown === null ? 0 : Math.min(1, 0.35 + (t - thrown) / 0.22)));
    man.settled = false;
    const sway = thrown === null ? wander(s, t) : { u: 0, z: 0 };
    this.halo.visible = thrown === null;
    this.halo.position.copy(this.shyAt(s, { u: mark.u + sway.u, z: mark.z + sway.z }));
    this.halo.quaternion.copy(this.camera.quaternion);
    this.halo.scale.setScalar(0.32);
    const on = Math.abs(mark.u + sway.u) < 0.16 && mark.z + sway.z < 0.76;
    this.halo.material.color.set(on ? '#6dff8a' : '#ffe14d');
  }
  private waitBat = { grip: new Vector3(), bat: new Quaternion() };
  private wait: ReturnType<Rig['snapshot']> = { q: new Map(), root: new Vector3() };

  private release: { x: number; z: number } | null = null;
  private drawBowler(m: Moment, ball: Vector3 | null) {
    const { figure, rig } = this.bowler;
    const { spin } = this.look;
    const d = m.delivery;
    const rel = d ? d.bowler.release : { x: 0.5, y: PITCH - 1.35, z: 2.2 };
    const s = figure.group.scale.y;
    const watch = new Vector3(0, 1.2, 17);
    if (!this.release) {
      rig.pose(bowlingAt(0, spin, watch, 0));
      const h = rig.at('R_Hand');
      this.release = { x: h.x * s, z: h.z * s };
    }
    const x = (rel.x - this.release.x) * (this.look.bowler.arm ?? 1);
    const z = -rel.y - this.release.z;
    const start = GATHER * (spin ? 1.35 : 1);
    const t = m.phase === 'wait' ? -99 : m.t;
    if (t >= start) {
      rig.pose(bowlingAt(t, spin, watch, 0));
      if (t < start + 0.12) rig.blend(this.stride, (t - start) / 0.12);
      figure.group.position.set(x, 0, z);
      figure.group.rotation.y = 0;
      // Fielding his own bowling.
      const play = m.result?.play;
      const c = m.result?.contact;
      if (play?.by?.name === 'Bowler' && c) {
        const since = t - c.step / HZ;
        const need = play.step / HZ;
        if (since > 0.12) {
          const k = Math.min(1, Math.max(0, (since - 0.12) / Math.max(0.15, need - 0.12)));
          const from = new Vector3(x, 0, z + rig.at('Pelvis').z * s);
          const to = place({ ...play.at, z: 0 });
          to.z -= 0.4;
          this.stride2 = rig.snapshot();
          rig.pose(gather(Math.max(0.12, Math.min(1.9, ball?.y ?? 0.2))));
          rig.blend(this.stride2, k);
          
          figure.group.position.lerpVectors(from, to, k * k * (3 - 2 * k));
        }
      }
      return;
    }
    const speed = spin ? 3.1 : 6.1;
    const clip = spin ? this.jog : this.run;
    const long = spin ? RUN.spin : RUN.fast;
    const into = Math.max(0, t + long);
    // He builds up from a walk to full pace over the first second.
    const ran = (a: number) => (a < 1 ? (a * a) / 2 : a - 0.5) * speed;
    const total = ran(long + start);
    const togo = total - ran(Math.min(into, long + start));
    const hips = 2.45 * s;
    if (t < -long + 0.02) {
      const breath = Math.sin(performance.now() / 700) * 0.006;
      rig.pose(standing(breath, new Vector3(0, 1.4, 17)));
    } else {
      const cycle = speed * clip.header.seconds! * (spin ? 1.1 : 1.02);
      rig.clip(clip, 0.62 - togo / cycle, 0, 0);
      if (into < 0.35) rig.blend(this.idle, into / 0.35);
    }
    if (t < -long + 0.02) this.idle = rig.snapshot();
    this.stride = rig.snapshot();
    // The run ends where the action's hips begin.
    this.stride.root.z = -2.45;
    figure.group.position.set(x, 0, z - hips - togo);
  }
  private stride2: ReturnType<Rig['snapshot']> = { q: new Map(), root: new Vector3() };
  private stride: ReturnType<Rig['snapshot']> = { q: new Map(), root: new Vector3() };
  private idle: ReturnType<Rig['snapshot']> = { q: new Map(), root: new Vector3() };

  private drawField(m: Moment, ball: Vector3 | null) {
    const play = m.result?.play;
    const c = m.result?.contact;
    const since = play && c ? m.t - c.step / HZ : -1;
    for (const man of this.men) {
      const g = man.figure.group;
      // Only the thrower matters in a run-out.
      g.visible = !m.shy || man === this.hero('Cover');
      if (m.shy || (m.grab && man === this.hero(m.grab.who))) continue;
      const by = play?.by?.name === man.name && since > 0;
      const chase = play && !play.by && since > 0.4 && nearest(this.men, play.at) === man;
      const target = ball ?? new Vector3(0, 0, -PITCH / 2);
      const yaw = Math.atan2(target.x - man.x, target.z - man.z);
      if (by || chase) {
        const aim = { x: play!.at.x, z: -play!.at.y };
        const left = Math.hypot(aim.x - man.x, aim.z - man.z);
        const until = play!.step / HZ - since;
        const reach = 0.42;
        if (left > reach && since > 0.3) {
          const go = Math.min(7.4, Math.max(2, (left - reach) / Math.max(0.05, until))) * m.dt;
          man.yaw = Math.atan2(aim.x - man.x, aim.z - man.z);
          man.x += Math.sin(man.yaw) * Math.min(go, left);
          man.z += Math.cos(man.yaw) * Math.min(go, left);
          man.phase += go / 3.9;
          man.rig.clip(this.run, man.phase);
        } else {
          man.yaw = yaw;
          const j = since * HZ;
          const go = play!.by ? thrownAt(play!) : Infinity;
          const high = Math.max(0.12, Math.min(1.9, ball?.y ?? 0.2));
          // Up, turn to the stumps and throw.
          if (!play!.caught && j > go - 0.3 * HZ) {
            man.yaw = Math.atan2(-man.x, -(play!.end ? PITCH : 0) - man.z);
            man.rig.pose(throwing(Math.min(1, (j - go + 0.3 * HZ) / (0.45 * HZ))));
          } else man.rig.pose(gather(high));
          if (ball && play!.by && j >= play!.step + (play!.chance && !play!.caught ? FUMBLE : 0) && (play!.caught || j < go)) {
            g.updateMatrixWorld(true);
            const h = man.rig.at('R_Hand').clone().add(man.rig.at('L_Hand')).multiplyScalar(0.5);
            ball.copy(h.applyMatrix4(g.matrixWorld));
          }
        }
        man.settled = false;
      } else {
        if (Math.abs(yaw - man.yaw) > 0.02) man.yaw = yaw;
        if (!man.settled) {
          man.rig.pose(CLOSE.has(man.name) ? crouched() : waiting());
          man.settled = true;
        }
      }
      g.position.set(man.x, 0, man.z);
      g.rotation.y = man.yaw;
    }
  }

  private moveCamera(m: Moment, ball: Vector3 | null) {
    const { side } = this.look;
    const tall = this.camera.aspect < 0.8;
    // A run-out needs room for the runner, the stumps and the arm; a skied catch for the ball and the hands.
    const high = m.grab?.c.task === 'high';
    const fov = high ? (tall ? 66 : 52) : m.shy ? (tall ? 56 : 34) : tall ? 38 : 30;
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    if (m.grab || m.shy) {
      const [man, way] = m.grab ? [m.grab.c.man, m.grab.c.way] : [m.shy!.s.man, wayTo(m.shy!.s)];
      const back = m.grab ? 4.8 : 4.4;
      // Beside the thrower, so the stumps and the runner are clear; behind the catcher, going with the hands.
      const along = m.shy ? (m.shy.s.stumps.y ? -1 : 1) : 0;
      const over = m.grab ? 0.25 + m.grab.hands.u * 0.7 : way.x * along <= 0 ? 1.15 : -1.15;
      const eye = new Vector3(man.x - way.x * back + way.y * over, m.grab ? 1.75 : 2.3, -(man.y - way.y * back - way.x * over));
      const see = new Vector3(man.x + way.x * 12 + (m.grab ? way.y * over : 0), 1.1, -(man.y + way.y * 12 - (m.grab ? way.x * over : 0)));
      if (m.shy) see.set(m.shy.s.stumps.x, 0.7, -(m.shy.s.stumps.y + along * 2.9));
      // A skied ball: look up at it, but keep the hands in the picture.
      if (m.grab?.c.task === 'high' && ball) {
        const flat = Math.max(3, Math.hypot(ball.x - eye.x, ball.z - eye.z));
        const up = Math.atan2(ball.y - eye.y, flat);
        see.y = eye.y + Math.tan(Math.max(-0.05, Math.min(0.24, up - 0.3))) * (12 + back);
      }
      const k = this.cut ? 1 : 1 - Math.exp(-6 * m.dt);
      this.cut = false;
      this.from.lerp(eye, k);
      this.to.lerp(see, k);
      this.camera.position.copy(this.from);
      this.camera.lookAt(this.to);
      return;
    }
    const from = new Vector3((tall ? 0.5 : 0.8) * side, tall ? 2.75 : 2.3, tall ? 8.2 : 7.2);
    const to = new Vector3(0.1 * side, tall ? 0.62 : 0.8, -13);
    let rate = 3.5;
    if (m.from === 'bowler') {
      from.set(-0.9, tall ? 4.3 : 3.6, -PITCH - (tall ? 9.5 : 8));
      to.set(0, 0.5, -3.5);
    }
    const c = m.result?.contact;
    const since = c?.v ? m.t - c.step / HZ : -1;
    if (ball && since > 0.12) {
      // Up behind the hit, high enough to see the gap it is heading for.
      const v = c!.v!;
      const flat = Math.hypot(v.x, v.y) || 1;
      const way = new Vector3(v.x / flat, 0, -v.y / flat);
      const far = Math.hypot(ball.x, ball.z);
      const back = 9 + far * 0.1;
      from.set(ball.x * 0.35 - way.x * back, 5.5 + Math.min(8, far * 0.14) + Math.min(5, ball.y * 0.2), ball.z * 0.35 - way.z * back);
      to.copy(ball).addScaledVector(way, 5);
      to.y = ball.y * 0.8;
      rate = 3.2;
      const p = m.result!.play!;
      if (p.by && !p.caught && since * HZ > p.step + 40) {
        // The ball is fielded: back to the batters and the throw.
        // Stay at the end the camera is nearer, so it never flies down the pitch.
        const far = this.from.z < -PITCH / 2;
        from.set(far ? -4.5 : 4.5, 6.2, far ? -PITCH - 10 : 10);
        to.set(0, 0.3, far ? -7 : -PITCH + 7);
      }
    }
    const k = this.cut ? 1 : 1 - Math.exp(-rate * m.dt);
    this.cut = false;
    this.from.lerp(from, k === 1 ? 1 : k * 0.8);
    this.to.lerp(to, Math.min(1, k * 1.4));
    this.camera.position.copy(this.from);
    this.camera.lookAt(this.to);
  }

  /** Jump straight to the next view rather than gliding there. */
  cut = true;

  /** Drops the resolution when the phone can't keep up, and then the shadows. */
  pace(dt: number, w: number, h: number) {
    this.slow = this.slow * 0.97 + dt * 0.03;
    if (this.slow > 0.028 && this.ratio > 1) {
      this.ratio = Math.max(1, this.ratio - 0.35);
      this.slow = 0.016;
      this.resize(w, h);
    } else if (this.slow > 0.034 && !this.light) {
      this.light = true;
      this.slow = 0.016;
      this.renderer.shadowMap.enabled = false;
      this.scene.traverse((o) => { if (o instanceof Mesh) for (const m of [o.material].flat()) m.needsUpdate = true; });
      try { localStorage.setItem('innings.light', '1'); } catch { /* private mode: it'll work it out again */ }
    }
  }
  dispose() {
    this.renderer.dispose();
  }
}

const nearest = (men: Man[], at: V) => men.reduce((a, b) => (Math.hypot(a.home.x - at.x, a.home.y - at.y) < Math.hypot(b.home.x - at.x, b.home.y - at.y) ? a : b));

const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
const body = (hips: Vector3, lean: number, bend: number, wide: number, look: Vector3, hands: [Vector3, Vector3], grip = 0.25): Pose => ({
  hips, turn: [0, lean, 0], chest: [0, bend, 0], look,
  feet: { L: { at: V(wide, 0, 0), yaw: 0.25, heel: 0 }, R: { at: V(-wide, 0, 0), yaw: -0.25, heel: 0 } },
  hands: {
    L: { at: hands[0], elbow: V(0.8, -0.2, -0.6), along: null, palm: null, grip }, R: { at: hands[1], elbow: V(-0.8, -0.2, -0.6), along: null, palm: null, grip },
  },
});
const standing = (breath: number, look: Vector3) => body(V(0, 0.92 + breath, 0), 0.02, 0.04, 0.13, look, [V(0.27, 0.84, 0.1), V(-0.16, 1.05, 0.28)], 0.7);
const waiting = () => body(V(0, 0.72, -0.12), 0.45, 0.35, 0.3, V(0, 1, 12), [V(0.27, 0.6, 0.32), V(-0.27, 0.6, 0.32)]);
const crouched = () => body(V(0, 0.52, -0.16), 0.5, 0.35, 0.3, V(0, 1, 12), [V(0.1, 0.42, 0.5), V(-0.1, 0.42, 0.5)]);
const gather = (high: number) => body(V(0, high < 0.6 ? 0.55 : 0.88, -0.12), high < 0.6 ? 0.75 : 0.1, high < 0.6 ? 0.55 : 0.05, 0.22, V(0, high, 2), [V(0.07, high + 0.02, 0.42), V(-0.07, high + 0.02, 0.42)], 0.4);
/** Hands anywhere in front, knees and back bending to suit. `x` is to their left. */
const catching = (x: number, y: number) => {
  const low = Math.max(0, Math.min(1, (1.15 - y) / 1.0));
  return body(V(x * 0.3, 0.9 - low * 0.4, -0.1 - low * 0.08), 0.1 + low * 0.6, 0.05 + low * 0.45, 0.24 + low * 0.08, V(x, y + 0.2, 3), [V(x + 0.06, y, 0.46), V(x - 0.06, y, 0.46)], 0.3);
};
/** 0 drawn back, 1 followed through. */
const throwing = (k: number) => {
  const p = body(V(0, 0.9, -0.08 + k * 0.2), -0.05 + k * 0.4, -0.05 + k * 0.35, 0.2, V(0, 1.3, 12), [V(0.35 - k * 0.1, 1.35 - k * 0.5, 0.5 - k * 0.5), k < 0.55 ? V(-0.38, 1.55 + k * 0.5, -0.32 + k * 0.7) : V(-0.25 + (k - 0.55) * 0.9, 1.83 - (k - 0.55) * 2.2, 0.07 + (k - 0.55) * 1.1)], 0.6);
  p.turn = [-0.55 + k * 0.8, p.turn[1], 0];
  p.feet.L.at.set(0.12, 0, 0.42);
  p.feet.R.at.set(-0.14, 0, -0.32);
  return p;
};
const wayTo = (s: Shy) => {
  const d = Math.hypot(s.stumps.x - s.man.x, s.stumps.y - s.man.y);
  return { x: (s.stumps.x - s.man.x) / d, y: (s.stumps.y - s.man.y) / d };
};
const throwSecs = (s: Shy) => Math.hypot(s.man.x - s.stumps.x, s.man.y - s.stumps.y) / THROW;
