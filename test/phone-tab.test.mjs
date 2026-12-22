import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Droplet } from '../src/droplet.js';
import { tabNeck } from '../src/tab-material.js';
import { TabFlex } from '../src/tab-flex.js';
import { dropletCurve } from '../demo/phone-droplet.js';

const data = JSON.parse(await readFile(new URL('../demo/phone-tab.json', import.meta.url), 'utf8'));
test('the navigation capture contains strictly ordered display and lens times', () => {
  const { frames, selector, peak, duration } = data;
  assert.equal(frames.length, 1173);
  assert.equal(selector.length, 684);
  assert.equal(duration, 13721);
  assert.equal(peak[0], 12436);
  const ticks = new Set(frames.map((f) => f[0]));
  for (const series of [frames, selector]) {
    let last = -1;
    for (const [t, ...q] of series) {
      assert(Number.isInteger(t) && t > last && ticks.has(t));
      assert(q.every(Number.isFinite));
      last = t;
    }
  }
  const maximum = Math.max(...frames.map((row) => row[1]));
  assert(Math.abs(maximum - peak[1]) < 0.01);
});
test('tab spring predicts heights in both parts of the long swipe using only centre changes', () => {
  const { selector } = data;
  const trace = dropletCurve(
    selector.map(([t, x]) => [t, x]),
    true
  );
  const lens = new Droplet(true, 1.68);
  const err = selector.map(([t, x, top, bottom], i) => {
    lens.reset(trace[i][1], trace[i][2]);
    const h = bottom - top + 1;
    return [(221 * (1 - lens.strain) - h) ** 2, (219 - h) ** 2];
  });
  for (const subset of [err.slice(3, 430), err.slice(430, -1)]) {
    const rms = (k) => Math.sqrt(subset.reduce((a, row) => a + row[k], 0) / subset.length);
    assert(rms(0) < 2.35 && rms(0) < rms(1), [rms(0), rms(1)].join('/'));
  }
});
test('the search join mirrors correctly and releases without a residual seam', () => {
  for (const unit of [1, 1.25, 1.375, 1.5])
    for (const ratio of [4.25, 8, 15]) {
      const h = 64 * unit,
        w = h * ratio;
      const tabs = { bar: true, hasSearch: true, rtl: false };
      const flex = new TabFlex(tabs);
      flex.resize(w, h);
      assert.equal(tabNeck(w, unit, flex.matrix), null);
      flex.state.pressure.reset(1);
      const hold = tabNeck(w, unit, flex.matrix);
      assert(hold.half > 6 * unit && hold.half < 8 * unit);
      tabs.rtl = true;
      const rtl = tabNeck(w, unit, flex.matrix, true);
      assert.equal(rtl.path, hold.path);
      assert(Math.abs(rtl.matrix[4] + hold.matrix[4] - w) < 1e-5);
      flex.state.reset();
      assert.equal(tabNeck(w, unit, flex.matrix, true), null);
    }
});
