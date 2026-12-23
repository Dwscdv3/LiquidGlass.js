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
  let extent, vector, mask;
  const field = (lens, image, amount, blur, saturation, w, h) => {
    assert.deepEqual([w, h], extent);
    vector = image;
  };
  field.resize = (w, h) => (extent = [w, h]);
  field.pane = { style: {} };
  const panel = Object.assign(Object.create(PanelOptics.prototype), {
    host: { dataset: { theme: 'dark' } },
    sheet: true,
    field,
    set(name, value) {
      if (name === '--lg-panel-mask') mask = value;
    },
  });
  const draw = (height, moving = true) => {
    panel.moving = moving;
    panel.prepare(754, height, 1.375);
    assert.deepEqual(extent, [754, height]);
    return [vector, mask];
  };
  const lower = draw(527);
  assert.deepEqual(draw(588), lower);
  const upper = draw(589);
  assert.notDeepEqual(upper, lower);
  assert.deepEqual(draw(588), lower);
  assert.deepEqual(draw(650), upper);
  assert.equal(encodes, 4);

  // Settled detents require full-resolution maps. Keep the first actual
  // height in a short band where the corners can depend on the height.
  assert.notDeepEqual(draw(558, false), lower);
  assert.notDeepEqual(draw(546, false), draw(547, false));
  const short = draw(115);
  draw(350);
  assert.notDeepEqual(draw(145), short);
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
