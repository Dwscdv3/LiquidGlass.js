import { clamp, sampleField } from './optics.js';
import { mix } from './trajectory.js';

// Support distances at 11.25° intervals, measured from a closing menu's
// bounding-box centre, after dividing x and y by their half-extents.
// This short-lived shape belongs to the retraction only. A held button
// never rotates or shears, even for a diagonal drag.
const bulb = [
  1000, 1025, 1047, 1061, 1063, 1054, 1037, 1015, 1000, 1017, 1038, 1056, 1063, 1063, 1051, 1029, 1000,
  968, 933, 890, 843, 794, 783, 897, 1000, 1083, 1142, 1172, 1174, 1150, 1099, 1024,
];
const tail = [
  1000, 937, 861, 878, 911, 937, 955, 976, 1000, 1029, 1062, 1089, 1104, 1104, 1088, 1055, 1000, 944,
  869, 800, 841, 881, 923, 961, 1000, 1034, 1067, 1095, 1111, 1111, 1092, 1057,
];
export function retractField(w, h, r, power, { drop, tail: phase, flip, up }) {
  const n = bulb.length;
  const nx = new Float64Array(n),
    ny = new Float64Array(n),
    bound = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i * 2 * Math.PI) / n;
    const x = ((flip ? -1 : 1) * Math.cos(a) * 2) / w,
      y = ((up ? -1 : 1) * Math.sin(a) * 2) / h;
    const length = Math.hypot(x, y);
    nx[i] = x / length;
    ny[i] = y / length;
    bound[i] = mix(bulb[i], tail[i], phase) / 1000 / length;
  }
  // For each scanline the 32 distances are affine in x. The closest
  // supporting line only changes at a crossing on their lower envelope.
  // Build it once per row in slope order, then walk it with the raster.
  const order = Array.from(nx.keys()).sort((a, b) => nx[a] - nx[b]);
  const ids = new Uint8Array(n);
  const starts = new Float64Array(n);
  const base = new Float64Array(n);
  let row, count, cursor;
  function prepare(v) {
    row = v;
    cursor = count = 0;
    for (const i of order) {
      base[i] = bound[i] - ny[i] * v;
      let x = -Infinity;
      while (count) {
        const prev = ids[count - 1];
        const slope = nx[i] - nx[prev];
        x = slope ? (base[i] - base[prev]) / slope : base[i] < base[prev] ? -Infinity : Infinity;
        if (x > starts[count - 1]) break;
        count--;
      }
      if (x === Infinity) continue;
      ids[count] = i;
      starts[count] = count ? x : -Infinity;
      count++;
    }
  }
  const field = {};
  return (x, y) => {
    const u = x - w / 2,
      v = y - h / 2;
    if (row !== v) prepare(v);
    while (cursor && u < starts[cursor]) cursor--;
    while (cursor + 1 < count && u >= starts[cursor + 1]) cursor++;
    const j = ids[cursor],
      best = bound[j] - nx[j] * u - ny[j] * v;
    // Subdivide around the nearest supporting line. Fitting the normal as
    // well as the distance keeps both highlights and refraction continuous.
    const l = (j + n - 1) % n,
      k = (j + 1) % n;
    const dl = bound[l] - nx[l] * u - ny[l] * v - best;
    const dr = bound[k] - nx[k] * u - ny[k] * v - best;
    const delta = clamp((0.5 * (dl - dr)) / (dl + dr + 1e-9), -0.5, 0.5);
    const next = delta < 0 ? l : k;
    const sx = mix(nx[j], nx[next], Math.abs(delta)),
      sy = mix(ny[j], ny[next], Math.abs(delta));
    const dist = best - 0.25 * (dl - dr) * delta;
    sampleField(field, x, y, w, h, r, power);
    field.d = mix(field.d, dist, drop);
    const vx = mix(field.nx, sx, drop),
      vy = mix(field.ny, sy, drop);
    const norm = Math.sqrt(vx * vx + vy * vy) || 1;
    field.nx = vx / norm;
    field.ny = vy / norm;
    return field;
  };
}
