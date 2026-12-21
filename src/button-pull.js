import { smooth } from './trajectory.js';

// The recordings provide a circular button and a 116 × 44 pt capsule.
// Crossfade the two drag responses without a switch at a fixed CSS width.
export function capsuleWeight(w, h) {
  const short = Math.min(w, h);
  return short > 0 ? smooth(1, 116 / 44, Math.max(w, h) / short) : 0;
}

export const buttonResponse = 0.75;
const falloff = 1.2;
const gain = 0.9;

// A fitted centre displacement, not a finger position. Opposite changes
// in scale preserve the mean press multiplier, not a fixed area. Convert
// to the short-side units consumed by the translation / strain springs.
export function capsuleOffset(dx, dy, w, h, response = buttonResponse) {
  const short = Math.min(w, h);
  const x = Math.abs(dx) / w,
    y = Math.abs(dy) / h;
  const stretch = (gain * (response / buttonResponse) * (x - y)) / (1 + falloff * Math.max(x, y));
  return [dx / short, dy / short, (stretch * w) / short, (-stretch * h) / short];
}

// The video doesn't show finger coordinates. Map the logarithmic pull
// to a centre, bringing the trailing edge of the dominant axis close
// to its original position. A small continuing shift avoids a hard stop.
export function capsulePull(u, v, w, h, lift, response) {
  const q = Math.hypot(u, v);
  if (!q) return [0, 0, 0, 0];
  const norm = Math.max(Math.abs(u), Math.abs(v));
  const x = u / norm,
    y = v / norm;
  const progress = -Math.expm1(-0.55 * q - 0.25 * q ** 4);
  const drift = (0.004 * q * Math.min(w, h)) / Math.max(Math.abs(x) * w, Math.abs(y) * h);
  // Solve r = drift + progress * (lift + |stretch(r)|) / 2.
  // This form of the positive root stays accurate as r approaches zero.
  const base = drift + (progress * lift) / 2;
  const coeff = 1 - falloff * base - (progress * gain * Math.abs(Math.abs(x) - Math.abs(y))) / 2;
  const r = (2 * base) / (Math.sqrt(coeff * coeff + 4 * falloff * base) + coeff);
  return capsuleOffset(x * w * r, y * h * r, w, h, response);
}
