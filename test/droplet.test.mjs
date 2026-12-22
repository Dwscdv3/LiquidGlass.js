import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Droplet, SliderPull, SwitchTint, sliderFill } from '../src/droplet.js';
import { dropletRay, selectorScale } from '../src/droplet-optics.js';
import { fieldAt, paintMaps } from '../src/optics.js';
import { dropletCurve, selectorCurve } from '../demo/phone-droplet.js';

const data = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const cues = data('../demo/phone-cues.json');
const tracks = data('./phone-tracks.json');

test('colour and motion fields can omit an unused rim without changing the displacement', () => {
  for (const kind of ['slider', 'switch', 'tab', 'segment']) {
    const w = 135,
      h = 61;
    const vector = () => new Uint8ClampedArray(w * h * 4);
    const base = vector(),
      mask = vector(),
      single = vector();
    const style = { ray: dropletRay(kind, w, h, 0, true).ray, droplet: true };
    for (const [target, rim] of [
      [base, mask],
      [single, null],
    ]) {
      paintMaps(target, rim, w, h, w, h, h / 2, h / 2, true, 2, null, style);
    }
    assert(mask.some((a) => a > 0));
    assert.deepEqual(single, base);
  }
});

test('a passing lens leaves FPS labels at size and magnifies the lifted tab glyphs', () => {
  for (const w of [55, 133, 371]) {
    for (const level of [0, 0.35, 1]) {
      const core = 1 + 0.155 * level;
      assert.equal(selectorScale(0, w, level), core);
      let last = core;
      for (let p = 0; p <= 120; p++) {
        const x = (p * w) / 200;
        const value = selectorScale(x, w, level);
        assert(value <= last && value >= 1);
        assert.equal(value, selectorScale(-x, w, level));
        if (p >= 100) assert.equal(value, 1);
        assert.equal(selectorScale(x, w, level, true), 1);
        last = value;
      }
    }
  }
  assert(Math.abs(78 * selectorScale(0, 349, 1) - 90) < 0.5);
});

test('selector cap rays follow measured inverse offsets as a glyph crosses the edge', () => {
  // Source pixels, measured from the inner side of the moving silhouette.
  // 11-33-29, 30/60 FPS and 17-53-25, App Store navigation.
  for (const [kind, r, samples] of [
    [
      'segment',
      66,
      [
        [2, 21.5],
        [5, 18.5],
        [8, 15],
        [12, 11],
        [16, 7.5],
        [20, 4],
        [24, 2],
        [30, 0],
      ],
    ],
    [
      'tab',
      111,
      [
        [3, 31],
        [5, 26],
        [10, 19],
        [16, 12],
        [22, 7],
        [28, 3],
        [34, 0],
        [37, 0],
      ],
    ],
  ]) {
    const { ray, amount } = dropletRay(kind, 4 * r, 2 * r, 1, true);
    let error = 0;
    for (const [d, shift] of samples) {
      const out = {};
      ray(out, 4 * r - d, r, d, 1, 0);
      const px = (out.dx * amount) / 127.5;
      assert.equal(Math.abs(out.dy), 0);
      assert(Math.abs(px - shift) < 1.5, kind + ' at ' + d);
      error += (px - shift) ** 2;
    }
    assert(Math.sqrt(error / samples.length) < 0.75);
  }
});

test('a lifted lens brings the top and bottom of the rail inward equally', () => {
  // Width of the inner band, measured between the transitions on the
  // source frames. The extra thin outer reflection is not part of it.
  for (const [kind, h, track, inner] of [
    ['tab', 221, 196, 174],
    ['segment', 132, 93, 76],
  ]) {
    const w = 3 * h,
      r = h / 2;
    for (const moving of [false, true]) {
      const { ray, amount } = dropletRay(kind, w, h, 1, moving, track / h);
      const sample = (x, y) => {
        const { d, nx, ny } = fieldAt(x, y, w, h, r);
        const out = {};
        ray(out, x, y, d, nx, ny);
        return [x - (amount * out.dx) / 127.5, y - (amount * out.dy) / 127.5];
      };
      for (const sign of [-1, 1]) {
        for (const x of [w / 2, w / 3, w * 0.65]) {
          const [sx, sy] = sample(x, r + (sign * inner) / 2);
          assert.equal(sx, x);
          assert(Math.abs(sy - r - (sign * track) / 2) < 0.45, kind + ' at ' + sy);
        }
      }
      if (moving || kind !== 'tab') continue;
      for (let angle = -Math.PI / 2; angle <= Math.PI / 2; angle += 0.04) {
        const x = w - r + (Math.cos(angle) * inner) / 2;
        const y = r + (Math.sin(angle) * inner) / 2;
        const [sx, sy] = sample(x, y);
        assert(Math.abs(Math.hypot(sx - w + r, sy - r) - track / 2) < 0.45);
      }
    }
  }
});

test('slider tint follows the centre then advances smoothly to either focus', () => {
  for (const travel of [36, 200, 700]) {
    const cap = 11;
    const tip = (t) => sliderFill(t, travel, cap) * (travel + 2 * cap) - cap;
    assert.equal(tip(0), -cap);
    assert.equal(tip(0.5), travel / 2);
    assert.equal(tip(1), travel + cap);
    if (travel > 132) assert(Math.abs(tip(0.25) - travel / 4) < 1e-6);
    assert(tip(0.01) - tip(0) > tip(0.5) - tip(0.49));
    for (let i = 1; i <= 100; i++) {
      const t = i / 100;
      assert(tip(t) > tip((i - 1) / 100));
      assert(Math.abs(tip(t) + tip(1 - t) - travel) < 1e-6);
    }
  }
});

test('slider keeps the initial pull on a zero-delta frame and follows a rapid reversal', () => {
  let matrix;
  const record = ([{ transform }]) => (matrix = transform.slice(7, -1).split(',').map(Number));
  const shell = {
    offsetWidth: 260,
    offsetHeight: 60,
    getBoundingClientRect: () => ({ width: 260, left: 0, right: 260 }),
    animate(frames) {
      record(frames);
      return { pause() {}, cancel() {}, effect: { setKeyframes: record } };
    },
  };
  const pull = new SliderPull();
  pull.start(130, shell, 210, 0.5, 1);
  pull.move(440);
  assert(pull.step(true, 0));
  pull.step(true, 1 / 30);
  assert(matrix[0] > 1 && matrix[4] > 0);
  pull.move(-180);
  for (let i = 0; i < 30; i++) {
    pull.step(true, 1 / 240);
    assert(matrix[0] >= 1, 'the rail must not contract before changing ends');
  }
  assert(matrix[4] < 0);
  for (let i = 0; i < 90; i++) pull.step(false, 1 / 60);
  assert.equal(pull.animation, null);
});

test('slider shoulders disperse laterally without pinching the coloured track', () => {
  for (const channel of [0, 1, 2]) {
    const { ray } = dropletRay('slider', 62, 40, channel);
    for (const y of [17, 20, 23]) {
      for (let x = 1; x < 62; x++) {
        const { d, nx, ny } = fieldAt(x, y, 62, 40, 20);
        const out = {};
        ray(out, x, y, d, nx, ny);
        if (y === 20 || (x >= 9 && x <= 53)) assert(Math.abs(out.dy) < 1e-6);
        if (y !== 20 && (x === 2 || x === 60)) assert(out.dy * Math.sign(y - 20) > 5);
        if (x === 31) assert(Math.abs(out.dx) < 1e-6);
        if (x === 2 || x === 60) assert(out.dx * Math.sign(x - 31) > 32);
      }
    }
  }
});

test('slider ends fan out in the colour of the track, tapering to its original height', () => {
  // Width at the midpoint of the luma step in 187 frames of 11-33-29,
  // aligned on the dark rim. All dimensions here are in source pixels.
  const profile = [
    [4, 35.8],
    [5, 35.9],
    [6, 29.3],
    [7, 26.2],
    [9, 22.9],
    [12, 20.3],
    [16, 18.6],
    [20, 17.9],
  ];
  for (const side of [-1, 1]) {
    for (const [depth, width] of profile) {
      const x = side < 0 ? depth : 170 - depth;
      const sizes = [0, 1, 2].map((channel) => {
        const { ray, amount } = dropletRay('slider', 170, 110, channel);
        // Find the two ends of the image of a horizontal 18 px band.
        for (let offset = 0; offset <= 26; offset += 0.05) {
          const y = 55 + offset;
          const { d, nx, ny } = fieldAt(x, y, 170, 110, 55);
          const out = {};
          ray(out, x, y, d, nx, ny);
          if (d < 0 || offset - (out.dy * amount) / 127.5 >= 9) return 2 * offset;
        }
        assert.fail('The track reached the top or bottom of the droplet');
      });
      assert(Math.abs(sizes[1] - width) < 2.6, JSON.stringify({ x, sizes, width }));
      assert(sizes[0] <= sizes[1] && sizes[1] <= sizes[2]);
      if (depth <= 7) assert(sizes[0] > 23 && sizes[2] - sizes[0] > 2);
    }
  }
});

for (const name of ['segment', 'slider']) {
  test(name + ' reproduces delayed stretching and recoil from centre positions alone', () => {
    const positions = cues[name];
    const wide = name === 'segment';
    const curve = dropletCurve(positions, wide);
    assert.equal(curve, dropletCurve(positions, wide));
    assert.equal(curve.length, tracks[name].length);
    const lens = new Droplet(wide);
    const segment = name === 'segment';
    const nominal = segment ? 132 : 111;
    let err = 0,
      old = 0,
      count = 0;
    for (const [i, [tick, cx, observed]] of tracks[name].entries()) {
      assert.equal(tick, curve[i][0]);
      assert.equal(cx, positions[i][1]);
      if (tick - curve[0][0] <= 150 || curve.at(-1)[0] - tick <= 102) continue;
      const [t0, x0] = positions[i - 1],
        [t1, x1] = positions[i + 1];
      const v = (Math.abs(x1 - x0) * 200) / (t1 - t0);
      const fast = segment ? 1 - 0.0432 * Math.tanh(v / 860) : 1 / (1 + 0.065 * Math.tanh(v / 880));
      lens.reset(curve[i][1], curve[i][2]);
      err += (nominal * (1 - lens.strain) - observed) ** 2;
      old += (nominal * fast - observed) ** 2;
      count++;
    }
    const rms = Math.sqrt(err / count),
      baseline = Math.sqrt(old / count);
    console.log(name, count, 'raw px RMSE', baseline.toFixed(3), '->', rms.toFixed(3));
    assert(count > 160 && rms < 4 && rms < baseline * 0.7);
    const [peak, back] = segment ? [15531, 15661] : [18270, 18410];
    assert(curve.find(([tick]) => tick === peak)[1] > 0.1);
    assert(curve.find(([tick]) => tick === back)[1] < -0.07);
  });
}

test('signed displacement is rate independent, bounded and recovers when dropped', () => {
  for (const rate of [30, 60, 120]) {
    const a = new Droplet(),
      b = new Droplet();
    for (let i = 0; i < rate / 10; i++) {
      a.move((130 / rate) * 10, 1 / rate, true);
      b.move((-130 / rate) * 10, 1 / rate, true);
    }
    assert(Math.abs(a.strain + b.strain) < 1e-8);
    const c = new Droplet();
    c.move(130, 0.1, true);
    assert(Math.abs(a.strain - c.strain) < 1e-8);
    const peak = a.strain;
    a.move(0, 0.05, true);
    assert(a.strain > peak);
    a.move(100000, 0.02, true);
    assert(Math.abs(a.strain) <= 0.1221);
    a.move(0, 2, false);
    assert(!a.moving);
  }
});

test('fast sweeps turn around smoothly instead of dwelling at the stretch limit', () => {
  for (const [wide, gain] of [
    [true, 1.68],
    [true, 1],
    [false, 1],
  ]) {
    for (const rate of [60, 120, 240]) {
      const sweep = (distance) => {
        const body = new Droplet(wide, gain);
        const replay = new Droplet(wide, gain);
        const frames = [];
        for (let i = 0; i < rate; i++) {
          body.move(i < rate / 20 ? (distance * 20) / rate : 0, 1 / rate, true);
          replay.reset(body.x, body.velocity);
          assert.equal(replay.strain, body.strain);
          frames.push(body.strain);
        }
        const high = Math.max(...frames);
        const low = Math.min(...frames);
        const dwell = (peak) => frames.filter((x) => x / peak >= 0.99).length / rate;
        assert(dwell(high) <= 0.05 && dwell(low) <= 0.06);
        assert(low > -0.122 && high < 0.122);
        return high;
      };
      const fast = sweep(320);
      assert(fast > 0.09 && fast > sweep(160) + 0.004);
    }
  }
});

test('the solid selector inherits signed strain and velocity across refresh rates', () => {
  for (const rate of [30, 60, 120]) {
    for (const direction of [-1, 1]) {
      const body = new Droplet(true);
      const advance = (frames, dx, held) => {
        for (let i = 0; i < frames; i++) body.move((direction * dx) / frames, 1 / rate, held);
        return body.strain * direction;
      };
      const lifted = advance(rate / 10, 130, true);
      // A release while stretching still moves away from equilibrium.
      assert(advance(1, 0, false) > lifted);
      const compression = advance(rate / 5 - 1, 0, false);
      const recovery = advance(rate / 5, 0, false);
      assert(compression < -0.025 && compression > -0.04);
      assert(recovery > 0.004 && recovery < 0.012);
      assert(advance(rate, 0, false) === 0);
      assert(!body.moving);
      assert(advance(rate, 0, true) === 0);
      assert(advance(rate, 0, false) === 0);
    }
  }
});
test('seeking past a selector gesture plays out its inertia without modifying source samples', () => {
  const points = [
    [0, 20],
    [60, 410],
  ];
  const recorded = dropletCurve(points, true);
  const curve = selectorCurve(points);
  assert.deepEqual(curve.slice(0, 2), recorded);
  assert(curve.some(([t, x]) => t > 60 && x < 0));
  assert.equal(curve.at(-1)[1], 0);
  assert.equal(selectorCurve(points), curve);
  assert.equal(dropletCurve(points, true).length, 2);
  assert.deepEqual(points, [
    [0, 20],
    [60, 410],
  ]);
  assert.deepEqual(
    selectorCurve([
      [0, 5],
      [20, 5],
    ]),
    [
      [0, 0, 0],
      [20, 0, 0],
    ]
  );
});

test('switch colour latches only at endpoints and the pulse decays with no pointer changes', () => {
  for (const start of [0, 1]) {
    const tint = new SwitchTint(start);
    for (const x of [0.01, 0.45, 0.5, 0.91, 0.98]) {
      tint.preview(x);
      tint.advance(0.02);
      assert.equal(tint.x, start);
      assert.equal(tint.pulse, 0);
    }
    tint.preview(1 - start);
    tint.advance(0.025);
    assert(tint.x > 0 && tint.x < 1 && tint.pulse > 0.6);
    tint.preview(0.5);
    tint.advance(0.5);
    assert.equal(tint.x, 1 - start);
    assert.equal(tint.pulse, 0);
    assert(!tint.moving);
  }
});
