// Apple's .buttonStyle(.glass) "Toggle" clips are short taps. Infer
// onset, never an unobserved plateau, using the same press spring as
// the library. Geometry comes from the two 80 pt icons 40 pt apart.
import { readFileSync } from 'node:fs';
import { pressCandidates } from '../demo/scale-models.js';
import { contactTiming, Spring } from '../src/motion.js';

const clips = JSON.parse(readFileSync(new URL('./apple-press.json', import.meta.url)));
export const applePress = Object.entries(clips).map(([theme, clip]) => {
  const [distance, left, right, width, height, edgeResidual] = clip.calibration;
  const p = 120 / distance;
  return {
    theme,
    frames: clip.samples,
    references: clip.referenceFrames,
    width: p * width,
    height: p * height,
    icons: [p * left, p * right],
    edgeResidual,
    taps: clip.taps,
  };
});

function fit(rows, first, growth) {
  const spring = new Spring();
  let best = Infinity;
  // First frame > 1.003x. Take 1/20 of a timestamp tick per trial.
  for (let j = -600; j <= 200; j++) {
    const origin = first + j / 20;
    let sum = 0;
    for (const [tick, sx] of rows) {
      spring.reset(0);
      const pred = spring.step(growth, (tick - origin) / 600, ...contactTiming.buttonDown, false);
      sum += (pred - (sx - 1)) ** 2;
    }
    best = Math.min(best, sum / rows.length);
  }
  return best;
}

export function appleErrors(ticks) {
  const sums = { long: 0, area: 0, short: 0 };
  let taps = 0,
    frames = 0;
  for (const { width, height, taps: series } of applePress) {
    const candidates = pressCandidates(width, height);
    for (const trajectory of series) {
      const first = trajectory.find(([, sx]) => sx > 1.003)[0];
      const rows = trajectory.filter(([t]) => t >= first - 10 && t <= first + ticks);
      taps++;
      frames += rows.length;
      for (const [model, scale] of Object.entries(candidates))
        sums[model] += width * width * fit(rows, first, scale - 1);
    }
  }
  const rmse = Object.fromEntries(
    Object.entries(sums).map(([name, sum]) => [name, Math.sqrt(sum / taps)])
  );
  return { windowMs: (ticks * 1000) / 600, taps, frames, ...rmse };
}
