import {
  AmbientLight, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, Scene, SphereGeometry, SRGBColorSpace, type Texture,
} from 'three';
import { CREASE, PITCH, ROPE, type PitchName } from '../../../shared/innings/flight.ts';

const texture = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]): Texture => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
};
/** Repeatable noise, so the ground looks the same each time. */
const noise = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const SOIL: Record<PitchName, [string, string]> = { true: ['#c8b083', '#a98f62'], lively: ['#a9b071', '#7f8d4f'], turning: ['#b98a5e', '#8b5f3c'] };

export type Sky = 'sun' | 'cloud' | 'night';
export interface Ground { sun: DirectionalLight; dress(pitch: PitchName, sky?: Sky): void; cheer(k: number): void }

/** An oval ground at tea time. The middle of the pitch is at z = -PITCH / 2. */
export function buildGround(scene: Scene, rich: boolean): Ground {
  const mid = -PITCH / 2;
  const paintSky = ([top, half, low]: readonly [string, string, string]) =>
    texture(16, 512, (g) => {
      const b = g.createLinearGradient(0, 0, 0, 512);
      b.addColorStop(0, top);
      b.addColorStop(0.34, half);
      b.addColorStop(0.49, low);
      b.addColorStop(1, low);
      g.fillStyle = b;
      g.fillRect(0, 0, 16, 512);
    });
  const SKIES = {
    sun: { colors: ['#2a6db6', '#7db4dc', '#dbe9ec'], sun: '#fff0d4', bright: 3, fill: 1.35, lamps: 0.4 },
    cloud: { colors: ['#8d9aa8', '#b3bdc6', '#d5dadd'], sun: '#eef3fa', bright: 1.5, fill: 1.85, lamps: 0.6 },
    night: { colors: ['#050a18', '#0d1a36', '#24365c'], sun: '#eef4ff', bright: 2.7, fill: 0.95, lamps: 6 },
  } as const;
  const skies = new Map<Sky, Texture>();
  const sky = new Mesh(new SphereGeometry(420, 24, 16), new MeshBasicMaterial({ side: BackSide, fog: false, depthWrite: false }));
  scene.add(sky);
  const fill = new HemisphereLight('#dcebff', '#74824d', 1.35);
  scene.add(fill, new AmbientLight('#fff', 0.12));
  const sun = new DirectionalLight('#fff0d4', 3);
  sun.position.set(16, 26, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(rich ? 2048 : 1024, rich ? 2048 : 1024);
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 14, bottom: -14, near: 1, far: 70 });
  sun.shadow.normalBias = 0.02;
  sun.target.position.set(0, 0, -9);
  scene.add(sun, sun.target);

  const r = noise(7);
  // The outfield, mown in bands.
  const blades = texture(1024, 1024, (g) => {
    g.fillStyle = '#5f9a3c';
    g.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 16; i++) {
      g.fillStyle = i % 2 ? 'rgb(255 255 190 / 0.12)' : 'rgb(0 40 0 / 0.13)';
      g.fillRect(0, i * 64, 1024, 64);
    }
    for (let i = 0; i < 26000; i++) {
      g.fillStyle = r() < 0.5 ? 'rgb(30 70 15 / 0.2)' : 'rgb(200 230 120 / 0.16)';
      g.fillRect(r() * 1024, r() * 1024, 1.4, 3);
    }
  });
  const grass = new Mesh(new CircleGeometry(1, 72), new MeshLambertMaterial({ map: blades }));
  grass.scale.set(ROPE.across + 9, ROPE.along + 9, 1);
  grass.rotation.x = -Math.PI / 2;
  grass.position.set(0, -0.012, mid);
  grass.receiveShadow = true;
  scene.add(grass);

  // The square, the pitch and its lines.
  const mown = blades.clone();
  mown.repeat.set(0.16, 0.05);
  const square = new Mesh(new PlaneGeometry(23, 25), new MeshLambertMaterial({ map: mown, color: '#eee6c4', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  square.rotation.x = -Math.PI / 2;
  square.position.set(0, -0.006, mid);
  square.receiveShadow = true;
  scene.add(square);
  const strip = new Mesh(new PlaneGeometry(3.05, PITCH + 2.8), new MeshStandardMaterial({ roughness: 1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  strip.rotation.x = -Math.PI / 2;
  strip.position.set(0, 0, mid);
  strip.receiveShadow = true;
  scene.add(strip);
  const soil = (name: PitchName) =>
    texture(256, 1792, (g) => {
      const [a, b] = SOIL[name];
      const n = noise(name.length * 31);
      g.fillStyle = a;
      g.fillRect(0, 0, 256, 1792);
      for (let i = 0; i < 9000; i++) {
        g.fillStyle = n() < 0.6 ? b : '#fff3d2';
        g.globalAlpha = 0.05 + n() * 0.13;
        g.fillRect(n() * 256, n() * 1792, 1 + n() * 3, 2 + n() * 14);
      }
      // Scuffs where bowlers land and batters stand.
      for (const y of [150, 1642]) for (let i = 0; i < 90; i++) {
        g.globalAlpha = 0.07;
        g.fillStyle = b;
        g.beginPath();
        g.ellipse(70 + n() * 116, y + (n() - 0.5) * 150, 5 + n() * 16, 4 + n() * 12, 0, 0, 7);
        g.fill();
      }
      if (name === 'turning') {
        g.globalAlpha = 0.4;
        g.strokeStyle = '#5a3a22';
        g.lineWidth = 1;
        for (let i = 0; i < 60; i++) {
          let [x, y] = [n() * 256, n() * 1792];
          g.beginPath();
          g.moveTo(x, y);
          for (let k = 0; k < 5; k++) g.lineTo((x += (n() - 0.5) * 34), (y += (n() - 0.5) * 34));
          g.stroke();
        }
      }
      g.globalAlpha = 1;
    });
  const chalk = new MeshBasicMaterial({ color: '#f8f8f2', transparent: true, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  const line = (w: number, d: number, x: number, z: number) => {
    const m = new Mesh(new PlaneGeometry(w, d), chalk);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.004, z);
    scene.add(m);
  };
  for (const [stumps, s] of [[0, -1], [-PITCH, 1]] as const) {
    line(2.64, 0.05, 0, stumps);
    line(3.66, 0.05, 0, stumps + s * CREASE);
    for (const x of [-1.32, 1.32]) line(0.05, 2.44, x, stumps + s * 0);
  }

  // The rope, the boards, and stands all round.
  const oval = (r0: number, y: number, tube: number, color: string) => {
    const g = new BufferGeometry();
    const N = 120;
    const p: number[] = [];
    const ix: number[] = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const [x, z] = [Math.cos(a) * (ROPE.across + r0), mid + Math.sin(a) * (ROPE.along + r0)];
      p.push(x, y, z, x, y + tube, z);
      if (i < N) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
    g.setIndex(ix);
    g.computeVertexNormals();
    return new Mesh(g, new MeshBasicMaterial({ color, side: DoubleSide }));
  };
  scene.add(oval(0, 0, 0.16, '#ffffff'));
  /** A sloping band round the ground, from one distance and height to another. */
  const band = (d0: number, y0: number, d1: number, y1: number, map: Texture | null, color = '#ffffff', from = 0, to = 1) => {
    const g = new BufferGeometry();
    const N = 96;
    const p: number[] = [];
    const uv: number[] = [];
    const ix: number[] = [];
    for (let i = 0; i <= N; i++) {
      const a = (from + ((to - from) * i) / N) * Math.PI * 2;
      for (const [d, y, v] of [[d0, y0, 0], [d1, y1, 1]]) {
        p.push(Math.cos(a) * (ROPE.across + d), y, mid + Math.sin(a) * (ROPE.along + d));
        uv.push(i / N, v);
      }
      if (i < N) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    const m = new Mesh(g, map ? new MeshLambertMaterial({ map, color: map === boards ? color : '#a9adb6', side: DoubleSide }) : new MeshBasicMaterial({ color, side: DoubleSide }));
    scene.add(m);
    return m;
  };
  const crowd = (seed: number) =>
    texture(1024, 256, (g) => {
      const n = noise(seed);
      g.fillStyle = '#31435a';
      g.fillRect(0, 0, 1024, 256);
      const cloth = ['#e9e6dc', '#d8453c', '#2f6fd0', '#f2b632', '#f3f3f0', '#23324a', '#ef8b2c', '#3f9a5a', '#8a93a3'];
      for (let row = 0; row < 16; row++) {
        g.fillStyle = 'rgb(12 20 32 / 0.5)';
        g.fillRect(0, row * 16 + 13, 1024, 3);
        for (let x = 2; x < 1024; x += 9) {
          if (n() < 0.14 || Math.abs((x % 256) - 128) < 7) continue;
          const [cx, y] = [x + n() * 3, row * 16 + n() * 2];
          g.fillStyle = cloth[Math.floor(n() * cloth.length)];
          g.fillRect(cx, y + 6, 6, 8);
          g.fillStyle = ['#8a5a3c', '#c99872', '#5d3b28', '#e0b795'][Math.floor(n() * 4)];
          g.fillRect(cx + 1.2, y + 1, 3.6, 5);
        }
      }
    }, [9, 1]);
  const boards = texture(2048, 64, (g) => {
    const words = [['THE LONG INNINGS', '#0d3b66', '#fff'], ['NITINSUGU.IO', '#f4f1e8', '#b3202a'], ['PLAY EVERY BALL', '#b3202a', '#fff'], ['MASTER THE SWING', '#0f6b46', '#fff']];
    words.forEach(([t, bg, fg], i) => {
      g.fillStyle = bg;
      g.fillRect(i * 512, 0, 512, 64);
      g.fillStyle = fg;
      g.font = '800 38px system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText(t, i * 512 + 256, 46);
    });
  }, [11, 1]);
  band(4.5, 0, 4.7, 1.0, boards);
  const tiers = [band(8, 1.4, 21, 8.5, crowd(11)), band(20, 11.5, 33, 20.5, crowd(29))];
  band(8, 0, 8, 1.4, null, '#aeb7bd');
  band(20.2, 8.4, 20, 11.5, null, '#c9d0d6');
  band(33, 20.5, 33.5, 27, null, '#8b98a6');
  band(15, 26.5, 34, 29, null, '#e6eaec');
  // Sight screens, straight down both ends.
  for (const z of [mid - ROPE.along - 3.6, mid + ROPE.along + 3.6]) {
    const s = new Mesh(new BoxGeometry(13, 6.4, 0.3), new MeshLambertMaterial({ color: '#fbfbf8' }));
    s.position.set(0, 3.2, z);
    scene.add(s);
  }
  const posts = new InstancedMesh(new CylinderGeometry(0.14, 0.14, 9, 6), new MeshLambertMaterial({ color: '#dfe3e6' }), 40);
  const at = new Matrix4();
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    posts.setMatrixAt(i, at.makeTranslation(Math.cos(a) * (ROPE.across + 20), 24, mid + Math.sin(a) * (ROPE.along + 20)));
  }
  scene.add(posts);
  const glow = new MeshLambertMaterial({ color: '#eef4fa', emissive: '#90a0b0', emissiveIntensity: 0.4 });
  for (const a of [0.6, 2.5, 3.8, 5.6]) {
    const tower = new Group();
    const mast = new Mesh(new CylinderGeometry(0.6, 1, 46, 8), new MeshLambertMaterial({ color: '#cfd5da' }));
    mast.position.y = 23;
    const lamps = new Mesh(new BoxGeometry(12, 7, 1), glow);
    lamps.position.y = 48;
    tower.add(mast, lamps);
    tower.position.set(Math.cos(a) * (ROPE.across + 45), 0, mid + Math.sin(a) * (ROPE.along + 45));
    lamps.lookAt(0, 0, mid);
    scene.add(tower);
  }
  const soils = new Map<PitchName, Texture>();
  return {
    sun,
    dress(name, look = 'sun') {
      const l = SKIES[look];
      if (!skies.has(look)) skies.set(look, paintSky(l.colors));
      sky.material.map = skies.get(look)!;
      sky.material.needsUpdate = true;
      sun.color.set(l.sun);
      sun.intensity = l.bright;
      fill.intensity = l.fill;
      glow.emissiveIntensity = l.lamps;
      glow.emissive.set(look === 'night' ? '#ffffff' : '#90a0b0');

      if (!soils.has(name)) soils.set(name, soil(name));
      strip.material.map = soils.get(name)!;
      strip.material.needsUpdate = true;
    },
    cheer(k) {
      // The crowd gets to its feet: the rows ripple.
      tiers.forEach((t, i) => { t.position.y = k * 0.22 * Math.abs(Math.sin(performance.now() / 90 + i)); });
    },
  };
}
