import { Spring } from '../src/motion.js';
import { pushMotion } from '../src/nav-motion.js';
import { smooth } from '../src/trajectory.js';

// Original ticks and leading edges of the note list, in recording pixels.
// The fast swipe finishes its travel between samples. The last two knots
// are estimates. In the longer slide keep a sparse set of measured steps.
const shortPage = [
  [2749, 0],
  [2759, 89],
  [2769, 231],
  [2779, 306],
  [2789, 329],
  [2799, 582],
  [2809, 771],
  [2819, 908],
  [2829, 1003],
  [2839, 1067],
  [2859, 1126],
];
const longPage = [
  [4083, 0],
  [4234, 0],
  [4244, 61],
  [4254, 116],
  [4264, 150],
  [4294, 209],
  [4314, 239],
  [4354, 283],
  [4374, 295],
  [4424, 335],
  [4444, 346],
  [4485, 379],
  [4525, 417],
  [4545, 447],
  [4615, 526],
  [4645, 565],
  [4665, 601],
  [4695, 666],
  [4725, 716],
  [4836, 825],
  [4876, 855],
  [4906, 873],
  [4926, 893],
  [4966, 925],
  [5036, 1000],
  [5067, 1020],
  [5127, 1029],
  [5287, 1074],
  [5398, 1077],
];
const shortPull = [
  [2749, 0],
  [2759, 0.018],
  [2769, 0.071],
  [2779, 0.133],
  [2789, 0.177],
];

export function pageEntrance(seconds) {
  const slide = new Spring(0);
  slide.v = pushMotion.velocity;
  return slide.step(1, seconds, pushMotion.omega, pushMotion.damping);
}

export function sample(points, t, col = 1) {
  if (t <= points[0][0]) return points[0][col];
  if (t >= points.at(-1)[0]) return points.at(-1)[col];
  let i = 0,
    j = points.length - 1;
  while (j - i > 1) {
    const m = (i + j) >> 1;
    if (points[m][0] <= t) i = m;
    else j = m;
  }
  return (
    points[i][col] +
    ((points[j][col] - points[i][col]) * (t - points[i][0])) / (points[j][0] - points[i][0])
  );
}

export function barReplay(t, cues) {
  const tick = t * 600;
  const short = tick < 3300;
  const enter = short ? 2047 : 3564,
    start = short ? 2749 : 4083,
    back = short ? 2789 : 5398;
  const phase =
    tick < enter
      ? 'folders'
      : tick < enter + 294
        ? 'merge'
        : tick < start
          ? 'notes'
          : tick < back
            ? 'pull'
            : tick < back + 378
              ? 'split'
              : 'folders';
  if (phase === 'folders' || phase === 'notes') return { phase };
  const pull = phase === 'merge' ? 0 : sample(short ? shortPull : cues.pull, Math.min(tick, back));
  const age = phase === 'pull' ? 0 : ((tick - (phase === 'merge' ? enter : back)) * 1000) / 600;
  // Page and toolbar have different clocks. The slide leads the lift
  // slightly, and also leads the widening button during interactive back.
  const progress =
    phase === 'merge'
      ? pageEntrance((tick - (short ? 2042.6 : 3562)) / 600)
      : short
        ? 1 - sample(shortPage, tick) / 1126
        : phase === 'pull'
          ? 1 - sample(longPage, tick) / 1126
          : (1 - 1077 / 1126) * (1 - smooth(0, 207, age));
  return { phase, pull, age, progress };
}

// Fit the position of the light to background patches away from the
// commands. A screen recording doesn't include touch coordinates.
const lightTrack = [
  [8.795, 320, 87],
  [8.91, 312, 96],
  [9.03, 290, 107],
  [9.18, 262, 149],
  [9.26, 255, 170],
  [9.41, 253, 195],
  [9.71, 231, 219],
  [10.1, 155, 220],
  [10.4, 116, 216],
  [10.8, 102, 221],
  [11.2, 87, 190],
  [11.51, 70, 150],
  [11.8, 65, 123],
  [12.21, 69, 90],
  [12.56, 78, 124],
  [12.81, 83, 165],
  [13.21, 93, 216],
  [13.6, 141, 223],
  [13.76, 144, 227],
];

export function menuSpot(t) {
  return {
    x: sample(lightTrack, t),
    y: sample(lightTrack, t, 2),
    spread: smooth(9.055, 9.325, t),
    release: Math.max(0, (t - 13.805) * 1000),
    level: smooth(8.78, 8.887, t),
  };
}
