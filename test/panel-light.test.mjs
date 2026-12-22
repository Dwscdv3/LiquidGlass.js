import {
  ContactField,
  buttonField,
  lightReach,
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
    const goal = Math.max(1.5 * before.r, (width - 30) / 0.375);
    assert.deepEqual(read(), before);
    for (const t of [16, 80, 130, 240, 299, 300, 301, 420]) {
      assert.equal(beam.advance(100 + t), t < releaseTime);
      const sample = read();
      const { width: r, fade, density } = releaseField(before.r, goal, t);
      assert.equal(sample.r, r);
      assert(Math.abs(sample.strength - before.strength * fade * density) < 1e-8);
      assert.equal(sample.spread, 0.5);
      assert.equal(sample.cx, 50);
    }
  }
});

test('small surfaces start expanding at half a CSS pixel per millisecond with an independent fade', () => {
  for (const radius of [66, 90, 180]) {
    for (const reach of [22, 54, 130, 183, 380, 1200]) {
      let width = radius;
      for (let ms = 8; ms <= releaseTime; ms += 8) {
        const field = releaseField(radius, reach, ms);
        assert(field.width - width >= 4 - 1e-6);
        if (reach <= radius) assert(Math.abs(field.width - width - 4) < 1e-6);
        assert.equal(field.fade, releaseField(radius, 1200, ms).fade);
        width = field.width;
      }
    }
  }
});

test('a quick release illuminates the far end of long fields in the first half of the fade', () => {
  for (const width of [370, 990, 2260]) {
    const box = { left: 0, top: 0, width, height: 60 };
    for (const x of [22, width / 2, width - 22]) {
      const reach = Math.max(width - x, x);
      const beam = new ContactField(x, 30, 1.375, box);
      const sample = () => buttonField(beam, 0, x / width, 0.5, width, 60);
      assert.equal(sample().r, 90);
      beam.release(0);
      beam.advance(128);
      assert(sample().r * 0.46 >= reach, 'cover the far edge at half intensity even one frame early');
      beam.advance(144);
      const { r, strength } = sample();
      assert(r > 2 * reach, 'the far edge is inside the bright half of the beam');
      assert(strength > 0.36);
      const panel = panelProfile(90, 180, 0, 144, 1, reach);
      assert(panel.at(reach) > 0.2);
      beam.advance(releaseTime);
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
    for (const t of [0, 1, 16, 40, 68, 80, 90, 120, 150, 170, 250, 299, 300]) {
      const p = panelProfile(80, 128, spread, t, 1, reach);
      const field = releaseField(80, reach, t);
      assert.equal(field.fade, 1 - (t / 300) ** 2 * (3 - 2 * (t / 300)));
      assert(p.at(0) < maximum);
      assert(p.width > radius);
      if (t === 300) assert(p.width >= reach);
      if (t >= 150 && t < 300) assert(p.at(reach) > 0.5 * p.at(0));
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
  assert.equal(releaseField(66, 52, 80).width, 106);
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
    c.move(38 + 0.71 * d, 61 + 0.71 * d, 51000);
    c.move(38, 61, 51050);
    assert.equal(c.spread(51090), 0.5);
    assert.equal(c.spread(52000), 1);
    assert.equal(buttonField(c, 1, 0.5, 0.5, 440, 64).r, 3 * d);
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
