import {
  ACESFilmicToneMapping, BufferAttribute, BufferGeometry, CircleGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, RingGeometry, SphereGeometry, Vector3, WebGLRenderer,
} from 'three';
import { HALF_W, HZ, SERVICE, type Vec } from '../../../shared/loveall/physics.ts';
import { TOSS_TOP, serveBox, type Match, type Seat } from '../../../shared/loveall/match.ts';
import { makeBody, type Build, type Look } from './athlete.ts';
import { loadModel } from './models.ts';
import { overlay, type Extras } from './overlay.ts';
import { Rig, type Stroke } from './rig.ts';
import { makeRacket, makeStage } from './stage.ts';
import { endOf, type Kind } from './strokes.ts';

const at = (p: Vec) => new Vector3(p.x, p.z, -p.y);
const KIT = { shoe: '#f1f2f0', sole: '#c9ced1', sock: '#f4f4f1', eye: '#2a1a12', lips: '#9c4a44' };

interface Actor {
  key: string;
  group: Group;
  rig: Rig | null;
  posed: boolean;
  /** the stroke still being finished after contact */
  done: { kind: Kind; t: number; ball: Vector3 } | null;
  swung: number;
  last: { kind: Kind; ball: Vector3 } | null;
}

export interface View3D {
  /** False when this phone can't draw it fast enough to play, even at its plainest. */
  draw(m: Match, e: Extras & { you: Build; won: Seat | null; real: number }): boolean;
  size(w: number, h: number, dpr: number): void;
  dispose(): void;
}

function kindOf(m: Match, seat: Seat, ball: Vec, side: 1 | -1, slice: boolean): Kind {
  const p = m.players[seat];
  if (ball.z > 2.05) return 'overhead';
  const fore = side === (p.left ? -1 : 1);
  const volley = !!m.flight && m.plan !== null && m.plan.i < (m.flight.bounces[0] ?? Infinity);
  if (volley) return fore ? 'fvolley' : 'bvolley';
  if (slice) return fore ? 'fslice' : 'bslice';
  return fore ? 'forehand' : 'backhand';
}

/** What a player's arms should be doing at this instant. */
function strokeOf(m: Match, seat: Seat, a: Actor, dt: number): Stroke | null {
  const p = m.players[seat];
  if (p.swung < a.swung && a.last) a.done = { ...a.last, t: p.swung / HZ };
  a.swung = p.swung;
  if (a.done) {
    a.done.t += dt;
    if (a.done.t > endOf(a.done.kind)) a.done = null;
  }
  const serving = m.server === seat && m.mode === 'match' && (m.phase === 'ready' || m.phase === 'toss');
  if (serving) {
    a.done = null;
    const top: Vec = { x: m.ball.x, y: m.ball.y, z: 2.78 };
    const due = seat === 0 && m.contact !== null ? m.contact : TOSS_TOP;
    let t = m.phase === 'toss' ? (m.t - due) / HZ : -0.95;
    // Nobody has swung yet: wait in the trophy position, ball falling.
    if (m.phase === 'toss' && seat === 0 && m.contact === null) t = Math.min(t, -0.3);
    const live = m.phase === 'toss' && (seat === 1 || m.contact !== null) && t > -0.2;
    const ball = at(live && t > -0.03 ? m.ball : top);
    a.last = { kind: 'overhead', ball: at(m.ball) };
    return { kind: 'overhead', t, ball, live };
  }
  if (m.phase === 'rally' && m.hitter !== seat && m.plan) {
    const due = seat === 0 ? m.contact : m.theirs;
    const when = due ?? m.plan.i;
    let t = (m.i - when) / HZ;
    const meet = m.flight!.at[Math.min(m.flight!.at.length - 1, when)];
    const slice = seat === 0 ? m.pending?.shot === 'slice' : m.them.spin < -60;
    const kind = kindOf(m, seat, m.plan.ball, m.plan.side, slice);
    // Until you swipe, hold the racket back and ready.
    if (due === null) t = Math.min(t, -0.2);
    if (t < -0.75 && a.done) return a.done.t < endOf(a.done.kind) ? { ...a.done, live: true } : null;
    if (t > 0.05) return null;
    a.last = { kind, ball: at(meet) };
    if (t < -0.75) return null;
    a.done = null;
    // Turning early, as soon as the side is known, is half of looking like a player.
    return { kind, t: Math.max(t, -0.75), ball: at(meet), live: due !== null && t > -0.18 };
  }
  return a.done ? { ...a.done, live: true } : null;
}

/** Ready once there is a player to show; fails where WebGL or the players can't load, and the flat court takes over. */
export async function makeView(gl: HTMLCanvasElement, flat: HTMLCanvasElement, first: Build): Promise<View3D> {
  await loadModel(first);
  const renderer = new WebGLRenderer({ canvas: gl, antialias: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const stage = makeStage();
  const { scene } = stage;
  const camera = new PerspectiveCamera(50, 0.5, 0.5, 260);
  const eye = new Vector3(0, 9, 22);
  // Tall phones look down from higher, so the court fills the screen; wide ones get the television angle.
  let lens = { up: 9, behind: 10, pitch: 0.42 };
  let sharp = 2;
  let frames = 0;
  let spent = -1;
  const g = flat.getContext('2d')!;
  let [w, h, scale] = [390, 844, 1];

  // ---- the ball, drawn a little over life size so it can be read on a phone ----
  const ball = new Mesh(new SphereGeometry(0.062, 18, 14), new MeshStandardMaterial({ color: '#dcee3a', roughness: 0.9, emissive: '#7d8a10', emissiveIntensity: 0.45 }));

  const spot = new Mesh(new CircleGeometry(0.13, 20), new MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.4, depthWrite: false }));
  spot.rotation.x = -Math.PI / 2;
  const TAIL = 16;
  const tail = new BufferGeometry();
  const tailPos = new BufferAttribute(new Float32Array(TAIL * 6), 3);
  const tailCol = new BufferAttribute(new Float32Array(TAIL * 8), 4);
  tail.setAttribute('position', tailPos);
  tail.setAttribute('color', tailCol);
  tail.setIndex(Array.from({ length: TAIL - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
  const streak = new Mesh(tail, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, toneMapped: false }));
  streak.frustumCulled = false;
  // ---- help on the court ----
  const ring = new Mesh(new RingGeometry(0.86, 1, 40), new MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.6, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  // It keeps its size: only the timing ring closes.
  ring.scale.setScalar(0.32);
  const box = new Mesh(new CircleGeometry(1, 4), new MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.16, depthWrite: false }));
  box.geometry.rotateZ(Math.PI / 4);
  box.rotation.x = -Math.PI / 2;
  box.scale.set((HALF_W - 0.2) / Math.SQRT2, (SERVICE - 0.3) / Math.SQRT2, 1);
  const marks = Array.from({ length: 6 }, () => {
    const k = new Mesh(new CircleGeometry(0.11, 14), new MeshBasicMaterial({ color: '#fff', transparent: true, depthWrite: false }));
    k.rotation.x = -Math.PI / 2;
    k.scale.y = 1.5;
    k.visible = false;
    scene.add(k);
    return k;
  });
  scene.add(ball, spot, streak, ring, box);

  // ---- the players ----
  const actors: [Actor, Actor] = [0, 1].map(() => ({ key: '', group: new Group(), rig: null, posed: false, done: null, swung: 999, last: null })) as [Actor, Actor];
  for (const a of actors) scene.add(a.group);
  const cast = (seat: Seat, build: Build, look: Look, left: boolean, tall: number, racket: string) => {
    const a = actors[seat];
    const key = JSON.stringify([build, look, left, tall]);
    if (a.key === key) return;
    a.key = key;
    // Offline, an opponent whose model was never fetched borrows one that was.
    void loadModel(build).catch(() => loadModel(first)).then((model) => {
      if (a.key !== key) return;
      a.group.traverse((o) => {
        if (o instanceof Mesh) o.geometry.dispose();
      });
      a.group.clear();
      const body = makeBody(model, look);
      const r = makeRacket(racket);
      a.group.scale.setScalar(tall);
      a.group.add(body.mesh, r);
      a.rig = new Rig(body, r, left);
      a.posed = false;
      a.done = null;
    });
  };

  // Fetch the rest quietly, so every opponent is there offline.
  setTimeout(() => (['man', 'woman', 'stout'] as const).forEach((b) => void loadModel(b).catch(() => {})), 4000);

  let clock = 0;
  let joy = 0;
  return {
    size(nw, nh, dpr) {
      [w, h, scale] = [nw, nh, dpr];
      renderer.setPixelRatio(Math.min(dpr, sharp));
      renderer.setSize(w, h, false);
      flat.width = Math.round(w * dpr);
      flat.height = Math.round(h * dpr);
      camera.aspect = w / h;
      const k = Math.max(0, Math.min(1, (camera.aspect - 0.6) / 0.6));
      const mix = (tall: number, wide: number) => tall + (wide - tall) * k;
      lens = { up: mix(8.6, 6), behind: mix(9.6, 11.5), pitch: mix(0.4, 0.3) };
      // Never narrower than about six metres where you stand.
      const across = 3.1 / Math.hypot(lens.up, lens.behind);
      camera.fov = Math.min(72, Math.max(mix(50, 40), (2 * Math.atan(across / camera.aspect) * 180) / Math.PI));
      camera.updateProjectionMatrix();
    },
    draw(m, e) {
      clock += e.dt;
      stage.dress(m.surface);
      const them = m.them;
      cast(0, e.you, { ...KIT, skin: '#9d6844', shirt: '#f4f6f7', shorts: '#1d2c4a', hair: '#1b1310', trim: '#d8e63a' }, false, 1, '#d8302a');
      cast(1, them.build, { ...KIT, skin: them.skin, shirt: them.shirt, shorts: them.shorts, hair: them.hair, trim: them.shirt }, !!them.left, them.tall, '#20262b');

      const b = at(m.ball);
      for (const seat of [0, 1] as const) {
        const a = actors[seat];
        const p = m.players[seat];
        const stroke = strokeOf(m, seat, a, e.dt);
        // Someone who asked for less motion still sees the players standing properly.
        if (!a.rig || (!e.dt && a.posed)) continue;
        a.posed = true;
        const k = a.group.scale.x;
        // Split step: a small hop as the other player strikes.
        const other = m.players[seat === 0 ? 1 : 0];
        const hop = m.phase === 'rally' && m.hitter !== seat && other.swung < HZ * 0.24 ? other.swung / (HZ * 0.24) : 0;
        a.rig.update(e.dt || 1 / 60, {
          x: p.x / k, z: -p.y / k, vx: p.vx / k, vz: -p.vy / k, yaw: seat === 0 ? Math.PI : 0,
          stroke: stroke && { ...stroke, ball: stroke.ball && stroke.ball.clone().divideScalar(k) },
          look: b.clone().divideScalar(k), split: hop,
        });
      }

      ball.position.copy(b);
      ball.visible = true;
      // Before the toss, the ball is in the other hand.
      if (m.phase === 'ready' && m.mode === 'match') ball.visible = false;
      spot.position.set(b.x, 0.008, b.z);
      spot.visible = ball.visible;
      spot.scale.setScalar(1 + b.y * 0.12);
      spot.material.opacity = Math.max(0.16, 0.45 - b.y * 0.05);

      const f = m.flight;
      const live = !!f && (m.phase === 'rally' || m.phase === 'pause') && m.i > 2;
      streak.visible = live;
      if (live) {
        // The colour of the tail gives the spin away: warm for topspin, pale blue for slice.
        const [r, gg, bb] = m.top > 200 ? [1, 0.55, 0.18] : m.top < -60 ? [0.55, 0.85, 1] : [1, 1, 0.92];
        const side = new Vector3();
        for (let n = 0; n < TAIL; n++) {
          const i = Math.max(0, m.i - n);
          const q = at(f.at[i]);
          const next = at(f.at[Math.min(f.at.length - 1, i + 1)]);
          side.copy(next).sub(q).cross(q.clone().sub(camera.position)).normalize().multiplyScalar(0.05 * (1 - n / TAIL));
          tailPos.setXYZ(n * 2, q.x + side.x, q.y + side.y, q.z + side.z);
          tailPos.setXYZ(n * 2 + 1, q.x - side.x, q.y - side.y, q.z - side.z);
          const alpha = 0.5 * (1 - n / (TAIL - 1));
          tailCol.setXYZW(n * 2, r, gg, bb, alpha);
          tailCol.setXYZW(n * 2 + 1, r, gg, bb, alpha);
        }
        tailPos.needsUpdate = tailCol.needsUpdate = true;
      }

      const first = f?.bounces[0] ?? 0;
      ring.visible = e.help && !!f && m.phase === 'rally' && m.hitter === 1 && m.i < first && f.at[first].y < 0;
      if (ring.visible) {
        const q = at(f!.at[first]);
        ring.position.set(q.x, 0.012, q.z);
      }
      box.visible = e.help && m.server === 0 && m.mode === 'match' && (m.phase === 'ready' || m.phase === 'toss');
      if (box.visible) {
        const q = serveBox(m);
        box.position.set(q.x, 0.01, -q.y);
      }
      marks.forEach((k, i) => {
        const s = e.marks.at(-1 - i);
        k.visible = !!s;
        if (!s) return;
        k.position.set(s.at.x, 0.011, -s.at.y);
        k.material.opacity = 0.6 * (1 - s.age / 1.6);
      });

      joy = e.won === 0 ? Math.min(1, joy + e.dt * 6) : Math.max(0, joy - e.dt * 2);
      stage.cheer(clock, joy);

      // The camera stays behind you and looks across to where the ball is going.
      const you = m.players[0];
      const go = 1 - Math.exp(-3.2 * e.dt);
      const toward = m.phase === 'rally' && m.hitter === 1 && m.plan ? m.plan.x : m.ball.x * 0.5;
      const x = Math.max(-5.4, Math.min(5.4, you.x * 0.66 + toward * 0.32));
      eye.x += (x - eye.x) * go;
      eye.y = lens.up;
      const back = -you.y + lens.behind;
      const most = 12.2 + lens.behind;
      eye.z += (most + Math.max(-7.5, Math.min(2.5, (back - most) * 0.75)) - eye.z) * go;
      camera.position.copy(eye);
      camera.rotation.set(-lens.pitch, 0, 0);
      // A phone that can't keep up gets a softer picture, then no shadows, never a jerky game.
      let able = true;
      if (e.real > 0) {
        spent += e.real;
        if (spent > 0) frames++;
        if (spent >= 1) {
          const fps = frames / spent;
          if (sharp > 1 && fps < 42) {
            sharp = fps < 18 ? 1 : sharp - 0.5;
            renderer.setPixelRatio(Math.min(scale, sharp));
            renderer.setSize(w, h, false);
          } else if (stage.sun.castShadow && fps < 32) stage.sun.castShadow = false;
          else if (!stage.sun.castShadow && fps < 18) able = false;
          frames = spent = 0;
        }
      }
      renderer.render(scene, camera);

      g.setTransform(scale, 0, 0, scale, 0, 0);
      g.clearRect(0, 0, w, h);
      const v = new Vector3();
      overlay(g, w, m, e, (p) => {
        v.copy(at(p)).project(camera);
        return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
      });
      return able;
    },
    dispose() {
      renderer.dispose();
    },
  };
}
