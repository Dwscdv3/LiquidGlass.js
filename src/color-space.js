import { clamp } from './optics.js';

export function hexRGB(channels) {
  return (
    '#' +
    channels
      .map((n) =>
        Math.round(clamp(n, 0, 255))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  );
}
export function parseHex(value) {
  let raw = value.trim().replace(/^#/, '');
  if (/^[a-f0-9]{3}$/i.test(raw)) raw = Array.from(raw, (c) => c + c).join('');
  if (!/^[a-f0-9]{6}$/i.test(raw)) return null;
  return [0, 2, 4].map((i) => Number.parseInt(raw.slice(i, i + 2), 16));
}

// Hue wraps horizontally, with white and black at the two poles.
// RGB sliders retain lower saturation selections between tabs.
export function spectrumAt(x, y) {
  const hue = 6 * clamp(x, 0, 1);
  const l = 1 - clamp(y, 0, 1);
  const a = Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => {
    const k = (n + 2 * hue) % 12;
    return Math.round(255 * (l - a * clamp(Math.min(k - 3, 9 - k), -1, 1)));
  });
}
export function spectrumPoint(channels, previous = 0) {
  const [r, g, b] = channels;
  const hi = Math.max(r, g, b),
    lo = Math.min(r, g, b),
    d = hi - lo;
  const h = !d
    ? previous * 6
    : hi === r
      ? (g - b) / d + (g < b ? 6 : 0)
      : hi === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return [h === 0 && previous > 0.99 ? 1 : h / 6, 1 - (hi + lo) / 510];
}

const palette = [194, 214, 245, 277, 309, 346, 6, 24, 38, 51, 70, 112];
export function colorGrid() {
  const colors = Array.from({ length: 12 }, (_, i) => hexRGB(Array(3).fill(255 * (1 - i / 11))));
  for (const l of [0.17, 0.24, 0.325, 0.41, 0.51, 0.615, 0.71, 0.8, 0.9]) {
    for (const hue of palette) {
      const rgb = spectrumAt(hue / 360, 1 - l);
      const amount = l < 0.5 ? 0.85 : l > 0.82 ? 0.9 : 0.94;
      colors.push(hexRGB(rgb.map((v) => v * amount + 255 * l * (1 - amount))));
    }
  }
  return colors;
}
