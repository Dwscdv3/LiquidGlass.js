import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseAppearance } from '../src/adaptation.js';
import { contained, zoomAround, photoCommit } from '../src/photos.js';

test('Small regular surfaces have hysteresis, the large-area material keeps a stable theme', () => {
  const sample = (luminance) => Array.from({ length: 5 }, () => ({ luminance, busy: false }));
  assert.deepEqual(chooseAppearance(sample(0.2), 'light', 'light', true), { tone: 'dark', busy: false });
  assert.deepEqual(chooseAppearance(sample(0.85), 'dark', 'dark', true), { tone: 'light', busy: false });
  assert.deepEqual(chooseAppearance(sample(0.53), 'light', 'dark', true), { tone: 'dark', busy: false });
  assert.deepEqual(chooseAppearance(sample(0.49), 'dark', 'light', true), {
    tone: 'light',
    busy: false,
  });
  assert.deepEqual(chooseAppearance(sample(0.2), 'light', 'light', false), {
    tone: 'light',
    busy: true,
  });
  const mixed = sample(0.8);
  mixed[2].luminance = 0.13;
  assert.deepEqual(chooseAppearance(mixed, 'light', 'dark', true), { tone: 'light', busy: true });
  assert.deepEqual(chooseAppearance([{ busy: true }, { busy: true }], 'dark', undefined, true), {
    tone: 'dark',
    busy: true,
  });
});
test('Photo swipes accept recent flicks and respect direction changes on release', () => {
  for (const dir of [-1, 1]) {
    assert.equal(photoCommit(dir * 14, 390, dir * 2, false), false);
    assert.equal(photoCommit(dir * 55, 390, 0, false), false);
    assert.equal(photoCommit(dir * 55, 390, dir * 0.9, false), true);
    assert.equal(photoCommit(dir * 100, 390, -dir * 0.8, false), false);
    assert.equal(photoCommit(dir * 170, 840, 0, true), true);
    assert.equal(photoCommit(dir * 170, 840, -dir * 1.1, true), false);
  }
});
test('Pinch anchor is stable. Panning cannot leave an edge floating inside the viewport.', () => {
  const frame = contained(320, 440, 960, 1320);
  assert.deepEqual(frame, { x: 0, y: 0, w: 320, h: 440 });
  const initial = { x: 0, y: 0, zoom: 1 };
  const scaled = zoomAround(initial, 2, 34, 72, frame);
  assert.deepEqual(scaled, { x: -34, y: -72, zoom: 2 });
  assert.deepEqual(zoomAround(scaled, 1, 34, 72, frame), initial);
  assert.deepEqual(zoomAround({ x: 501, y: -700, zoom: 2 }, 2, 0, 0, frame), {
    x: 160,
    y: -220,
    zoom: 2,
  });
  const landscape = contained(400, 820, 3200, 1600);
  assert.deepEqual(landscape, { x: 0, y: 310, w: 400, h: 200 });
  assert.deepEqual(zoomAround(initial, 2, 100, 150, landscape), { x: -100, y: 0, zoom: 2 });
});
