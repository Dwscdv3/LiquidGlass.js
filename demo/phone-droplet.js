import { Droplet } from '../src/droplet.js';

// Integrate in source time even when the user seeks backwards or jumps to
// a slow-motion frame. Preserve both displacement and speed at each sample.
// We use the observed centre only, never its height.
const smoothed = [new WeakMap(), new WeakMap()];
const selectors = new WeakMap();
export function dropletCurve(points, wide) {
  return trace(points, wide, smoothed[+wide]);
}
export function selectorCurve(points) {
  return trace(points, true, selectors);
}
function trace(points, wide, curves) {
  if (curves.has(points)) return curves.get(points);
  const lens = new Droplet(wide);
  const curve = points.map(([tick, x], i) => {
    if (i) lens.move((x - points[i - 1][1]) / 3, (tick - points[i - 1][0]) / 600, true);
    return [tick, lens.x, lens.velocity];
  });
  // A seek past the final touch must let the solid selection relax.
  // Sample at the recording timebase without extending the input trace.
  if (curves === selectors && curve.length) {
    let tick = curve.at(-1)[0];
    while (lens.moving) {
      tick += 5;
      lens.move(0, 5 / 600, false);
      curve.push([tick, lens.x, lens.velocity]);
    }
  }
  curves.set(points, curve);
  return curve;
}
