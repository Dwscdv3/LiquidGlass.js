import { clamp } from './optics.js';
import { mix, smooth, trajectory } from './trajectory.js';

// Trailing toolbar measured from both navigation cycles in Folders.
// Units are relative to 44px controls with a 66px trailing action.
// Time, primary width & height, inset from the trailing edge, total span,
// secondary width & height, outgoing alpha/defocus, incoming alpha/defocus.
const gather = trajectory([
  [0, 66, 44, 0, 122, 44, 44, 1, 0, 0, 9],
  [28, 69, 46, -1.3, 122, 44, 44, 0.94, 1.15, 0, 9],
  [50, 72, 48, -2.7, 122, 44, 44, 0.84, 2.7, 0, 9],
  [72, 75.5, 50, -4.4, 121.6, 44.5, 44.5, 0.8, 4.5, 0, 9],
  [95, 77.3, 51.8, -6, 120, 44, 44, 0.7, 6, 0, 9],
  [130, 75.7, 53.4, -7, 107.3, 44, 44, 0.56, 7.6, 0, 9],
  [147, 73.3, 52.9, -7, 98.3, 43, 43, 0.46, 8.4, 0.02, 9],
  [180, 65.9, 51, -6, 79.6, 40, 40, 0.24, 9, 0.08, 8.6],
  [213, 58, 48.1, -4, 62.6, 35, 35, 0.12, 9, 0.21, 7.3],
  [247, 51, 46, -2, 49, 0, 0, 0.02, 9, 0.34, 5.2],
  [280, 47, 44.6, -0.7, 46.3, 0, 0, 0, 9, 0.52, 3],
  [314, 44.5, 43.4, 0, 44.5, 0, 0, 0, 9, 0.68, 2.1],
  [351, 43, 43.3, 0.7, 43.7, 0, 0, 0, 9, 0.81, 1.3],
  [405, 43, 43.3, 0.6, 43.6, 0, 0, 0, 9, 0.95, 0.48],
  [490, 44, 44, 0, 44, 0, 0, 0, 9, 1, 0],
]);

const split = trajectory([
  [0, 44, 44, 0, 44, 0, 0, 1, 0, 0, 9],
  [32, 48.8, 45.8, -1, 47.8, 0, 0, 0.97, 1.15, 0, 9],
  [59, 51.7, 47.5, -2.2, 49.5, 0, 0, 0.75, 3.1, 0, 9],
  [92, 57.3, 50.7, -4.3, 53, 0, 0, 0.5, 5.4, 0.05, 9],
  [125, 63.5, 53.3, -3.4, 60.1, 0, 0, 0.22, 7.5, 0.13, 8.8],
  [165, 70.6, 54, 0, 70.6, 0, 0, 0.1, 8, 0.24, 8.5],
  [208, 74.5, 52, 3.6, 78.1, 0, 0, 0.02, 9, 0.34, 7.4],
  [240, 73.5, 49.4, 6.5, 80, 0, 0, 0, 9, 0.46, 6.3],
  [267, 71, 47.4, 8.2, 79.2, 0, 0, 0, 9, 0.56, 5.6],
  [290, 69, 46, 8.6, 77.6, 0, 0, 0, 9, 0.63, 4.9],
  [308, 67.5, 45.4, 8.6, 89, 32, 32, 0, 9, 0.7, 4.3],
  [327, 66.4, 44.7, 8.4, 100, 37.5, 36, 0, 9, 0.75, 3.8],
  [344, 66, 44, 8, 109, 41.7, 39, 0, 9, 0.79, 3.2],
  [360, 65.6, 43.4, 7.3, 115.6, 43.8, 42, 0, 9, 0.83, 2.6],
  [378, 65.4, 43.1, 6.6, 121, 45.6, 45, 0, 9, 0.86, 2.15],
  [395, 65.2, 43.2, 5.8, 124.3, 46.5, 46.3, 0, 9, 0.9, 1.7],
  [430, 64.3, 43.4, 4.2, 127.4, 46.76, 46, 0, 9, 0.95, 0.95],
  [494, 65.4, 43.7, 2.4, 125, 45.58, 44, 0, 9, 1, 0.18],
  [630, 66, 44, 0, 122, 44, 44, 0, 9, 1, 0],
]);
const heldSplit = trajectory([
  [0, 81.6, 44, 0, 81.6, 0, 0, 1, 0, 0, 9],
  [32, 84, 46, -1.3, 82.7, 0, 0, 0.96, 1.4, 0, 9],
  [68, 91, 49.3, -4.6, 86.4, 0, 0, 0.72, 4.4, 0, 9],
  [104, 96, 52.6, -6.6, 89.4, 0, 0, 0.35, 7, 0.08, 9],
  [133, 96, 54, -5, 91, 0, 0, 0.16, 8, 0.18, 8.3],
  [170, 92, 52.6, -2, 90, 0, 0, 0.06, 9, 0.28, 7.5],
  [202, 85, 50, 1.5, 86.5, 0, 0, 0, 9, 0.38, 6.5],
  [235, 77.6, 47.3, 4.6, 82.2, 0, 0, 0, 9, 0.53, 5.4],
  [245, 75.6, 46.5, 5.1, 80.7, 0, 0, 0, 9, 0.58, 5],
  [266, 71.1, 44.8, 6, 94.6, 43.5, 28, 0, 9, 0.66, 4.4],
  [283, 69.2, 43.95, 6.3, 104.4, 46.4, 27.5, 0, 9, 0.73, 3.9],
  [300, 67, 43.5, 6.3, 109.6, 46, 37.5, 0, 9, 0.77, 3.3],
  [317, 65.7, 43.1, 6, 120.6, 51.8, 41.4, 0, 9, 0.81, 2.8],
  [333, 64.7, 42.9, 5.8, 126, 53, 44.15, 0, 9, 0.85, 2.3],
  [350, 64.2, 42.7, 5.4, 129.3, 53, 46, 0, 9, 0.88, 1.95],
  [367, 64, 42.7, 5, 130.6, 52, 46.9, 0, 9, 0.909, 1.65],
  [382, 64, 42.8, 4.3, 131.3, 51, 47.26, 0, 9, 0.93, 1.35],
  [398, 64.1, 42.9, 3.85, 130.65, 49.3, 47.2, 0, 9, 0.946, 1.1],
  [417, 64.2, 43.1, 3.3, 129.7, 47.9, 46.8, 0, 9, 0.96, 0.8],
  [445, 64.7, 43.4, 2.4, 127.4, 45.75, 45.96, 0, 9, 0.98, 0.54],
  [468, 65, 43.5, 1.7, 125.7, 44.5, 45.3, 0, 9, 0.99, 0.45],
  [520, 65.6, 43.8, 0.5, 122.5, 43, 43.4, 0, 9, 1, 0.04],
  [558, 66, 44, 0, 121.2, 42.8, 43.45, 0, 9, 1, 0],
  [580, 66, 44, 0, 121.4, 43.6, 43.7, 0, 9, 1, 0],
  [630, 66, 44, 0, 122, 44, 44, 0, 9, 1, 0],
]);

export const toolbarDuration = {
  merge: gather.duration,
  split: split.duration,
  cancel: 285,
  pull: Infinity,
};
const cap = (w, h, inset = 0) => ({ w, h, inset });
export function toolbarPose(mode, ms, progress = 0) {
  progress = clamp(progress, 0, 1);
  if (mode === 'pull' || mode === 'cancel') {
    const t = mode === 'pull' ? progress : progress * (1 - smooth(0, toolbarDuration.cancel, ms));
    return {
      primary: cap(44 + 37.6 * t, 44),
      reach: 44 + 37.6 * t,
      lobeWidth: 0,
      lobeHeight: 0,
      pair: 0,
      pairBlur: 9,
      solo: 1,
      soloBlur: 0,
      press: t,
    };
  }
  const merging = mode === 'merge';
  const a = merging ? gather.at(ms) : split.at(ms);
  if (!merging && progress) {
    const b = heldSplit.at(ms);
    for (let i = 0; i < a.length; i++) a[i] = mix(a[i], b[i], progress);
  }
  const [w, h, inset, reach, lobeWidth, lobeHeight, leave, fall, enter, rise] = a;
  return {
    primary: cap(w, h, inset),
    reach,
    lobeWidth,
    lobeHeight,
    pair: merging ? leave : enter,
    pairBlur: merging ? fall : rise,
    solo: merging ? enter : leave,
    soloBlur: merging ? rise : fall,
    press: merging ? smooth(0, 280, ms) : 1 - smooth(60, 350, ms),
  };
}

// Express the recordings in the authored controls' own coordinates. The
// trailing edge is the origin. Mirror only the placement for RTL, never ink.
export function toolbarRects(pose, many, one) {
  const b = many.at(-1),
    s = one[0];
  const factor = pose.lobeWidth / 44;
  const scale = Math.min(1.5, s.h / 44);
  const p = clamp((pose.primary.w - 44) / 22, 0, 1);
  const main = cap(
    mix(s.w, b.w, p) + (pose.primary.w - 44 - 22 * p) * scale,
    mix(s.h, b.h, p) + (pose.primary.h - 44) * scale,
    mix(s.inset, b.inset, p) + pose.primary.inset * scale
  );
  const change = (pose.reach - 44) / 78;
  const reach = mix(s.w + s.inset, many[0].inset + many[0].w, change);
  const primaryCenter = main.inset + main.w * 0.5;
  const shapes = many.slice(0, -1).map((item) => {
    const w = item.w * factor,
      h = item.h * factor;
    const extent = many[0].inset + many[0].w;
    const f = (item.w + item.inset - b.inset - b.w) / (extent - b.inset - b.w || 1);
    const gap = reach - (main.w + main.inset);
    // Until the new lobe meets the main one it must stay inside it.
    const outer = mix(primaryCenter + w * 0.5, main.inset + main.w + gap * f, smooth(1, 22, h));
    // A long swipe releases a shallow ellipse before the upper and
    // lower sides catch up. Keep its horizontal motion independent.
    const scaleY = pose.lobeWidth ? pose.lobeHeight / pose.lobeWidth : 1;
    return { ...cap(w, h, outer - w), scaleY };
  });
  shapes.push(main);
  return shapes;
}
// The gap closes at the centre a little before the two shoulders touch.
export function toolbarSpacing(mode, ms, progress = 0) {
  if (mode === 'merge') return mix(0.49, 0.75, smooth(35, 98, ms));
  if (mode === 'split') return mix(0.8, 0.61, smooth(300 - 26 * progress, 420 - 30 * progress, ms));
  return 0.49;
}
