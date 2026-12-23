import {
  ContactField,
  buttonField,
  controlRelease,
  lightReach,
  pressWash,
  materialMask,
  radial,
  releaseField,
  releaseTime,
} from '../src/contact-field.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localPosition } from '../src/contact-light.js';
import { panelProfile } from '../src/panel-light.js';
import { rimMetrics } from '../src/metrics.js';
import { rim, rimSample } from '../src/optics.js';

test('panel light uses absolute CSS lengths and a lower, wider moving core', () => {
  const down = panelProfile(80, 128, 0);
  const drag = panelProfile(80, 128, 1);
  assert.equal(down.width, 80);
  assert.equal(drag.width, 128);
  assert.equal(down.at(0), 1);
  assert.equal(drag.at(0), 0.59);
  assert.equal(down.inkGain(0), 3.4);
  assert.equal(drag.inkGain(0), 1.7);
  assert(drag.inkGain(200) > down.inkGain(200));
  assert.equal(drag.inkGain(4.2 * drag.width), 0);
  assert.equal(panelProfile(80, 128, 1, releaseTime, 1, 320).inkGain(0), 0);
  assert(down.at(50) > drag.at(50));
  assert(drag.at(200) > down.at(200) * 2);
  for (const d of [0, 35, 80, 125, 205, 475]) {
    assert.equal(panelProfile(48, 82, 0.5, 90).at(d), panelProfile(96, 164, 0.5, 90).at(d * 2));
  }
});
test('buttons share the release clock with panels without rewinding a spread in progress', () => {
  for (const width of [60, 200, 1012]) {
    const box = { left: 20, top: 30, width, height: 60 };
    const beam = new ContactField(50, 60, 1.375, box);
    const read = () => buttonField(beam, beam.mix, 30 / width, 0.5, width, 60);
    beam.move(110, 60, 10);
    beam.advance(100);
    const before = read();
    beam.release(100);
    assert.deepEqual(read(), before);
    for (const t of [16, 80, 130, 240, 299, 300, 301, 420]) {
      assert.equal(beam.advance(100 + t), t < releaseTime);
      const sample = read();
      const { width: r, fade, density } = controlRelease(before.r, t, beam.mix);
      assert.equal(sample.r, r);
      assert(Math.abs(sample.strength - before.strength * fade * density) < 1e-8);
      assert.equal(sample.spread, 0.5);
      assert.equal(sample.cx, 50);
    }
  }
});

test('contact falloff stays within one alpha step and preserves its measured half-width', () => {
  const original = [1, 0.96, 0.83, 0.64, 0.44, 0.25, 0.11, 0.032, 0];
  for (const power of [0.13, 0.52, 1]) {
    for (const floor of [false, true]) {
      const gradient = radial('circle at center', power, floor);
      const stops = Array.from(gradient.matchAll(/\/ ([.\d]+)\)( \d+%)?/g));
      assert.equal(stops.length, 8);
      assert.equal(stops[2][2], ' 25%');
      assert.equal(stops[3][2], ' 50%');
      const samples = stops.map((s) => +s[1]);
      const half = samples[2] * 0.15 + samples[3] * 0.85;
      assert(Math.abs(half - (floor ? 1 - power / 2 : power / 2)) <= 0.000051);
      samples.splice(3, 0, (samples[2] + samples[3]) / 2);
      for (const [i, value] of original.entries()) {
        const target = floor ? 1 - power * value : power * value;
        assert(Math.abs(samples[i] - target) < 1 / 255);
      }
    }
  }
});

test('a held button lifts the backing without changing the local field or flashing on a tap', () => {
  const box = { left: 0, top: 0, width: 440, height: 60 };
  const beam = new ContactField(80, 30, 1.375, box);
  const field = buttonField(beam, 0, 0.18, 0.5, 440, 60);
  const local = field.mask;
  assert.equal(pressWash(beam, 1, true), 0);
  beam.direct = true;
  for (const dark of [true, false]) {
    const held = pressWash(beam, 1, dark);
    assert(held > 0.03 && held < 0.06);
    assert.equal(pressWash(beam, 0.5, dark), held / 2);
    assert(materialMask(field, held, 0.27).startsWith(local + ','));
    assert.equal(field.mask, local);
  }
  beam.release(400, 0.65);
  const start = pressWash(beam, 0.65, true);
  beam.advance(475);
  assert.equal(pressWash(beam, beam.light, true), start / 2);
  beam.advance(550);
  assert.equal(pressWash(beam, beam.light, true), 0);
  assert(buttonField(beam, 0, 0.18, 0.5, 440, 60).strength > 0);
  const tap = new ContactField(80, 30, 1.375, box);
  tap.direct = true;
  tap.release(100, 0);
  tap.advance(164);
  assert(tap.light > 0);
  assert.equal(pressWash(tap, tap.light, true), 0);
});

test('half-bright contours travel together even when the mask profiles differ', () => {
  let previous = 0;
  for (let ms = 0; ms <= releaseTime; ms++) {
    const glass = controlRelease(180, ms);
    const rail = panelProfile(90, 180, 0, ms, 1, 900, true);
    const travel = (glass.width - 180) * 0.4625;
    const half = 90 * 1.09 * Math.sqrt(2 * Math.LN2) + travel;
    assert(Math.abs(rail.at(half) - rail.strength / 2) < 1e-6);
    if (ms) assert(travel - previous >= 0.3 - 1e-6);
    if (ms === 80) assert(travel > 50 && travel < 60);
    previous = travel;
    assert(Math.abs(panelProfile(90, 180, 0, ms, 1, 55).width - 90 - 0.1 * ms) < 1e-6);
  }
});

test('small glass expands more slowly without stalling as larger surfaces ease out', () => {
  for (const radius of [66, 90, 180]) {
    for (const reach of [22, 54, 130, 183, 380, 1200]) {
      let width = radius;
      for (let ms = 8; ms <= releaseTime; ms += 8) {
        const field = releaseField(radius, reach, ms);
        assert(field.width - width >= 0.8 - 1e-6);
        if (reach <= radius) assert(Math.abs(field.width - width - 0.8) < 1e-6);
        assert.equal(field.fade, releaseField(radius, 1200, ms).fade);
        width = field.width;
      }
    }
  }
  const progress = (ms) => (releaseField(90, 950, ms).width - 90) / (950 - 90);
  assert(progress(16) > 0.04 && progress(16) < 0.08);
  assert(progress(80) > 0.32 && progress(80) < 0.4);
  assert(progress(144) < 0.74);
  assert.equal(progress(releaseTime), 1);
});

test('the release stays continuous and gives a same-frame tap a softer pulse than a hold', () => {
  for (const level of [0, 0.32, 0.8, 1]) {
    const beam = new ContactField(0, 0, 1.375);
    beam.release(400, level);
    assert.equal(beam.light, level);
    assert.equal(beam.flash, 1);
    let peak = 0,
      previous = Infinity;
    for (let ms = 0; ms <= releaseTime; ms += 4) {
      beam.advance(400 + ms);
      const { fade, density } = releaseField(90, 135, beam.elapsed);
      const strength = beam.light * fade * density;
      peak = Math.max(peak, strength);
      if (ms === 0) assert.equal(strength, level);
      if (level >= 0.8 || ms >= 80) assert(strength < previous);
      if (ms === 80) {
        assert(strength < 0.6);
        if (level === 0) assert(strength > 0.39 && strength < 0.46);
      }
      assert(beam.flash >= beam.light && beam.flash <= 1);
      previous = strength;
    }
    assert.equal(previous, 0);
    if (level < 0.4) assert(peak > 0.44 && peak < 0.55);
    else assert.equal(peak, level);
  }
});

test('lifting mid-press on a wide field does not dim and then re-light the centre', () => {
  const box = { left: 0, top: 0, width: 1880, height: 60 };
  for (const level of [0.08, 0.28, 0.49, 0.68]) {
    const beam = new ContactField(85, 30, 1.375, box);
    beam.release(0, level);
    let previous = level,
      fading = false;
    for (let ms = 8; ms <= releaseTime; ms += 8) {
      beam.advance(ms);
      const field = buttonField(beam, 0, 85 / box.width, 0.5, box.width, box.height);
      const strength = beam.light * field.strength;
      if (strength < previous) fading = true;
      if (fading) assert(strength <= previous, 'second peak after releasing at ' + level);
      assert(strength < 0.7);
      previous = strength;
    }
  }
});

test('a long control releases at the same pace as a round button, even at the edge', () => {
  for (const width of [60, 370, 990, 2260]) {
    const box = { left: 0, top: 0, width, height: 60 };
    for (const x of [22, width / 2, width - 22]) {
      const beam = new ContactField(x, 30, 1.375, box);
      beam.direct = true;
      const sample = () => buttonField(beam, 0, x / width, 0.5, width, 60);
      assert.equal(sample().r, 180);
      beam.release(0);
      for (const ms of [8, 80, 144, 192, 260, releaseTime]) {
        beam.advance(ms);
        const { r, strength } = sample();
        const expected = controlRelease(180, ms);
        assert.equal(r, expected.width);
        assert.equal(strength, expected.fade * expected.density);
        if (width >= 990) assert(r < Math.max(width - x, x));
      }
      assert.equal(sample().strength, 0);
    }
  }
});

test('light expands and fades together across the whole outline without a ring', () => {
  for (const spread of [0, 0.35, 1]) {
    const reach = lightReach(380, 510, 31, 51, 42, 3.1);
    assert(reach > 555 && reach < Math.hypot(349, 459));
    let radius = -1,
      maximum = Infinity;
    for (const t of [0, 1, 16, 40, 68, 80, 90, 120, 150, 170, 192, 250, 299, 300]) {
      const p = panelProfile(80, 128, spread, t, 1, reach);
      if (t === 80) {
        const { fade } = releaseField(80, reach, t, spread);
        if (spread === 0) assert(fade > 0.58 && fade < 0.62);
        if (spread === 1) assert(fade > 0.7 && fade < 0.74);
      }
      assert(p.at(0) < maximum);
      assert(p.width > radius);
      if (t === 300) assert(p.width >= reach);
      if (t >= 192 && t < 300) assert(p.at(reach) > 0.5 * p.at(0));
      for (let d = 1; d < reach; d++) assert(p.at(d) <= p.at(d - 1));
      radius = p.width;
      maximum = p.at(0);
      assert.equal(p.at(p.width * 4.2), 0);
    }
    for (const t of [releaseTime, 620])
      for (const d of [0, 100, 220, 280])
        assert.equal(panelProfile(80, 128, spread, t, 1, reach).at(d), 0);
  }
  assert.equal(lightReach(100, 100, 50, 50, 50), 50);
  assert.equal(lightReach(120, 40, 20, 20, 20), 100);
  assert.equal(releaseField(66, 52, 80).width, 74);
  assert.equal(releaseTime, 300);
});

test('a beam latches by displacement, not elapsed time or accumulated travel', () => {
  for (const unit of [1, 1.25, 1.375, 1.5]) {
    const d = Math.floor(44 * unit);
    const start = () => new ContactField(38, 61, unit, { left: 0, top: 0, width: 440, height: 64 });
    const c = start();
    for (let i = 0; i < 200; i++) c.move(38 + (i % 2 ? 1 : -1) * (d - 0.01), 61, i * 100);
    assert.equal(c.spread(50000), 0);
    assert.equal(buttonField(c, 0, 0.95, 0.5, 440, 64).r, d * 1.5);
    c.direct = true;
    assert.equal(buttonField(c, 0, 0.95, 0.5, 440, 64).r, 3 * d);
    c.move(38 + 0.71 * d, 61 + 0.71 * d, 51000);
    c.move(38, 61, 51050);
    assert.equal(c.spread(51090), 0.5);
    assert.equal(c.spread(52000), 1);
    assert.equal(buttonField(c, 1, 0.5, 0.5, 440, 64).r, 6 * d);
    const next = start();
    assert.equal(next.spread(53000), 0);
    next.move(38, 61, 54000, [{ clientX: 38 + d, clientY: 61 }]);
    assert.equal(next.spread(54300), 1);
    assert.equal(next.spread(54000, true), 1);
  }
});

test('ancestor scale preserves a common spatial light on the material and the glyph', () => {
  for (const [sx, sy] of [
    [0.75, 0.75],
    [1, 1],
    [1.4, 0.8],
  ]) {
    const layout = { width: 320, height: 44 };
    const box = { left: 12, top: 24, width: layout.width * sx, height: layout.height * sy };
    const x = box.left + 40 * sx,
      y = box.top + 22 * sy;
    const c = new ContactField(x, y, 1, box, layout);
    const f = buttonField(c, 0, 0.125, 0.5, 320, 44, [1.05, 0, 0, 1.05, 0, 0]);
    assert(Math.abs(f.cx - x) < 0.001 && Math.abs(f.cy - y) < 0.001);
    const plane = {
      style: { width: '320px', height: '44px' },
      getBoundingClientRect: () => ({
        left: box.left - 8 * sx,
        top: box.top - 1.1 * sy,
        width: 336 * sx,
        height: 46.2 * sy,
      }),
    };
    assert.equal(localPosition(f, plane), f.surface);
    c.move(x + 43 * sx, y, 30);
    assert.equal(c.spread(260), 0);
    c.move(x, y + 44.1 * sy, 310);
    assert.equal(c.spread(510), 1);
  }
});

test('low-density glints retain a shoulder without changing the 3x reference', () => {
  const n = Math.SQRT1_2;
  const { rimAA, rimScale } = rimMetrics(1, 3);
  assert.equal(rimAA, 0);
  assert.equal(rimScale, 1);
  for (const width of [1, 1.25, 1.375, 1.5]) {
    assert.equal(rimMetrics(width, 2).rimScale, width);
    assert.equal(rimMetrics(width, 1).rimAA, 1);
  }
  for (const panel of [true, false]) {
    for (let d = 0; d < 5; d += 1 / 6) {
      assert.equal(rimSample(d, n, n, true, panel, 1, rimScale, rimAA), rim(d, n, n, true, panel));
      assert.equal(rimSample(d, n, n, true, panel, 0, 1.375, 1), 0);
    }
    assert(rimSample(1.3, n, n, true, panel, 1, 1.375, 1) > rim(1.3, n, n, true, panel) * 3);
    assert(rimSample(4, n, n, true, panel, 1, 1.375, 1) < 0.0001);
  }
});
