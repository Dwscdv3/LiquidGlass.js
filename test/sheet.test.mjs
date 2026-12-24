import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { PanelOptics, SheetGesture } from '../src/panel.js';

test('moving sheets reuse both maps across reversals and keep the live SVG extent', (t) => {
  // Run the real rasterizer and its bounded cache. Give every PNG encode
  // a distinct identity so regenerating an equivalent image fails the test.
  let encodes = 0;
  const canvas = {
    getContext: () => ({
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData() {},
    }),
    toDataURL: () => 'image-' + ++encodes,
  };
  globalThis.CSS = { supports: () => true };
  globalThis.document = { createElement: () => canvas };
  globalThis.devicePixelRatio = 1.5;
  if (!globalThis.navigator) {
    globalThis.navigator = { userAgent: 'Chromium/1' };
    t.after(() => delete globalThis.navigator);
  }
  t.after(() => {
    delete globalThis.CSS;
    delete globalThis.document;
    delete globalThis.devicePixelRatio;
  });
  let extent, vector, mask, radius;
  const field = (lens, image, amount, blur, saturation, w, h) => {
    assert.deepEqual([w, h], extent);
    vector = image;
  };
  field.resize = (w, h) => (extent = [w, h]);
  field.pane = { style: {} };
  const panel = Object.assign(Object.create(PanelOptics.prototype), {
    host: { dataset: { theme: 'dark' } },
    sheet: true,
    sampling: { limit: () => 0.4 },
    field,
    set(name, value) {
      if (name === '--lg-panel-mask') mask = value;
      if (name === '--lg-panel-radius') radius = parseFloat(value);
    },
  });
  const draw = (height, moving = true) => {
    panel.moving = moving;
    panel.prepare(754, height, 1.375);
    assert.deepEqual(extent, [754, height]);
    return [vector, mask];
  };
  // An idle preparation may fail under memory pressure. Showing the same
  // geometry must still install both maps once a canvas is available.
  const getContext = canvas.getContext;
  canvas.getContext = () => null;
  assert.throws(() => draw(527), /2D canvas/);
  canvas.getContext = getContext;
  const lower = draw(527);
  assert.ok(vector && mask);
  assert.deepEqual(draw(588), lower);
  const upper = draw(589);
  assert.notDeepEqual(upper, lower);
  assert.deepEqual(draw(588), lower);
  assert.deepEqual(draw(650), upper);
  assert.equal(encodes, 4);

  // Settled detents require exact geometry.
  assert.notDeepEqual(draw(558, false), lower);
  const settled = draw(558, false);
  panel.sampling.limit = () => Infinity;
  const sharp = draw(558, false);
  assert.notEqual(sharp[0], settled[0]);
  assert.equal(sharp[1], settled[1]);
  assert.equal(encodes, 7);
  assert.deepEqual(draw(558), lower);
  panel.sampling.limit = () => 0.4;
  assert.deepEqual(draw(558, false), settled);
  assert.equal(encodes, 7);
  assert.notDeepEqual(draw(546, false), draw(547, false));
  // In a short landscape viewport two adjacent heights in the same
  // band can have different corners. Exercise the early return as well
  // as revisiting the same height after a longer drag.
  const short = draw(115);
  assert.equal(radius, 115 / 3);
  const taller = draw(145);
  assert.notDeepEqual(taller, short);
  assert.equal(radius, 145 / 3);
  draw(350);
  assert.deepEqual(draw(145), taller);
  assert.deepEqual(draw(115), short);
});

test('a large sheet releases the wheel listener until the next medium detent', () => {
  const host = Object.assign(new EventTarget(), { dataset: { detent: 'medium' } });
  const changes = [];
  const sheet = Object.assign(Object.create(SheetGesture.prototype), {
    host,
    wheel() {},
    grip: { setAttribute: (key, value) => changes.push([key, value]) },
  });
  for (const detent of ['medium', 'medium', 'large', 'large', 'medium']) {
    host.dataset.detent = detent;
    sheet.syncDetent();
    assert.equal(getEventListeners(host, 'wheel').length, Number(detent === 'medium'));
  }
  assert.deepEqual(
    changes,
    ['false', 'true', 'false'].map((v) => ['aria-expanded', v])
  );
});
