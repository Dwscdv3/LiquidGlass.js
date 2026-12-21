import { buttonGrowth } from '../src/motion.js';

// Compare three models calibrated to the same circular target. For area,
// use the capsule itself instead of its rectangular layout box.
const disk = (d) => (Math.PI * d * d) / 4;
const capsule = (w, h) => disk(h) + (w - h) * h;
const areaGain = disk(60) - disk(44);
export function pressCandidates(w, h) {
  return {
    long: 1 + buttonGrowth(w, h),
    area: Math.sqrt(1 + areaGain / capsule(w, h)),
    short: 1 + ((16 / 44) * h) / w,
  };
}

// 116 × 44 pt blue control. Wait out the initial overshoot. Stop at
// the first frame whose fitted label centre moved by one source pixel.
// Keep the original variable timestamps and use one vote per frame.
export function heldCaption(text) {
  const frames = [];
  for (const [tick, , , sx, , dx, dy] of text) {
    if (tick < 1936 + 0.28 * 600) continue;
    if (Math.hypot(dx, dy) >= 1) break;
    frames.push([tick, 116 * (sx - 1)]);
  }
  const gains = frames.map(([, g]) => g).sort((a, b) => a - b);
  const n = gains.length;
  const errors = {};
  for (const [mode, scale] of Object.entries(pressCandidates(116, 44))) {
    const target = (scale - 1) * 116;
    errors[mode] = Math.sqrt(gains.reduce((a, g) => a + (g - target) ** 2, 0) / n);
  }
  return {
    from: frames[0][0],
    to: frames.at(-1)[0],
    count: n,
    lo: gains[0],
    hi: gains.at(-1),
    median: (gains[Math.floor((n - 1) / 2)] + gains[Math.floor(n / 2)]) / 2,
    errors,
  };
}
