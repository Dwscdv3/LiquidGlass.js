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

test('Centered commands prefer the right or bottom until the pointer runs out of space', () => {
  const source = { x: 956, y: 566, width: 164, height: 104 };
  const cx = source.x + source.width / 2;
  const cy = source.y + source.height / 2;
  for (const row of [true, false]) {
    // Both source coordinates are in the second half, with exactly one menu
    // of space left on the preferred side of the relevant axis.
    const view = { x: row ? 32 : 640, y: 12, width: row ? 1280 : 640, height: 880 };
    const layout = (point, previewAlign) =>
      previewBounds(source, view, 260, 260, 1.8, { previewAlign }, point);
    const atLimit = { x: cx, y: cy };
    const beyond = { x: cx + 1, y: cy + 1 };
    const legacy = layout();
    assert.deepEqual(layout(atLimit, 'auto'), legacy);
    assert.deepEqual(layout(beyond), legacy);
    if (row) assert(legacy.menu.x < legacy.frame.x);
    else assert(legacy.menu.y > legacy.frame.y);
    const forward = layout(atLimit, 'center');
    const reverse = layout(beyond, 'center');
    assert.deepEqual(layout(null, 'center'), forward); // Keyboard, no pointer.
    for (const { frame, menu, start, row: horizontal } of [forward, reverse]) {
      assert.equal(horizontal, row);
      assert.equal(start.x + start.width / 2, cx);
      assert.equal(start.y + start.height / 2, cy);
      assert.equal(start.radius, 14);
      assert.equal(menu.width, 260);
      assert.equal(menu.height, 260);
      if (row) assert.equal(menu.y + menu.height / 2, frame.y + frame.height / 2);
      else assert.equal(menu.x + menu.width / 2, frame.x + frame.width / 2);
    }
    const axis = row ? 'x' : 'y';
    assert(forward.menu[axis] > forward.frame[axis]);
    assert(reverse.menu[axis] < reverse.frame[axis]);
  }
});

test('Centered preview and long menu move together at every viewport edge without changing size', () => {
  const size = { previewMaxWidth: 640, previewMaxHeight: 680 };
  for (const [width, height] of [
    [190, 290],
    [610, 310],
    [768, 1024],
    [1440, 930],
  ]) {
    const view = { x: 37, y: 19, width, height };
    for (const ratio of [0.25, 0.75, 1.7, 5])
      for (const x of [view.x, view.x + width - 1])
        for (const y of [view.y, view.y + height - 1]) {
          const source = { x: x - 32, y: y - 24, width: 84, height: 64 };
          const original = previewBounds(source, view, 320, 450, ratio, size);
          const options = { ...size, previewAlign: 'center' };
          const layout = previewBounds(source, view, 320, 450, ratio, options, { x, y });
          const { frame, menu, row, start } = layout;
          assert.equal(row, original.row);
          assert.equal(start.x + start.width / 2, source.x + source.width / 2);
          assert.equal(start.y + start.height / 2, source.y + source.height / 2);
          for (const [box, before] of [
            [frame, original.frame],
            [menu, original.menu],
          ]) {
            assert.equal(box.width, before.width);
            assert.equal(box.height, before.height);
            assert(box.x >= view.x && box.x + box.width <= view.x + width);
            assert(box.y >= view.y && box.y + box.height <= view.y + height);
          }
          if (row) {
            assert(Math.abs(frame.y + frame.height / 2 - menu.y - menu.height / 2) < 1e-6);
            assert(x === view.x ? frame.x + frame.width < menu.x : menu.x + menu.width < frame.x);
          } else {
            assert(Math.abs(frame.x + frame.width / 2 - menu.x - menu.width / 2) < 1e-6);
            assert(y === view.y ? frame.y + frame.height < menu.y : menu.y + menu.height < frame.y);
          }
        }
  }
});
