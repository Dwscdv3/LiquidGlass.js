import { rimMetrics } from './metrics.js';
import { makeMaps } from './optics.js';
import { autoLens } from './backdrop.js';

// The track is thinner under the held lens. Inverse sampling looks
// farther from the centre, especially on the shoulders. A soft roll-off
// at the silhouette keeps all three samples inside the backdrop bounds.
const drops = {
  segment: { shrink: 0.055, bend: 1.65, split: 0.32 },
  slider: { shrink: 0.11, bend: 1.12, split: 0.27 },
  switch: { shrink: 0.095, bend: 1.58, split: 0.31 },
};
function controlRay(kind, w, h, channel) {
  const { shrink, bend, split } = drops[kind];
  const r = Math.min(w, h) / 2;
  const amount = 0.5 * r,
    slope = 127.5 / amount;
  const phase = 1 - channel;
  const power = bend * (1 + split * phase);
  const reach = 0.24 * r;
  const ray = (out, x, y, d, nx, ny) => {
    const u = Math.max(0, Math.min(1, d / r));
    const q = 1 - u;
    const taper = Math.min(1, u / 0.4);
    const edge = r * u * -Math.expm1(-power * q ** 3);
    const center = shrink * taper * (2 - taper);
    out.dx = -slope * (reach * Math.tanh(((x - w / 2) * center) / reach) + nx * edge);
    out.dy = -slope * ((y - h / 2) * center + ny * edge);
  };
  return { ray, amount };
}

// Navigation glass retains the distinct magnifying centre observed in
// the App Store swipe. Split the spectrum on the outer band only.
export function dropletRay(kind, w, h, channel) {
  if (kind !== 'tab') return controlRay(kind, w, h, channel);
  const zoom = 0.151,
    bend = 0.344,
    split = 0.19;
  const r = Math.min(w, h) / 2;
  // Bound magnification along very wide, shallow transparent segments.
  const zx = Math.min(zoom, (r * 0.35) / (w * 0.5));
  const zy = Math.min(zoom, (r * 0.35) / (h * 0.5));
  const phase = 1 - channel;
  const strength = bend * (1 + split * phase) * r;
  const amount = 0.5 * r;
  const slope = 127.5 / amount;
  const ray = (out, x, y, d, nx, ny) => {
    const u = d / r;
    const edge = u > 0.5 ? 0 : strength * Math.exp(-(((u - 0.14) / (u < 0.14 ? 0.069 : 0.096)) ** 2));
    // At a round end the glyph continues to expand, with the colour
    // channels bending by different amounts instead of duplicating a line.
    const side = 1 - 0.94 * nx * nx;
    const spread = u < 0.42 ? phase * 0.078 * r * (1 - u / 0.42) ** 2 : 0;
    out.dx = slope * ((x - w * 0.5) * zx - nx * (side * edge + spread));
    out.dy = slope * ((y - h * 0.5) * zy - ny * (edge + spread));
  };
  return { ray, amount };
}

export function dropletLens(backdrop, w, h, kind, unit = 1) {
  const radius = Math.min(w, h) / 2;

  const maps = [];
  let scale;
  for (let channel = 0; channel < 3; channel++) {
    const { ray, amount } = dropletRay(kind, w, h, channel);
    scale = amount;
    maps.push(
      makeMaps(w, h, radius, radius, devicePixelRatio, true, 2, false, {
        ...rimMetrics(unit),
        ray,
        droplet: kind !== 'tab',
        key: kind + '-' + channel,
      })
    );
  }
  // Chromium applies an inset clip to an SVG backdrop as a rectangle
  // on some compositing paths. Use the actual capsule's border radius.
  const lens = autoLens();
  backdrop(
    lens,
    maps.map((map) => map.vector),
    scale,
    0,
    1.06,
    w,
    h
  );
  if (lens === 'svg' && devicePixelRatio > 1)
    backdrop.pane.style.backdropFilter += ' blur(' + (0.54 / devicePixelRatio).toFixed(3) + 'px)';
  return maps[1].mask;
}
