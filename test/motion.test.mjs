import { PullDownMotion } from '../src/pull-down.js';
import { pullReference } from '../test/pull-metrics.mjs';
import { heldCaption } from '../demo/scale-models.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { measureContact } from './measure-contact.mjs';
import { tapPose, noteWidth } from '../demo/contact-reference.js';
import {
  Spring,
  PressMotion,
  buttonResponse,
  buttonGrowth,
  contactTiming,
  contactPull,
  deformation,
  pullVector,
} from '../src/motion.js';
import { join } from '../src/group.js';
import { fieldAt } from '../src/optics.js';
import { defaults, settings } from '../src/settings.js';
import { selectorGeometry } from '../src/tabs.js';

function close(a, b, tol = 1e-6) {
  assert.ok(Math.abs(a - b) <= tol, a + ' ≉ ' + b);
}

test('analytical spring preserves timing at 30, 60 and 120 Hz', () => {
  for (const [frequency, damping] of [...Object.values(contactTiming), [102, 1], [18, 1]]) {
    const one = new Spring();
    one.step(1, 0.1, frequency, damping);
    for (const fps of [30, 60, 120]) {
      const s = new Spring();
      for (let i = 0; i < fps / 10; i++) s.step(1, 1 / fps, frequency, damping);
      close(s.x, one.x);
      close(s.v, one.v);
    }
  }
});

test('reference zoom changes the 16pt increment and the resting size together', () => {
  for (const t of [0.76, 0.81, 0.93, 1.09]) {
    const base = tapPose(t).matrix(noteWidth, 131 / 3);
    for (const width of [84, 131, 175.5, 308]) {
      const pose = tapPose(t, width).matrix(width, (width * 131) / 308);
      close(base[0], pose[0]);
      close(base[3], pose[3]);
    }
  }
});

test('independent foreground and contour measurements support per-axis scaling', async () => {
  const { readFile } = await import('node:fs/promises');
  const { dots, text, menu } = JSON.parse(
    await readFile(new URL('./phone-scale.json', import.meta.url), 'utf8')
  );
  assert.equal(dots.length, 17);
  const [, diameter, spacing] = dots[0];
  for (const [tick, w, dx] of dots.slice(1))
    assert(Math.abs((w / diameter) * spacing - dx) < 0.32, 'ellipsis ' + tick);
  assert.equal(menu.length, 20);
  for (const row of menu) assert.deepEqual(row.slice(1, 5), [352, 150, 1101, 599]);
  assert(menu.at(-1)[5] - menu[0][5] > 50, 'the hold illuminates the stationary menu');
  assert.equal(text.length, 35);
  const held = heldCaption(text);
  assert.deepEqual([held.from, held.to, held.count], [2106, 2347, 16]);
  assert(held.lo > 15.9 && held.hi < 16.1 && Math.abs(held.median - 16) < 0.03);
  assert(held.errors.long < 0.05 && held.errors.area > 0.8);
  close(held.errors.long, held.errors.short);
  const response = new PressMotion();
  response.touch(1);
  let prev = 1936;
  for (const [tick, , , sx] of text.slice(1)) {
    if (tick > held.to) break;
    response.step(true, (tick - prev) / 600);
    const [projected] = response.matrix(116, 44);
    assert(Math.abs(sx - projected) * 116 < 0.1, 'step response ' + tick);
    prev = tick;
  }
  for (const [tick, w, h, sx, sy] of text.slice(1)) {
    assert(348 * Math.abs(w - sx) < 1.75 && 132 * Math.abs(h - sy) < 2.5, 'capsule ' + tick);
  }
  assert(text.some(([, w, h]) => w - h > 0.07) && text.some(([, w, h]) => h - w > 0.1));
});

test('a quick press eases in, rebounds once visibly, then settles exactly', () => {
  const lift = new Spring();
  assert.ok(lift.step(1, 0.15, ...contactTiming.down) > 0.96);
  const [x, v] = [lift.x, lift.v];
  lift.step(0, 0, ...contactTiming.up);
  assert.deepEqual([lift.x, lift.v], [x, v]);
  assert.ok(lift.step(0, 0.16, ...contactTiming.up) < -0.05);
  lift.step(0, 2, ...contactTiming.up);
  assert.deepEqual([lift.x, lift.v], [0, 0]);
  const lens = new Spring();
  assert.ok(lens.step(1, 0.066, 102, 1) > 0.99);
  assert.ok(lens.step(0, 0.4, 18, 1) < 0.01);
  assert.deepEqual(selectorGeometry, { bar: 64, rest: 56, held: 78 });
});

test('a panel pull depends on displacement from contact, including inside a large sheet', () => {
  const menu = { x: 12, y: 35, width: 350, height: 240 };
  const start = { x: 130, y: 96 };
  const sheet = { x: 0, y: 0, width: 1024, height: 670 };
  const strain = contactPull(start, 190, 141, menu);
  assert.deepEqual(strain, pullVector(60, 45, 150));
  assert.deepEqual(contactPull({ x: 300, y: 286 }, 360, 331, sheet), strain);
  assert.deepEqual(contactPull(start, 130, 96, sheet), [0, 0]);
  assert.deepEqual(
    contactPull(start, 70, 51, sheet),
    strain.map((x) => -x)
  );
  // A wide zoomed control still uses its own layout units.
  const beam = { layout: { width: 250, height: 200 }, zoomX: 2, zoomY: 1.5 };
  assert.deepEqual(contactPull(start, 190, 141, sheet, beam), pullVector(30, 30, 200));
});

test('a live drag grows along one axis and brings the trailing edge back to rest', () => {
  const d = 116;
  const [pressed] = deformation(1, 0, 0, d, d);
  close(pressed * d, 139, 1);
  const [a, b, c, e, x, y] = deformation(1, ...pullVector(d * 1.2, 0, d), d, d);
  close(a * d, 155.36, 0.1);
  close(e * d, 126.56, 0.1);
  close(x, 18.13, 0.01);
  close(x - ((a - 1) * d) / 2, -1.55, 0.02);
  close(b, 0);
  close(c, 0);
  close(y, 0);
  const [w, , , h] = deformation(1, ...pullVector(0, d * 1.2, d), d, d);
  close(w, e);
  close(h, a);
});

test('button tuning attenuates only the drag strain with the same release poles', () => {
  assert.equal(buttonResponse, 0.75);
  for (const [width, height, unit] of [
    [44, 44, 1],
    [78, 78, 1.375],
    [116, 44, 1],
    [44, 116, 1],
  ]) {
    for (const [dx, dy] of [
      [0, 0],
      [93, 0],
      [-67, 59],
      [100, 100],
      [0, -125],
    ]) {
      const d = Math.min(width, height),
        args = pullVector(dx, dy, d);
      const base = new PressMotion(),
        button = new PressMotion(buttonResponse);
      for (const p of [base, button]) p.touch(unit);
      for (const pressed of [true, false])
        for (let i = 0; i < 50; i++) {
          for (const p of [base, button]) p.step(pressed, 1 / 120, ...args, { width, height });
          close(button.pressure.x, base.pressure.x);
          const [w, b, c, h] = button.matrix(width, height);
          if (dx === dy && width === height) close(w, h);
          assert.deepEqual([b, c], [0, 0]);
          // Each spring sleeps independently at < .0005 design units.
          for (let j = 0; j < 2; j++) close(button.stretch[j].x, 0.75 * base.stretch[j].x, 5e-4);
        }
    }
  }
});
test('pull travel remains increasing far outside the starting bounds with no abrupt slope change', () => {
  for (const [width, height, unit] of [
    [44, 44, 1],
    [44, 44, 0],
    [116, 44, 1],
    [44, 116, 1],
    [240, 48, 0],
  ]) {
    const D = Math.min(width, height);
    for (const angle of [0, Math.PI / 6, Math.PI / 4, Math.PI / 2, Math.PI, Math.PI * 1.25]) {
      let last = 0;
      for (const amount of [0.02, 0.1, 0.3, 0.5, 1, 1.5, 2, 3, 5, 10, 15, 25, 50, 100, 200, 500]) {
        const c = Math.cos(angle),
          s = Math.sin(angle);
        const [u, v] = pullVector(amount * D * c, amount * D * s, D);
        const live = new PressMotion(buttonResponse);
        live.touch(unit);
        live.step(true, 1, u, v, { width, height });
        const [, , , , x, y] = live.matrix(width, height);
        const distance = x * c + y * s;
        assert(distance > last, [width, height, angle, amount, distance, last].join(' '));
        last = distance;
      }
    }
  }
});

test('directional compression softens without inversion', () => {
  for (const [w, h] of [
    [92, 92],
    [76, 204],
    [204, 76],
    [1200, 60],
    [1920, 900],
  ]) {
    for (const p of [-0.12, 0, 0.5, 1, 1.16]) {
      for (let angle = 0; angle < 2 * Math.PI; angle += 0.15) {
        const [u, v] = pullVector(Math.cos(angle) * 10000, Math.sin(angle) * 10000, Math.min(w, h));
        const [a, b, c, d, x, y] = deformation(p, u, v, w, h, 1.5);
        assert.deepEqual([b, c], [0, 0]);
        assert.ok(a * d > 0.72);
        assert.ok(a > 0 && d > 0 && Number.isFinite(x + y));
        const [ar, , , dr, xr, yr] = deformation(p, -u, -v, w, h, 1.5);
        close(ar, a);
        close(dr, d);
        close(xr, -x);
        close(yr, -y);
        const [at, , , dt, xt, yt] = deformation(p, v, u, h, w, 1.5);
        close(at, d);
        close(dt, a);
        close(xt, y);
        close(yt, x);
      }
    }
  }
  assert.deepEqual(pullVector(0, 0, 100), [0, 0]);
  assert.deepEqual(deformation(1, 1, 0, 116, 116, 0), [1, 0, 0, 1, 0, 0]);
  assert.equal(settings(defaults, { motionStrength: 5 }).motionStrength, 1.5);
  assert.throws(() => settings(defaults, { motionStrength: NaN }));
});

test('the far edge converges on the unpressed boundary, even for a lifted symbol', () => {
  for (const [width, height, unit] of [
    [44, 44, 1],
    [78, 78, 1.375],
    [116, 44, 1],
    [44, 116, 1],
    [216, 104, 0],
    [1200, 60, 0],
  ]) {
    const short = Math.min(width, height);
    for (const sign of [-1, 1]) {
      let leading = 0,
        previous = Infinity;
      for (const distance of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
        const motion = new PressMotion(buttonResponse);
        const [u, v] = pullVector(sign * distance * short, 0, short);
        motion.touch(unit);
        motion.step(true, 1, u, v, { width, height });
        const [a, b, c] = motion.matrix(width, height);
        const x = motion.x.x * short * sign;
        const growth = ((a - 1) * width) / 2;
        const rear = x - growth,
          front = x + growth;
        assert.deepEqual([b, c], [0, 0]);
        if (distance >= 5)
          assert(rear >= -0.001 * short && rear < 0.015 * short, [width, distance, rear].join(','));
        assert(front > leading);
        if (distance >= 7) assert(front - leading < previous);
        previous = front - leading;
        leading = front;
      }
    }
  }
});

test('smooth union has a finite, continuous neck at the specified separation', () => {
  for (const gap of [0, 4, 12, 20, 24, 30, 42]) {
    const x = 64 + gap / 2;
    const left = fieldAt(x, 32, 64, 64, 32);
    const right = fieldAt(x - 64 - gap, 32, 64, 64, 32);
    const bridge = join(left, right, 24);
    close(bridge.d, (24 - gap) * 0.5);
    close(bridge.nx, 0);
    close(bridge.ny, 0);
    assert.ok(join(left, right, 0).d <= 0);
  }
  const a = { d: 42, nx: 0, ny: 1 },
    b = { d: 2, nx: -1, ny: 0 };
  assert.equal(join(a, b, 20), a);
  assert.equal(join(b, a, 20), a);
});

test('release and symbol flash follow the two independent video samples', () => {
  const { wwdcReturn, notes } = measureContact();
  assert.equal(wwdcReturn.after.count, 42);
  assert(wwdcReturn.after.mae < 1.6 && wwdcReturn.after.max < 6.25);
  assert(wwdcReturn.after.mae * 4 < wwdcReturn.before.mae);
  assert.equal(notes.height.count, 24);
  assert(notes.height.mae < 1.1 && notes.height.max < 4.5);
  assert(notes.symbol.mae < 7 && notes.symbol.max < 15);
  const { peak, ...shape } = notes.predictions.long;
  assert.deepEqual(shape, notes.height);
  assert(Math.abs(peak - 153) < 0.5);
  assert(Math.abs(notes.predictions.short.mae - notes.height.mae) < 0.1);
  assert(Math.abs(notes.predictions.area.mae - notes.height.mae) < 0.25);
});
test('a held stretch has no free drift, and its width can relax after pressure is gone', () => {
  for (const hz of [30, 60, 120, 144]) {
    const live = new PressMotion();
    live.touch();
    assert(live.symbol.x > 0.7 && !live.pressure.x);
    for (let i = 0; i < hz; i++) live.step(true, 1 / hz, 1);
    const held = live.matrix(72, 72);
    assert.equal(live.step(true, 0.5, 1), false);
    assert.deepEqual(live.matrix(72, 72), held);
    assert(live.symbol.x < 0.6 && live.light.x === 1);
    live.step(false, 0);
    assert.deepEqual(live.matrix(72, 72), held);
    live.step(false, 0.12);
    const [a, , , d, x] = live.matrix(72, 72);
    assert(x > 4.1 && x < 4.3 && a > d && d < 1 && live.light.x > 0.4);
    for (let i = 0; i < hz; i++) live.step(false, 1 / hz);
    assert.deepEqual(live.matrix(72, 72), [1, 0, 0, 1, 0, 0]);
    assert(live.all.every((s) => !s.v && !s.x));
  }
});
test('the press can change direction and be re-pressed without moving the contour discontinuously', () => {
  const state = new PressMotion();
  state.touch();
  for (let i = 0; i < 300; i++) {
    const active = i % 71 < 45;
    const ux = Math.cos(i * 0.21),
      uy = Math.sin(i * 0.21);
    const b = state.matrix(170, 52);
    if (active && i % 71 === 0) state.touch();
    state.step(active, 0, ux, uy);
    assert.deepEqual(state.matrix(170, 52), b);
    state.step(active, 1 / 120, ux, uy);
    const [a, c, d, f] = state.matrix(170, 52);
    assert.deepEqual([c, d], [0, 0]);
    assert(a * f > 0.75);
  }
});

test('pressing gains sixteen design units on the long axis at all library sizes', () => {
  for (const k of [1, 1.25, 1.375, 1.5]) {
    for (const [long, short] of [
      [44, 44],
      [116, 44],
      [78, 54],
      [270, 50],
      [320, 36],
      [176.25, 45.5],
      [320, 80],
      [160, 150],
    ]) {
      for (const [w, h] of [
        [long * k, short * k],
        [short * k, long * k],
      ]) {
        const p = new PressMotion(buttonResponse);
        p.touch(k);
        p.step(true, 1);
        const [a, b, c, d, tx, ty] = p.matrix(w, h);
        close(a, d);
        close(a - 1, buttonGrowth(w, h, k));
        close((a - 1) * Math.max(w, h), 16 * k);
        assert.deepEqual([b, c, tx, ty], [0, 0, 0, 0]);
      }
    }
    const diameter = Math.floor(44 * k);
    close(buttonGrowth(diameter, diameter, k) * diameter, 16 * k);
    close(buttonGrowth(28 * k, 24 * k, k), (16 * k) / diameter);
  }
});
test('the glass centre predicts glyph stretch on the phone independently of pointer mapping', async () => {
  const { readFile } = await import('node:fs/promises');
  const track = JSON.parse(await readFile(new URL('./phone-pull.json', import.meta.url), 'utf8'));
  const result = pullReference(track);
  assert.deepEqual(
    [result.all.count, result.early.count, result.late.count, result.clear.count],
    [351, 171, 180, 347]
  );
  assert.equal(track.release.length, 33);
  for (const group of [result.all, result.early, result.late, result.clear])
    assert(group.width < 0.8 && group.height < 0.55);
  assert(result.meanScale < 0.0012);
  assert(result.release.every((v) => v < 0.26));
});

test('a moving long control exchanges scale on both axes without changing mean lift', () => {
  for (const [w, h] of [
    [116, 44],
    [44, 116],
    [320, 44],
    [60, 320],
  ]) {
    for (const units of [1, 1.375]) {
      const state = new PressMotion(buttonResponse);
      state.touch(units);
      const width = w * units,
        height = h * units;
      state.step(true, 1, 0, 0, { width, height });
      for (let i = 0; i < 200; i++) {
        const dx = width * Math.cos(i * 0.036),
          dy = height * Math.sin(i * 0.036);
        state.step(true, 1 / 60, ...pullVector(dx, dy, Math.min(width, height)), { width, height });
        const [a, b, c, d] = state.matrix(width, height);
        assert.deepEqual([b, c], [0, 0]);
        close((a + d) / 2, 1 + 16 / Math.max(w, h), 1e-9);
      }
      state.step(true, 1, 1, 1, { width, height });
      const [a, , , b] = state.matrix(width, height);
      close(a, b);
      state.step(false, 2);
      assert.deepEqual(state.matrix(width, height), [1, 0, 0, 1, 0, 0]);
    }
  }
});
test('full-height menus land inside both gutters without a vertical bounce', () => {
  for (const height of [640, 766, 900, 1080, 1280])
    for (const up of [true, false]) {
      const from = { x: 780, y: up ? height - 190 : 128, width: 60, height: 60, radius: 30 };
      const to = {
        x: 388,
        y: 10,
        width: 452,
        height: height - 20,
        radius: 39,
        up,
        reveal: true,
        view: { x: 0, y: 0, width: 940, height },
      };
      const motion = new PullDownMotion();
      let last = motion.frame(from, to),
        peak = 0;
      for (let ms = 1; ms <= 470; ms++) {
        motion.step(true, 0.001);
        const frame = motion.frame(from, to);
        assert(frame.y <= last.y + 1e-6 && frame.y >= 10 - 1e-6);
        assert(frame.y + frame.h >= last.y + last.h - 1e-6 && frame.y + frame.h <= height - 10 + 1e-6);
        assert.equal(frame.zoom, 1);
        peak = Math.max(peak, frame.w);
        last = frame;
      }
      close(last.y, 10);
      close(last.h, height - 20);
      assert(peak > to.width);
    }
});
