import { capsuleOffset } from '../src/button-pull.js';
import { accentPose } from '../demo/phone-button.js';

const rms = (rows, fn) => Math.sqrt(rows.reduce((s, p) => s + fn(p) ** 2, 0) / rows.length);
const max = (rows, fn) => Math.max(...rows.map((p) => Math.abs(fn(p))));
const round = (x) => +x.toFixed(6);

// Given just the position of the outer glass, predict the independent
// glyph pose. Source pixels at 3x. Never use the ink size as input.
export function pullReference({ rows, release }) {
  const pose = rows.map(([tick, w, h, sx, sy, dx, dy, gx, gy, residual]) => {
    const [, , s] = capsuleOffset(gx, gy, 348, 132);
    const gain = (s * 132) / 348;
    return { tick, w, h, sx, sy, dx, dy, gx, gy, residual, a: 132 / 116 + gain, b: 132 / 116 - gain };
  });
  const accuracy = (set) => ({
    count: set.length,
    width: round(rms(set, (p) => (p.a - p.sx) * 348)),
    height: round(rms(set, (p) => (p.b - p.sy) * 132)),
  });
  const releaseError = release.map(([t, a, b, x, y]) => {
    const [sx, , , sy, u, v] = accentPose(t).matrix(116, 44);
    return [(sx - a) * 348, (sy - b) * 132, Math.hypot(u * 3 - x, v * 3 - y)];
  });
  return {
    all: accuracy(pose),
    early: accuracy(pose.filter((p) => p.tick < 4300)),
    late: accuracy(pose.filter((p) => p.tick >= 4300)),
    clear: accuracy(pose.filter((p) => p.residual <= 0.08)),
    meanScale: round(rms(pose, (p) => (p.sx + p.sy) / 2 - 132 / 116)),
    release: [0, 1, 2].map((k) => round(rms(releaseError, (e) => e[k]))),
  };
}

// Normalized measured DOM boxes. Compare width and height in original
// video pixels, and also check that the real text run and SVG transform
// identically to the glass across the entire trajectory.
export function projectedPull(reference, poses) {
  const ink = [...reference.rows.map(([t, , , sx, sy]) => [t, sx, sy]), ...reference.release];
  const errors = poses.map(([t, w, h, a, b, ix, iy], i) => {
    const [tick, sx, sy] = ink[i];
    if (tick !== t) throw Error('Wrong pull timestamp ' + t);
    return [
      (a - sx) * 348,
      (b - sy) * 132,
      Math.max(Math.abs(w - a), Math.abs(h - b), Math.abs(ix - w), Math.abs(iy - h)),
    ];
  });
  const drag = errors.slice(0, reference.rows.length),
    up = errors.slice(drag.length);
  const size = (set) => [round(rms(set, (e) => e[0])), round(rms(set, (e) => e[1]))];
  return {
    count: poses.length,
    drag: size(drag),
    release: size(up),
    maxScale: round(max(errors, (e) => e[2])),
  };
}
