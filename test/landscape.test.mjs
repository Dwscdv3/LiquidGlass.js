import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { reveal } from '../src/sidebar.js';
import { alertDuration, alertFrames } from '../src/dialog-motion.js';
import {
  calloutBounds,
  calloutPose,
  calloutField,
  calloutOffset,
  appear,
  disappear,
} from '../src/callout.js';
import { cornerGeometry } from '../src/contour.js';
import { menuOffset } from '../src/optics.js';

const almost = (x, y, epsilon = 0.001) => assert(Math.abs(x - y) < epsilon, x + ' != ' + y);
const view = { x: 0, y: 0, width: 812, height: 375 };
const button = { x: 55, y: 196, width: 336, height: 24 };
const bubble = calloutBounds(button, 240, 80, view, { side: 'top' });

test('alerts dissolve in place on exit and preserve an interrupted pose', () => {
  const entry = alertFrames(true),
    exit = alertFrames(false);
  for (const [i, { scale, opacity, offset }] of entry.entries()) {
    almost(offset, exit[i].offset);
    almost(scale, 1.2 - opacity * 0.2);
    almost(exit[i].opacity, 1 - opacity);
    almost(exit[i].scale, 1);
  }
  const point = entry.find((k) => k.offset === 67 / alertDuration);
  almost(point.opacity, 0.506);
  almost(point.scale, 1.1, 0.002);
  const again = alertFrames(false, point);
  almost(again[0].opacity, point.opacity);
  almost(again[0].scale, point.scale);
  assert.deepEqual(again.at(-1), { offset: 1, scale: 1, opacity: 0 });
});

test('settings reveal follows measured positions with no overshoot', () => {
  let last = 0;
  for (let time = 0; time <= reveal.duration; time++) {
    const [p] = reveal.at(time);
    assert(p >= last && p <= 1);
    last = p;
  }
  almost(reveal.at(67)[0] * 1220, 664);
  almost(reveal.at(150)[0] * 1220, 1136);
  almost(reveal.at(267)[0] * 1220, 1216);
  almost(reveal.at(300)[0], 1);
});

test('the callout uses its leading edge to open and the arrow tip to close', () => {
  assert.deepEqual(bubble, {
    x: 103,
    y: 102,
    width: 240,
    height: 80,
    maxHeight: 172,
    tip: 12,
    arrow: 120,
    up: true,
    radius: 28,
  });
  const rise = calloutPose(true, 42, bubble);
  almost(rise.scale, 0.637);
  almost(rise.dx, 0);
  almost(calloutPose(true, 42, bubble, true).dx, 87.12);
  almost(calloutPose(true, 250, bubble).scale, 1.013);
  assert.equal(calloutPose(true, appear.duration, bubble).scale, 1);
  for (let ms = 0; ms <= disappear.duration; ms++) {
    const { scale, opacity, dx, dy } = calloutPose(false, ms, bubble);
    almost(dx + 120 * scale, 120);
    almost(dy + 92 * scale, 92);
    assert(opacity <= 1 && opacity >= 0);
  }
});

test('the arrow shares the body silhouette, boundary normals and displacement', () => {
  const shape = cornerGeometry(240, 80, 28);
  const field = calloutField(bubble, shape);
  const reverse = calloutField({ ...bubble, up: false }, shape);
  almost(field(120, 92).d, 0);
  assert(field(120, 80).d > 11.9 && field(138, 81).d < 0);
  for (let x = 100; x <= 140; x += 0.5)
    for (let y = 65; y < 92; y += 0.5) {
      const a = field(x, y),
        b = reverse(x, 92 - y);
      almost(a.d, b.d);
      almost(a.nx, b.nx);
      almost(a.ny, -b.ny);
      almost(Math.hypot(a.nx, a.ny), 1);
    }
  almost(calloutOffset(0, 92), 1);
  almost(calloutOffset(19.47, 92), 0);
  almost(calloutOffset(0, 92, 19.47, 1) * 49.5, 43);
  almost(calloutOffset(0, 92, 19.47, 0) * 49.5, 36);
  for (const d of [6.5, 8, 10, 14]) almost(49.5 * calloutOffset(d, 92), 36 * menuOffset(d, 92, 19.47));
  assert(49.5 * calloutOffset(1, 92) > 36 * menuOffset(1, 92, 19.47) + 7);
  almost(menuOffset(0, 92, 19.47), 1);
  almost(menuOffset(19.47, 92, 19.47), 0);
  assert(menuOffset(10, 92, 19.47) > menuOffset(10, 92));
});
test('callouts avoid clipping their content at either side or above a small viewport', () => {
  const above = calloutBounds({ ...button, x: 740, y: 310, width: 54 }, 196, 100, view);
  assert(above.up && above.x === 606 && above.arrow > 98 && above.arrow <= 151);
  const below = calloutBounds({ ...button, x: 4, y: 12, width: 44 }, 196, 100, view);
  assert(!below.up && below.x === 10 && below.y > 34 && below.arrow >= 42);
  const small = calloutBounds({ ...button, x: 30, y: 31, width: 44 }, 110, 370, {
    ...view,
    width: 130,
    height: 90,
  });
  assert.equal(small.tip, 0);
  assert.equal(small.height, 70);
  assert(small.y >= 10 && small.y + small.height <= 80);
});

test('a second VFR frame confirms coloured inward sampling, not just a neutral overlay', async () => {
  const read = async (name) => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'));
  const { models, crests, profiles, pts } = await read('../demo/phone-color.json');
  assert.deepEqual(pts, [10293, 10544, 10945, 11096]);
  assert.equal(profiles[1][1].length, 48);
  assert(models.fitted.test.leftBlue < 0.25 * models.blur.test.leftBlue);
  assert(models.fitted.test.bottomGreen < 0.14 * models.blur.test.bottomGreen);
  for (const { left, bottom } of crests) {
    assert(left.background[2] - left.background[0] < 5);
    assert(left.crest[2] - left.crest[0] > 68);
    assert(bottom.background[1] > 200 && bottom.crest[1] < 85);
    almost(left.p50, 11.54, 0.05);
    almost(bottom.p50, 6.7, 0.12);
  }
  const neutral = await read('./phone-transfer.json');
  assert.equal(neutral.length, 4);
  for (const { fit, prediction } of neutral) {
    almost(fit.gain, 0.208, 0.001);
    assert(fit.r2 > 0.99);
    assert(prediction.top.displaced < prediction.top.stationary * 0.55);
    assert(prediction.bottom.displaced < prediction.bottom.stationary * 0.38);
  }
});
