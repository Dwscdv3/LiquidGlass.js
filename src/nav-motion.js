// Fitted to both pushes in Folders. Keep the initial page velocity
// independent of the glass, which is already gathering as it slides in.
export const pushMotion = { velocity: 8.74, omega: 21.04, damping: 1 };

// A full toolbar stretch occurs slightly before a full page swipe.
export const toolbarTarget = (distance) => Math.min(1, Math.max(0, distance / 0.9485));

// The interactive page leads the toolbar.
// Integrate a linear ramp exactly so event frequency doesn't set the
// response time. Input and result are fractions of their own travel.
export function toolbarFollow(value, from, to, elapsedMs) {
  if (elapsedMs <= 0) return value;
  const a = toolbarTarget(from);
  const b = toolbarTarget(to);
  const t = elapsedMs / 47.2;
  const amount = -Math.expm1(-t);
  return value + (a - value) * amount + (b - a) * (1 - amount / t);
}
