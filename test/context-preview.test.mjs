import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewBounds } from '../src/context-preview.js';

test('Preview and commands share the visual viewport without overlapping, even with a long menu', () => {
  for (const [width, height] of [
    [190, 290],
    [320, 360],
    [390, 844],
    [600, 320],
    [736, 365],
    [1275, 840],
    [768, 1024],
  ]) {
    const v = { width, height, x: 32, y: 11 };
    for (const ratio of [0.25, 0.67, 1, 1.7, 5])
      for (const x of [17, width / 2, width - 65])
        for (const y of [0, height / 2, height - 48]) {
          const source = { x, y, width: 120, height: 94 };
          const { frame, menu, row } = previewBounds(source, v, 226, 430, ratio);
          for (const b of [frame, menu]) {
            assert(b.width > 0 && b.height > 0);
            assert(
              b.x >= v.x && b.y >= v.y && b.x + b.width <= width + v.x && b.y + b.height <= height + v.y
            );
          }
          assert(Math.abs(frame.width / frame.height - Math.min(2.5, Math.max(ratio, 0.56))) < 1e-6);
          if (row) assert(frame.x + frame.width < menu.x || frame.x > menu.x + menu.width);
          else assert(frame.y + frame.height < menu.y);
          if (width >= 600 && height < 400) assert(row);
          if (width < height) assert(!row);
        }
  }
});

test('Custom preview limits enlarge available artwork without shrinking the menu', () => {
  const source = { x: 960, y: 135, width: 216, height: 260 };
  const view = { x: 12, y: 16, width: 1280, height: 850 };
  const size = { previewMaxWidth: 640, previewMaxHeight: 680 };
  const layout = (v, ratio, options) => previewBounds(source, v, 320, 413, ratio, options);
  const standard = layout(view, 0.75);
  assert.equal(standard.frame.height, 490);
  assert.equal(layout(view, 1.5).frame.width, 480);
  const portrait = layout(view, 0.75, size);
  assert.equal(portrait.frame.width, 510);
  assert.equal(portrait.frame.height, 680);
  assert.equal(layout(view, 1.5, size).frame.width, 640);
  assert.equal(layout(view, 0.75, { previewMaxHeight: 680 }).frame.width, 480);
  assert.equal(layout(view, 1.5, { previewMaxWidth: 540 }).frame.width, 540);
  assert.deepEqual(layout(view, 0.75, { previewMaxWidth: NaN, previewMaxHeight: -1 }), standard);
  for (const [width, height] of [
    [1280, 850],
    [940, 625],
    [720, 350],
    [390, 840],
    [320, 520],
  ]) {
    const viewport = { ...view, width, height };
    for (const ratio of [0.3, 0.75, 1.7, 3]) {
      const before = layout(viewport, ratio);
      const { frame, menu, row } = layout(viewport, ratio, size);
      assert.equal(menu.width, before.menu.width);
      assert.equal(menu.height, before.menu.height);
      for (const b of [frame, menu]) {
        assert(b.x >= view.x && b.x + b.width <= view.x + width);
        assert(b.y >= view.y && b.y + b.height <= view.y + height);
      }
      if (row) assert(frame.x + frame.width < menu.x || menu.x + menu.width < frame.x);
      else assert(frame.y + frame.height < menu.y);
    }
  }
});
