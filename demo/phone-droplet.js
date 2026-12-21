import { Droplet } from '../src/droplet.js';

// Integrate in source time even when the user seeks backwards or jumps to
// a slow-motion frame. We use the observed centre only, never its height.
const smoothed = [new WeakMap(), new WeakMap()];
export function dropletCurve(points, wide) {
  const curves = smoothed[+wide];
  if (curves.has(points)) return curves.get(points);
  const lens = new Droplet(wide);
  const curve = points.map(([tick, x], i) => {
    if (i) lens.move((x - points[i - 1][1]) / 3, (tick - points[i - 1][0]) / 600, true);
    return [tick, lens.x];
  });
  curves.set(points, curve);
  return curve;
}
