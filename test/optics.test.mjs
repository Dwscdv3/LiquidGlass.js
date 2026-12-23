import test from 'node:test';
import assert from 'node:assert/strict';
import { fieldAt, bend, rim, rimSample, neutralRimLimit, selectorOffset } from '../src/optics.js';
import { cornerGeometry } from '../src/contour.js';
import { relativeCurvature } from '../demo/corner-inspector.js';
import { defaults, settings } from '../src/settings.js';
import { white4x } from '../src/white.js';
import { readFileSync } from 'node:fs';
test('the selector never folds or reflects its track, including dispersion', () => {
  for (const band of [0.84, 1, 1.16]) {
    let previous = -1;
    for (let i = 0; i <= 1024; i++) {
      const t = i / 1024;
      const sample = t - selectorOffset(t) * 0.84 * band;
      assert(sample >= 0 && sample <= t && sample > previous);
      previous = sample;
    }
  }
});
test('a continuous corner approaches zero curvature at its entry', () => {
  const circle = cornerGeometry(200, 150, 42, 0),
    shape = cornerGeometry(200, 150, 42);
  assert.equal(relativeCurvature(42, circle, 42), 1);
  assert.equal(relativeCurvature(42.001, circle, 42), 0);
  assert.equal(relativeCurvature(shape.span, shape, 42), 0);
  assert.ok(relativeCurvature(shape.span - 0.01, shape, 42) < 0.001);
  assert.ok(relativeCurvature(42 * (1 - Math.SQRT1_2), shape, 42) > 1);
});

test('flat centre, symmetric normals and correct corner', () => {
  assert.equal(fieldAt(150, 50, 300, 100, 50).d, 50);
  assert.deepEqual(fieldAt(0, 50, 300, 100, 50), { d: 0, nx: -1, ny: 0 });
  assert.deepEqual(fieldAt(300, 50, 300, 100, 50), { d: 0, nx: 1, ny: 0 });
  const corner = fieldAt(20, 10, 300, 100, 50);
  assert.equal(corner.d, 0);
  assert.equal(corner.nx, -0.6);
  assert.equal(corner.ny, -0.8);
});
test('inward refraction tapers to zero and fits the map', () => {
  let prev = 1;
  for (let i = 0; i <= 1000; i++) {
    const d = bend(i / 1000);
    assert.ok(d <= prev && d >= 0);
    prev = d;
  }
  assert.equal(bend(1.2), 0);
  assert.equal(bend(0.2, 1), 0);
});
test('rim varies with orientation and distance', () => {
  assert.ok(rim(1, 0, -1) > rim(1, 1, 0));
  assert.ok(rim(1, 0, -1) > rim(1, 0, 1));
  assert.ok(rim(18, 0, -1) < 0.001);
});
test('the neutral cutoff rounds to zero even at peak facing during a button-to-panel blend', () => {
  for (const scale of [0.75, 1, 1.375, 2]) {
    for (const aa of [0, 0.25, 0.75, 1]) {
      for (const amount of [0, 0.17, 0.5, 0.9, 1]) {
        const d = neutralRimLimit(scale, aa);
        const n = Math.SQRT1_2;
        assert.equal(Math.round(255 * rimSample(d, n, n, true, amount, 1, scale, aa)), 0);
      }
    }
  }
});
test('guard bad inputs and keep defaults immutable', () => {
  assert.throws(() => settings(defaults, { light: 'none' }), TypeError);
  assert.throws(() => settings(defaults, { peak: NaN }), TypeError);
  assert.throws(() => settings(defaults, { x: 4 }), TypeError);
  assert.equal(settings(defaults, { peak: 10 }).peak, 4);
  assert.equal(settings(defaults, { bezel: -1 }).bezel, 1);
  assert.equal(defaults.peak, 2.4);
});
test('regular preset allows explicit changes and preserves them on slider updates', () => {
  const regular = settings(defaults, { variant: 'regular', blur: 11 });
  assert.equal(regular.blur, 11);
  assert.equal(settings(regular, { shine: 0.5 }).blur, 11);
  assert.equal(settings(regular, { variant: 'clear' }).blur, defaults.blur);
});
test('embedded AVIF matches the BT.2020 PQ asset', () => {
  const signal = readFileSync(new URL('../assets/white-4x.avif', import.meta.url));
  assert.ok(signal.includes(Buffer.from('6e636c78000900100009', 'hex')));
  assert.equal(signal.toString('base64'), white4x.split(',')[1]);
});
