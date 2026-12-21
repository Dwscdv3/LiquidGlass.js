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
