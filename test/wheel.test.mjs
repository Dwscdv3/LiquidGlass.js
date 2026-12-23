import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paintWheelRows } from '../src/selection.js';

test('wheel tilts match a full paint through fractional scrolls, jumps, reversals and motion changes', () => {
  const rows = Array.from({ length: 1000 }, () => ({ style: {} }));
  for (const reduced of [false, true, false]) {
    let previous;
    for (const center of [0, 0.3, 2, 2.99, 3, 3.01, 24.5, 27, 17.5, 999, 998.6, 500.2, 500.2, 0]) {
      paintWheelRows(rows, center, previous, reduced);
      previous = center;
      for (const [index, { style }] of rows.entries()) {
        const a = Math.max(-3, Math.min(3, index - center));
        assert.equal(style.opacity, 1 - Math.abs(a) * 0.265);
        assert.equal(
          style.transform,
          reduced
            ? 'none'
            : `perspective(320px) rotateX(${-a * 20}deg) scale(${1 - Math.abs(a) * 0.055})`
        );
      }
    }
  }
});

test('a one-row scroll touches only the swept band even in a long wheel', () => {
  const touched = new Set();
  const rows = Array.from({ length: 5000 }, (_, index) => ({
    get style() {
      touched.add(index);
      return {};
    },
  }));
  paintWheelRows(rows, 2500, 2500, false);
  assert.equal(touched.size, 0);
  paintWheelRows(rows, 2501, 2500, false);
  assert(touched.size > 0 && touched.size <= 7);
  assert([...touched].every((i) => i >= 2497 && i <= 2504));
});
