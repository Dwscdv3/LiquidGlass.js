import { pressCandidates } from '../demo/scale-models.js';
import { releaseFrames, notesFrames } from '../test/contact-reference.mjs';
import { Spring } from '../src/motion.js';
import { liftOff, noteDown, noteUp, noteWidth, returnPose, tapPose } from '../demo/contact-reference.js';

const stats = (errors) => {
  const abs = errors.map(Math.abs);
  return {
    count: abs.length,
    mae: +(abs.reduce((a, b) => a + b) / abs.length).toFixed(3),
    max: +Math.max(...abs).toFixed(3),
  };
};
export function measureContact() {
  const time = liftOff;
  const d = 218;
  const release = releaseFrames.map(([t, x, w, h]) => {
    const dt = t - time;
    const state = returnPose(t);
    // The desktop sample is large because the video is zoomed. Use a
    // regular button in the model and compare the normalized dimensions.
    const m = state.matrix(72, 72);
    const previous = new Spring(1).step(0, dt, 28, 0.57);
    const oldX = new Spring(1).step(0, dt, 20, 0.58);
    const oldK = Math.abs(oldX) * Math.max(0, Math.min(1, previous));
    const before = [
      0.26 * d * oldX - x,
      d * (1 + 0.2 * previous + 0.06 * oldK) - w,
      d * (1 + 0.2 * previous - 0.105 * oldK) - h,
    ];
    const after = [(d * m[4]) / 72 - x, d * m[0] - w, d * m[3] - h];
    return { before, after };
  });
  const down = noteDown,
    up = noteUp;
  // Use the same measured contact times and spring for all three
  // candidates. The peak alone overestimates the stationary lift.
  const predictions = Object.fromEntries(
    Object.entries(pressCandidates(noteWidth, 131 / 3)).map(([name, scale]) => {
      const height = notesFrames.map(([t]) => 131 * (1 + (scale - 1) * tapPose(t).pressure.x));
      return [
        name,
        { peak: Math.max(...height), ...stats(height.map((h, i) => h - notesFrames[i][1])) },
      ];
    })
  );
  const note = notesFrames.map(([t, h, ink]) => {
    const state = tapPose(t);
    const m = state.matrix(noteWidth, 131 / 3);
    const height = m[3] * 131;
    const estimated = 24 + 231 * state.symbol.x;
    return { height: height - h, ink: estimated - ink };
  });
  return {
    wwdcReturn: {
      start: time,
      before: stats(release.flatMap((r) => r.before)),
      after: stats(release.flatMap((r) => r.after)),
    },
    notes: {
      down,
      up,
      predictions,
      height: stats(note.map((r) => r.height)),
      symbol: stats(note.map((r) => r.ink)),
    },
  };
}
