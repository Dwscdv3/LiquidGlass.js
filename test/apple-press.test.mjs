import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applePress, appleErrors } from './apple-press.mjs';
test('long-edge growth best predicts eight short glass taps at three onset windows', () => {
  assert.deepEqual(
    applePress.map((c) => c.frames),
    [323, 347]
  );
  for (const c of applePress) {
    assert.equal(c.taps.length, 4);
    assert(c.icons.every((d) => Math.abs(d - 80) < 1));
    assert(c.width > 74 && c.width < 77 && c.height > 32 && c.height < 36);
    assert(c.references >= 18 && c.edgeResidual < 1);
    for (const tap of c.taps) {
      assert(
        tap[0][1] <= 1.003 && tap[1][1] > 1.003 && tap.at(-1)[1] === Math.max(...tap.map((r) => r[1]))
      );
    }
  }
  for (const ticks of [20, 30, 40]) {
    const e = appleErrors(ticks);
    assert.equal(e.taps, 8);
    // Two taps omit a 1/60 s frame. Never pad the reference sequence.
    assert(
      e.frames === (2 + ticks / 10) * e.taps - 2 &&
        e.long < 0.55 &&
        e.long < 0.7 * Math.min(e.area, e.short),
      JSON.stringify(e)
    );
  }
});
