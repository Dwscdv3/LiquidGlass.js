// Only library design lengths use this multiplier. Author supplied CSS,
// DOMRects, pointer coordinates and explicit API lengths are CSS pixels.
export function scaleOf(node) {
  const style = getComputedStyle(node);
  const scale = Number(
    style.getPropertyValue('--lg-scale') || style.getPropertyValue('--lg-base-scale')
  );
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

// Same whole CSS diameter as round(down, 44px * scale, 1px).
export const controlDiameter = (unit) => Math.max(1, Math.floor(44 * unit));

// DOM client and offset lengths round fractional author sizes to integers.
// Reuse the subpixel down rect only if it is in the same
// coordinate space. At a different zoom or during layout changes prefer
// the new local length over a stale or ancestor-scaled client rect.
export function pressLength(local, measured) {
  return measured > 0 && Math.abs(measured - local) <= 0.5 ? measured : local;
}

// A subpixel crest is clipped twice at the outer arc (mask and silhouette).
// Let the correction disappear by 2×, retaining the measured 3× profile.
export function rimMetrics(scale, dpr = devicePixelRatio) {
  return {
    rimScale: Math.max(scale, 1.25 / Math.max(1, dpr)),
    rimAA: Math.min(1, Math.max(0, 2 / dpr - 1)),
  };
}
