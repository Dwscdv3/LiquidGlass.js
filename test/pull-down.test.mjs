import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measurements, baseline } from './phone-metrics.mjs';
import { PullDownMotion } from '../src/pull-down.js';
import { retractField } from '../src/retract-field.js';
import { trajectory } from '../src/trajectory.js';
const from = { x: 315.2, y: 50, width: 44, height: 44, radius: 22 };
const to = {
  x: 115.2,
  y: 50,
  width: 250,
  height: 150,
  radius: 28,
  fromRight: true,
  view: { x: 0, y: 0, width: 375.2, height: 812 },
};
function close(a, b, tol = 0.001) {
  assert(Math.abs(a - b) <= tol, a + ' vs ' + b);
}
test('eight recorded pull-downs use the 600 Hz presentation clock', () => {
  const { all, open, close } = measurements();
  assert.equal(all.count, 165);
  assert(open.mae < 1.35 && close.mae < 1.4);
  assert(all.p95 < 5.8 && all.mae < baseline().all.mae * 0.21);
});
test('pull-down edges, independent ink, early return icon and tear', () => {
  const m = new PullDownMotion();
  for (const [goal, ms] of [
    [true, 85],
    [true, 240],
    [false, 84],
    [false, 168],
    [false, 225],
    [false, 350],
  ]) {
    m.seek(goal, ms * 0.001);
    const f = m.frame(from, to);
    if (ms === 85) {
      close(f.y, 78);
      assert(f.blur > 3 && f.content < 0.3);
    }
    if (ms === 240) {
      assert(f.w > 254 && f.content > 0.95 && f.r > 29);
    }
    if (ms === 84) assert(f.content < 0.1);
    if (ms === 168) assert(f.drop > 0.99 && f.dots > 0.45 && f.source === 0);
    if (ms === 225) assert(f.tail > 0.85 && f.dots > 0.9);
    if (ms === 350) assert(!f.drop && f.y < 50);
  }
  m.step(0, 0.25);
  const f = m.frame(from, to);
  assert.equal(f.source, 1);
  close(f.x, from.x);
  close(f.w, from.width);
  close(f.r, from.radius);
});
test('opposite paths preserve exact frame on reversal and settle at any refresh rate', () => {
  const m = new PullDownMotion();
  for (const hz of [30, 60, 90, 120, 144, 240]) {
    for (const open of [true, false]) {
      for (const ms of [4, 20, 35, 80, 107, 174, 224, 250, 319, 380, 431]) {
        m.seek(open, ms / 1000);
        const before = m.frame(from, to);
        m.step(!open, 0);
        assert.deepEqual(m.frame(from, to), before);
        m.step(!open, 1e-8);
        const after = m.frame(from, to);
        for (const prop of ['x', 'y', 'w', 'h', 'r', 'source', 'zoom', 'blur', 'dots'])
          close(after[prop], before[prop], 0.002);
        for (let i = 0; i < hz; i++) {
          m.step(!open, 1 / hz);
          const f = m.frame(from, to);
          assert(f.w > 0 && f.h > 0 && f.x >= 0 && f.x + f.w <= 375.201 && f.y >= 0);
        }
        assert.equal(m.progress.x, +!open);
        assert.equal(m.progress.v, 0);
      }
    }
  }
});
test('retracting silhouette mirrors, has unit normals and retains the small lobe', () => {
  const [a, b] = [false, true].map((flip) => retractField(78, 79, 39, 2, { drop: 1, tail: 0.1, flip }));
  for (let i = 0; i < 78; i += 3)
    for (let j = 0; j < 79; j += 3) {
      const l = a(i, j),
        r = b(78 - i, j);
      close(l.d, r.d);
      close(l.nx, -r.nx);
      close(l.ny, r.ny);
      close(Math.hypot(l.nx, l.ny), 1);
    }
  assert(a(65, 10).d > a(13, 10).d + 6);
  // Walk the same row in both directions. In particular an out-of-order
  // query must be able to move back across multiple supporting lines.
  for (let y = 0.5; y < 79; y += 3) {
    const row = Array.from({ length: 78 }, (_, x) => ({ ...a(x + 0.5, y) }));
    for (let i = 77; i >= 0; i--) {
      const x = (i * 17) % 78;
      assert.deepEqual(a(x + 0.5, y), row[x]);
    }
  }
});
test('irregularly spaced channels preserve monotonicity between measured crests', () => {
  const curve = trajectory([
    [0, 0],
    [25, 1],
    [33, 1],
    [210, -0.5],
    [415, 0],
  ]);
  for (let t = -3; t <= 420; t++) {
    const [v] = curve.at(t);
    assert(v >= -0.5 && v <= 1);
    if (t < 25 || t >= 210) assert(v <= curve.at(t + 1)[0]);
    if (t >= 25 && t < 210) assert(v >= curve.at(t + 1)[0]);
  }
});
