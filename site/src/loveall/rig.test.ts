import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Object3D, Vector3 } from 'three';
import { makeBody, readModel, type Build, type Look } from './athlete.ts';
import { Rig, type Input, type Stroke } from './rig.ts';
import { endOf, startOf, type Kind } from './strokes.ts';

const model = (build: Build) => {
  const b = gunzipSync(readFileSync(new URL(`./models/${build}.bin`, import.meta.url)));
  return readModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
};
const look = Object.fromEntries(['skin', 'shirt', 'shorts', 'shoe', 'sole', 'sock', 'hair', 'eye', 'trim', 'lips'].map((k) => [k, '#888'])) as Look;
const DT = 1 / 120;
const make = (build: Build, left = false) => {
  const body = makeBody(model(build), look);
  const racket = new Object3D();
  return { body, racket, rig: new Rig(body, racket, left) };
};
const still = (stroke: Stroke | null = null): Input => ({ x: 0, z: 0, vx: 0, vz: 0, yaw: 0, stroke, look: new Vector3(0, 1, 9), split: 0 });
const KINDS: Kind[] = ['forehand', 'backhand', 'fslice', 'bslice', 'fvolley', 'bvolley', 'overhead'];

/** Where the engine puts the ball when a player meets it, for someone facing +z. */
const meet = (kind: Kind, left: boolean, height: number) => {
  const m = left ? -1 : 1;
  if (kind === 'overhead') return new Vector3(-0.25 * m, 2.6, 0.35);
  return new Vector3((kind[0] === 'b' ? 0.8 : -0.9) * m, height, 0.36);
};

test('the strings are on the ball at contact, facing the net, in every stroke, hand and build', () => {
  for (const build of ['man', 'woman', 'stout'] as const) {
    for (const left of [false, true]) {
      for (const kind of KINDS) {
        for (const height of kind === 'overhead' ? [2.6] : [0.45, 0.95, 1.4]) {
          const { rig, racket } = make(build, left);
          const ball = meet(kind, left, height);
          for (let t = -1; t < DT / 2; t += DT) rig.update(DT, still({ kind, t: Math.abs(t) < DT / 2 ? 0 : t, ball, live: t > -0.18 }));
          const name = `${build} ${left ? 'left' : 'right'} ${kind} at ${height}`;
          assert.ok(rig.strings.distanceTo(ball) < 0.13, `${name}: ${rig.strings.distanceTo(ball).toFixed(3)} m off`);
          const face = Math.abs(new Vector3(0, 0, 1).applyQuaternion(racket.quaternion).z);
          assert.ok(face > 0.75, `${name}: strings turned away (${face.toFixed(2)})`);
        }
      }
    }
  }
});

test('nothing jumps: the racket moves smoothly through every stroke', () => {
  for (const kind of KINDS) {
    const { rig } = make('man');
    const ball = meet(kind, false, 1);
    let last: Vector3 | null = null;
    for (let t = startOf(kind) - 0.2; t < endOf(kind) + 0.2; t += DT) {
      rig.update(DT, still({ kind, t, ball, live: t > -0.18 }));
      assert.ok(Number.isFinite(rig.strings.x + rig.strings.y + rig.strings.z));
      // 45 m/s is a fast professional's racket
      if (last) assert.ok(rig.strings.distanceTo(last) / DT < 45, `${kind} at ${t.toFixed(2)}: ${(rig.strings.distanceTo(last) / DT).toFixed(0)} m/s`);
      last = rig.strings.clone();
    }
  }
});

test('feet stay where they land: a foot on the ground never slides', () => {
  const { rig, body } = make('man');
  const v = 5;
  let x = 0;
  let steps = 0;
  const last: Record<string, Vector3> = {};
  for (let i = 0; i < 240; i++) {
    x += v * DT;
    rig.update(DT, { ...still(), x, vx: v });
    body.mesh.updateMatrixWorld(true);
    for (const s of ['L', 'R']) {
      const toe = body.bones[`toe${s}`].getWorldPosition(new Vector3());
      const was = last[s];
      last[s] = toe;
      if (!was || i < 60) continue;
      if (toe.y < 0.045 && was.y < 0.045) {
        steps++;
        assert.ok(Math.hypot(toe.x - was.x, toe.z - was.z) / DT < 1.5, `slid at ${(Math.hypot(toe.x - was.x, toe.z - was.z) / DT).toFixed(2)} m/s`);
      }
    }
  }
  assert.ok(steps > 40, `feet hardly touched the ground (${steps})`);
});
