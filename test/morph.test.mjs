import { PullDownMotion } from '../src/pull-down.js';
import { retractField } from '../src/retract-field.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { menuTiming, MenuMotion, menuBounds, morphFrame } from '../src/morph.js';
import { fieldAt } from '../src/optics.js';
import { cornerGeometry } from '../src/contour.js';
import { Spring } from '../src/motion.js';
import { referenceFrames, menuErrors, previousFrames } from './menu-reference.mjs';
import { sourceRect, menuRect, sampleMenu } from '../demo/menu-reference.js';
test('continuous corners retain the radius intercept, circle and straight side normals', () => {
  const w = 230,
    h = 197,
    r = 39;
  assert.deepEqual(cornerGeometry(71, 71, 99), { span: 35.5, power: 2 });
  assert.deepEqual(cornerGeometry(224, 71, 99), { span: 35.5, power: 2 });
  assert.deepEqual(cornerGeometry(w, h, r, 0), { span: r, power: 2 });
  for (let k = 0; k <= 1; k += 0.1) {
    const { span, power } = cornerGeometry(w, h, r, k);
    const xy = r * (1 - Math.SQRT1_2),
      d = fieldAt(xy, xy, w, h, span, power);
    assert(Math.abs(d.d) < 1e-7 && Math.abs(d.nx + Math.SQRT1_2) < 1e-7 && Math.abs(d.ny - d.nx) < 1e-7);
    for (let n = 1; n < 45; n++) {
      const a = (n * Math.PI) / 180;
      const sx = span * (1 - Math.sin(a) ** (2 / power)),
        sy = span * (1 - Math.cos(a) ** (2 / power));
      const p = fieldAt(sx, sy, w, h, span, power);
      assert(Math.abs(p.d) < 1e-6);
      assert(Math.abs(Math.hypot(p.nx, p.ny) - 1) < 1e-6);
      assert(
        Math.abs(fieldAt(sx + p.nx * 0.002, sy + p.ny * 0.002, w, h, span, power).d + 0.002) < 1e-6
      );
    }
  }
  const { span, power } = cornerGeometry(w, h, r);
  const shoulder = fieldAt(span - 0.1, 0, w, h, span, power);
  assert(Math.abs(shoulder.nx / 0.1) < 1e-5);
});
test('width, lifted edge, label origin and row pitch follow 19 presentation times', () => {
  const m = new MenuMotion();
  const predicted = referenceFrames.flat().map(([time]) => {
    sampleMenu(m, time);
    const f = m.frame(sourceRect, menuRect);
    const mid = f.y + f.h / 2 + f.inkY;
    return [
      f.x,
      f.y,
      f.x + f.w,
      f.y + f.h,
      mid - 20.5 * f.zoom,
      mid + 20.5 * f.zoom,
      f.x + f.w / 2 + f.inkX - 27 * f.zoom,
    ];
  });
  const stats = menuErrors(predicted);
  const old = menuErrors(previousFrames);
  assert.equal(stats.outline.count, 76);
  assert(stats.outline.mae < 1.8 && stats.outline.max < 6, JSON.stringify(stats));
  assert(stats.rows.mae < 1.4 && stats.rows.max < 3.5, JSON.stringify(stats));
  assert(stats.labels.mae < 2 && stats.labels.max < 4, JSON.stringify(stats));
  assert(stats.outline.mae * 3 < old.outline.mae && stats.rows.mae * 4 < old.rows.mae);
});
test('each spring survives a reversal and the lift mirrors for all four menu corners', () => {
  const m = new MenuMotion();
  const mirror = (r) => ({ ...r, x: 320 - r.x - r.width, y: 360 - r.y - r.height });
  const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-6, x + ' vs ' + y);
  for (const goal of [1, 0, 1, 0]) {
    for (let n = 0; n < 10; n++) {
      const old = m.frame(sourceRect, menuRect);
      m.step(goal, 0);
      assert.deepEqual(m.frame(sourceRect, menuRect), old);
      m.step(goal, 1 / 120);
      const a = m.frame(sourceRect, menuRect),
        b = m.frame(mirror(sourceRect), mirror(menuRect));
      near(a.x + b.x + a.w, 320);
      near(a.y + b.y + a.h, 360);
      near(a.inkX, -b.inkX);
      near(a.inkY, -b.inkY);
      near(a.zoom, b.zoom);
    }
  }
  for (const t of [0.22, 0.29, 0.4, 0.5, 1]) {
    m.seek(false, t);
    assert.deepEqual(m.frame(sourceRect, menuRect), morphFrame(sourceRect, menuRect, 0));
  }
});
test('a retargeted menu has no jump at the reversal, even with velocity', () => {
  const from = { x: 20, y: 350, width: 50, height: 50, radius: 25 },
    to = { x: 16, y: 196, width: 186, height: 208, radius: 37 };
  const p = new Spring();
  p.step(1, 0.055, ...menuTiming.open);
  const pose = morphFrame(from, to, p.x);
  p.step(0, 0, ...menuTiming.close);
  assert.deepEqual(morphFrame(from, to, p.x), pose);
  for (let i = 0; i < 240; i++) {
    p.step(0, 1 / 120, ...menuTiming.close);
    const f = morphFrame(from, to, p.x);
    assert(f.r <= Math.min(f.w, f.h) * 0.5 && f.content <= 1 && f.content >= 0);
  }
  assert.equal(p.x, 0);
  assert.equal(morphFrame(from, to, 0).source, 1);
  assert.equal(morphFrame(from, to, 1).content, 1);
});
test('prefer-start measures available space on each axis before flipping', () => {
  const view = { x: 35, y: 15, width: 1024, height: 720 };
  const bounds = (width, height) =>
    menuBounds({ x: 660, y: 420, width: 44, height: 44 }, width, height, view, {
      align: 'prefer-start',
    });
  assert.equal(bounds(280, 230).fromRight, false);
  assert.equal(bounds(280, 230).up, false);
  assert.equal(bounds(420, 230).fromRight, true);
  assert.equal(bounds(420, 230).up, false);
  assert.equal(bounds(280, 390).fromRight, false);
  assert.equal(bounds(280, 390).up, true);
  assert.equal(bounds(420, 390).fromRight, true);
  assert.equal(bounds(420, 390).up, true);
});
test('bounds follow the visual viewport on each edge', () => {
  for (const width of [164, 300, 768]) {
    const view = { x: 14, y: 49, width, height: 320 };
    for (const y of [56, 181, 318]) {
      for (const x of [16, 145, width - 36]) {
        const from = { x, y, width: 44, height: 44, radius: 22 };
        const b = menuBounds(from, 219, 195, view);
        b.radius = 35;
        const trajectory = new MenuMotion();
        for (let i = 0; i < 60; i++) {
          trajectory.step(true, 1 / 120);
          const f = trajectory.frame(from, b);
          assert(f.x >= Math.min(from.x, view.x) && f.y >= Math.min(from.y, view.y));
          assert(f.x + f.w <= Math.max(from.x + 44, view.x + view.width) + 1e-6);
          assert(f.y + f.h <= Math.max(from.y + 44, view.y + view.height) + 1e-6);
        }
        assert(
          b.x >= 24 &&
            b.y >= 59 &&
            b.x + b.width <= view.x + view.width - 10 &&
            b.y + b.height <= view.y + view.height - 10
        );
      }
    }
  }
});
test('floating context and attached form reveals share geometry and retain live type at 1:1', () => {
  const motion = new PullDownMotion();
  const from = { x: 15, y: 400, width: 44, height: 44, radius: 22 };
  const menu = { x: 22, y: 90, width: 360, height: 301, radius: 33, up: true };
  for (const opening of [true, false]) {
    for (let ms = 0; ms <= 650; ms += 5) {
      motion.seek(opening, ms / 1000);
      const a = motion.frame(from, menu),
        b = motion.frame(from, { ...menu, reveal: true });
      for (const k of ['x', 'y', 'w', 'h', 'r', 'content', 'blur', 'warp']) assert.equal(b[k], a[k]);
      assert.deepEqual([b.zoom, b.dots, b.drop, b.linger], [1, 0, 0, 0]);
      assert(Math.abs(b.surface + b.source - 1) < 1e-6);
      const c = motion.frame(from, { ...menu, reveal: true, attached: true });
      assert.equal(c.zoom, 1);
      for (const k of ['x', 'y', 'w', 'h', 'r', 'surface', 'source', 'linger', 'drop', 'iconLight'])
        assert.equal(c[k], a[k]);
      if (!opening && ms >= 160 && ms <= 250) {
        assert.equal(c.surface, 1);
        assert(c.iconLight > 0 && c.drop > 0);
      }
    }
  }
});

test('the return lobe follows the opening direction on both axes', () => {
  const motion = new PullDownMotion();
  motion.seek(false, 0.18);
  const from = { x: 200, y: 400, width: 60, height: 60, radius: 30 };
  const to = { x: 180, y: 398, width: 260, height: 210, radius: 38, attached: true };
  const start = motion.frame(from, to);
  const above = motion.frame(from, { ...to, y: 252, up: true });
  assert.equal(above.iconY, -start.iconY);
  assert(Math.abs(above.y + above.h - (from.y + from.height) - (from.y - start.y)) < 1e-8);
  const w = 78,
    h = 106;
  const field = (pose) => retractField(w, h, 39, 2, pose);
  const a = field(start);
  const b = field(above);
  const c = field({ ...above, flip: !above.flip });
  for (let y = 0.5; y < h; y += 7)
    for (let x = 0.5; x < w; x += 6) {
      const expected = a(x, y);
      const vertical = b(x, h - y);
      const reverse = c(w - x, h - y);
      for (const [sample, sign] of [
        [vertical, 1],
        [reverse, -1],
      ]) {
        assert(Math.abs(expected.d - sample.d) < 1e-6);
        assert(Math.abs(expected.nx - sign * sample.nx) < 1e-6);
        assert(Math.abs(expected.ny + sample.ny) < 1e-6);
      }
    }
});
