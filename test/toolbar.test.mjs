import test from 'node:test';
import assert from 'node:assert/strict';
import { join, neckProfile } from '../src/fusion.js';
import { pushMotion, toolbarFollow } from '../src/nav-motion.js';
import { toolbarPose, toolbarRects, toolbarSpacing } from '../src/toolbar-motion.js';
import { frames, offsets, phases, pushes, swipes, followError, pushError } from './toolbar-metrics.mjs';
import { pageEntrance } from '../demo/phone-toolbar.js';

test('Measured toolbar follow is insensitive to subdivisions of a linear swipe', () => {
  const fine = (n, time, from, to, initial) => {
    let v = initial;
    for (let i = 0; i < n; i++)
      v = toolbarFollow(v, from + (to - from) * (i / n), from + (to - from) * ((i + 1) / n), time / n);
    return v;
  };
  for (const [a, b] of [
    [0, 0.92],
    [0.85, 0.01],
    [0.2, 0.2],
    [1, 1],
  ]) {
    const one = toolbarFollow(0.22, a, b, 115);
    assert(one >= 0 && one <= 1);
    for (const n of [2, 7, 10, 32]) assert(Math.abs(one - fine(n, 115, a, b, 0.22)) < 1e-10);
  }
  assert.equal(toolbarFollow(0.17, 0, 0.9, 0), 0.17);
  const report = followError();
  assert.deepEqual(
    report.map((s) => s.filtered.count),
    [5, 116]
  );
  for (const { direct, filtered } of report)
    assert(filtered.mae < direct.mae * 0.3 && filtered.max < 0.8);
});

test('Two page pushes share a monotone critical response independent of the toolbar', () => {
  assert.equal(pushMotion.damping, 1);
  assert.equal(pageEntrance(0), 0);
  let last = 0;
  for (let i = 0; i <= 800; i++) {
    const u = pageEntrance(i * 0.001);
    assert(u >= last && u <= 1);
    last = u;
  }
  assert.equal(last, 1);
  const result = pushError(
    pushes.flatMap((samples, i) =>
      samples.map(([t]) => [t, 1126 * (1 - pageEntrance((t - (i ? 3562 : 2042.6)) / 600))])
    )
  );
  assert.equal(result.count, 43);
  assert(result.mae < 0.12 && result.max < 0.4);
});
test('Toolbar silhouette readings preserve separate lobes and the measured tear', () => {
  assert.equal(frames.length, 260);
  assert.equal(phases.length, frames.length);
  assert.deepEqual(offsets, [-58, -40, -20, 0, 20, 40, 58]);
  let previous = -1;
  for (const [t, y0, y1, ...rows] of frames) {
    assert(t > previous && y1 > y0 && y1 < 310 && y0 >= 118);
    previous = t;
    assert.equal(rows.length, 7);
    for (const r of rows) {
      assert(r.length > 0 && r.length % 2 === 0);
      for (const [i, v] of r.entries())
        assert(Number.isInteger(v) && v >= 664 && v <= 1118 && (!i || v > r[i - 1]));
    }
  }
  for (const [tick, n] of [
    [2087, 2],
    [2097, 1],
    [3010, 1],
    [3020, 2],
    [5598, 1],
    [5608, 2],
  ]) {
    assert.equal(frames.find((r) => r[0] === tick)[6].length / 2, n);
  }
  assert.deepEqual(
    swipes.map((a) => a.length),
    [9, 116]
  );
});
test('After a long swipe the secondary label is revealed by a shallow ellipse, without shear', () => {
  const many = [
      { w: 44, h: 44, inset: 78 },
      { w: 66, h: 44, inset: 0 },
    ],
    one = [{ w: 44, h: 44, inset: 0 }];
  const split = toolbarPose('split', 283, 1);
  const [left] = toolbarRects(split, many, one);
  assert.equal(left.w, 46.4);
  assert(Math.abs(left.h * left.scaleY - 27.5) < 0.001);
  for (const k of [0, 0.1, 0.177, 0.4, 0.85, 1]) {
    for (const mode of ['merge', 'split']) {
      let prev;
      for (let t = 0; t <= 630; t++) {
        const p = toolbarPose(mode, t, k);
        const [first, main] = toolbarRects(p, many, one);
        assert(first.scaleY > 0 && Number.isFinite(first.scaleY));
        assert(first.w >= 0 && main.w >= 42 && main.h > 40 && toolbarSpacing(mode, t, k) > 0);
        if (prev !== undefined) assert(Math.abs(main.inset - prev) < 0.5);
        prev = main.inset;
      }
    }
  }
});

test('The highlight normal accounts for the taper of the neck', () => {
  function at(x, y) {
    const n = neckProfile(y, 22, 7);
    const disc = (cx) => {
      const r = Math.hypot(x - cx, y);
      return { d: 22 - r, nx: (x - cx) / r, ny: y / r };
    };
    return join(disc(-24), disc(24), n.width, {}, n.slope);
  }
  const h = 0.00001;
  for (const x of [-3, 0, 2])
    for (const y of [-18, -9, 0, 7, 10, 18]) {
      const a = at(x, y);
      assert(Math.abs(a.nx + (at(x + h, y).d - at(x - h, y).d) / (2 * h)) < 1e-6);
      assert(Math.abs(a.ny + (at(x, y + h).d - at(x, y - h).d) / (2 * h)) < 1e-6);
    }
  assert.equal(at(0, 0).d, 1.5);
  assert.equal(neckProfile(22, 22, 7).width, 0);
  assert.equal(neckProfile(22, 22, 7).slope, 0);
});
