// Compare the union of the two glass silhouettes, including the gap.
// Coordinates in the fixture are original recording pixels (half-open).
import { readFileSync } from 'node:fs';
import { toolbarFollow } from '../src/nav-motion.js';
import { barReplay } from '../demo/phone-toolbar.js';

const data = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
export const { records, swipes, offsets, pushes } = data('./phone-toolbar.json');
const cues = data('../demo/phone-cues.json');
export const frames = records.flatMap((run) => run.samples);
export const phases = frames.map(([t]) => barReplay(t / 600, cues));

function widths(lines) {
  let width = 0;
  for (let i = 0; i < lines.length; i += 2) width += lines[i + 1] - lines[i];
  return width;
}
function difference(a, b) {
  // XOR of two unions. Duplicated boundaries toggle twice.
  return widths([...a, ...b].sort((a, b) => a - b)) / 3;
}
function summary(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mean = sorted.reduce((sum, v) => sum + v, 0) / sorted.length;
  return {
    count: values.length,
    mae: +mean.toFixed(4),
    p95: +sorted[Math.round(0.95 * (sorted.length - 1))].toFixed(4),
    max: +sorted.at(-1).toFixed(4),
  };
}
export function compareToolbar(samples) {
  if (samples.length !== frames.length) throw Error('Incomplete recording');
  let index = 0;
  const report = (rows) => ({
    bounds: summary(rows.flatMap((r) => r.bounds)),
    width: summary(rows.flatMap((r) => r.width)),
    differentCount: rows.filter((r) => r.count).map((r) => r.t),
  });
  const comparisons = records.map(({ samples: source }) =>
    source.map(([t, y0, y1, ...ref]) => {
      const [tick, top, bottom, ...observed] = samples[index++];
      if (t !== tick || observed.length !== offsets.length)
        throw Error('Invalid timestamp or scan lines');
      const mid = observed[3],
        target = ref[3];
      return {
        t,
        bounds: [mid[0] - target[0], mid.at(-1) - target.at(-1), top - y0, bottom - y1].map(
          (v) => Math.abs(v) / 3
        ),
        width: observed.map((span, i) => difference(span, ref[i])),
        count: mid.length !== target.length,
      };
    })
  );
  return { cycles: comparisons.map(report), total: report(comparisons.flat()) };
}

export function followError() {
  const byTick = new Map(frames.map(([t, , , a, b, c, mid]) => [t, widths(mid) / 3]));
  return swipes.map((positions, i) => {
    const direct = [],
      filtered = [];
    let v = 0,
      last = 0,
      at = positions[0][0];
    for (const [tick, edge] of positions) {
      if (tick > (i ? 5398 : 2789)) break;
      const x = edge / 1126;
      v = toolbarFollow(v, last, x, ((tick - at) * 1000) / 600);
      const reference = byTick.get(tick);
      direct.push(Math.abs(reference - 44 - 37.6 * x));
      filtered.push(Math.abs(reference - 44 - 37.6 * v));
      last = x;
      at = tick;
    }
    return { direct: summary(direct), filtered: summary(filtered) };
  });
}
export function pushError(positions) {
  const refs = pushes.flat();
  if (positions.length !== refs.length) throw Error('Incomplete page edges');
  return summary(
    refs.map(([t, x], i) => {
      if (positions[i][0] !== t) throw Error('Mismatched push sample');
      return Math.abs(positions[i][1] - x) / 3;
    })
  );
}
