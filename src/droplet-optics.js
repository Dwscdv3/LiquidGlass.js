import { rimMetrics } from './metrics.js';
import { clamp, makeMaps, sampleField } from './optics.js';
import { autoLens } from './backdrop.js';
import { mix, smooth } from './trajectory.js';

// At a selector's centre, zoom the actual DOM instead of resampling glyphs
// through Chromium's nearest-neighbour displacement map. Only the curved
// rim needs a non-linear transformation and three different colour rays.
export function selectorScale(offset, width, lift, segment = false) {
  // Preserve the type's aspect ratio. As the rim reaches a label,
  // hand it back to the non-linear rays at its regular plate size.
  // In 11-33-29 the FPS numerals stay 30 source pixels high. In
  // 17-53-25 the same rocket grows from 78 to 90 on the lifted rail.
  if (segment) return 1;
  const distance = (2 * Math.abs(offset)) / width;
  return 1 + 0.155 * lift * (1 - smooth(0.38, 1, distance));
}

// Inverse distance along the surface normal. The observed near-side
// samples lie deeper inside the lens, so the same small region covers
// progressively more pixels as it approaches the rim. The flat centre
// and the normal field are shared by text, symbols and the live backdrop.
function capSample(u, phase, segment) {
  const pull = segment
    ? u < 0.2
      ? 0.35 - u
      : Math.max(0, 0.5 - u) ** 2 / 0.6
    : 0.32 * Math.max(0, 1 - u / 0.345) ** 2;
  return pull * (1 + 0.105 * phase);
}

// Refract the track separately from the glyphs. At normal incidence the
// inner band measures 76/93 in the FPS selector and 174/196 in the tab
// bar. Move both edges inward, keeping the centreline fixed. A second,
// much shorter reflection of the plate lives just inside the tab rim.
function railBend(rail, phase, segment) {
  if (rail >= 1) return () => 0;
  const inset = rail * (segment ? 0.18 : 0.112);
  const hit = 1 - rail + inset;
  const fringe = phase * (segment ? 0.009 : 0.015);
  return (u) => {
    const folded = segment ? 0 : (0.19 + phase * 0.032) * (1 - smooth(0.01, 0.105, u));
    const entry = smooth(0, hit * 0.68, u);
    const core = 1 - smooth(hit, hit + 0.115, u);
    return folded - (inset + fringe) * entry * core;
  };
}

function segmentRay(w, h, channel, moving, rail) {
  const r = Math.min(w, h) / 2;
  const phase = 1 - channel;
  const bend = railBend(rail, phase, true);
  const ray = (out, x, y, d, nx, ny) => {
    const u = clamp(d / r, 0, 1);
    const side = smooth(0.3, 0.78, Math.abs(nx));
    const edge = rail - Math.abs(y - h / 2) / r;
    const lateral = moving ? capSample(u, phase, true) : 0;
    const arc = bend(u);
    out.dx = 255 * nx * (moving ? lateral * side * smooth(0, 0.32, edge) : arc * 0.5);
    out.dy = 255 * ny * mix(arc, lateral, side * smooth(0.18, 0.47, edge));
  };
  return { ray, amount: r / 2 };
}

// The switch track does narrow under its droplet. Look further from
// the centre, especially on the shoulders.
function switchRay(w, h, channel) {
  const r = Math.min(w, h) / 2;
  const amount = 0.5 * r,
    slope = 127.5 / amount;
  const power = 1.58 * (1 + 0.31 * (1 - channel));
  const reach = 0.24 * r;
  const ray = (out, x, y, d, nx, ny) => {
    const u = clamp(d / r, 0, 1);
    const taper = Math.min(1, u / 0.4);
    const edge = r * u * -Math.expm1(-power * (1 - u) ** 3);
    const center = 0.095 * taper * (2 - taper);
    out.dx = -slope * (reach * Math.tanh(((x - w / 2) * center) / reach) + nx * edge);
    out.dy = -slope * ((y - h / 2) * center + ny * edge);
  };
  return { ray, amount };
}

// The slider fans out only where the track enters each rounded end.
// Keep the centre flat, including the moving tip of the coloured fill.
function sliderRay(w, h, channel) {
  const r = Math.min(w, h) / 2;
  const amount = r / 2;
  const slope = 127.5 / amount;
  const power = 0.53 * (1 + 0.27 * (1 - channel));
  const flare = 0.69 + 0.075 * (channel - 1);
  const ray = (out, x, y, d, nx) => {
    const q = clamp(1 - d / r, 0, 1);
    const cap = power * r * q * nx * nx * smooth(0.49, 1, q);
    const dy = y - h / 2;
    // Preserve the thickness of a normal six-point line. Taller bands,
    // e.g. a colour ramp, still refract toward the shoulders.
    const shoulder = smooth(0.2, 0.5, Math.abs(dy) / r);
    const inset = 0.16 * dy * shoulder * (1 - nx * nx) * Math.min(1, 4 * (1 - q));
    // Share the bend across all three channels. Spreading only the red
    // and blue rays leaves detached red wedges on a blue or grey rail.
    const depth = 1 - q;
    const falloff = Math.max(0, 1 - depth / 0.42);
    const roll = 0.65 + 0.35 * smooth(0, 0.045, depth);
    const spread = flare * falloff ** 3 * roll * smooth(0.4, 0.93, Math.abs(nx));
    out.dx = slope * nx * cap * 0.62;
    out.dy = slope * (dy * spread - inset);
  };
  return { ray, amount };
}

// The optical centre is drawn at the DOM scale above. Split the spectrum
// on the outer band only.
export function dropletRay(kind, w, h, channel, moving = false, rail = kind === 'tab' ? 0.865 : 2 / 3) {
  if (kind === 'slider') return sliderRay(w, h, channel);
  if (kind === 'switch') return switchRay(w, h, channel);
  if (kind === 'segment') return segmentRay(w, h, channel, moving, rail);
  const r = Math.min(w, h) / 2;
  const phase = 1 - channel;
  const bend = railBend(rail, phase, false);
  const ray = (out, x, y, d, nx, ny) => {
    const u = clamp(d / r, 0, 1);
    const arc = bend(u);
    const side = moving ? smooth(0.27, 0.7, Math.abs(nx)) : 0;
    const lateral = capSample(u, phase, false);
    const line = rail - Math.abs(y - h / 2) / r;
    out.dx = 255 * nx * mix(arc, lateral, side);
    out.dy = 255 * ny * mix(arc, lateral, side * smooth(0.14, 0.32, line));
  };
  return { ray, amount: r / 2 };
}

// Express the resting capsule's normals in the lifted texture's coordinates.
// Correct each displacement component for the inverse CSS stretch.
function restingRay(kind, w, h, rw, rh, channel, rail) {
  const { ray } = dropletRay(kind, rw, rh, channel, false, rail);
  const sx = rw / w,
    sy = rh / h,
    r = Math.min(rw, rh) / 2;
  const scale = Math.min(rw, rh) / Math.min(w, h);
  return (out, x, y) => {
    const { d, nx, ny } = sampleField(out, x * sx, y * sy, rw, rh, r);
    ray(out, x * sx, y * sy, d, nx, ny);
    out.dx *= scale / sx;
    out.dy *= scale / sy;
  };
}

export function dropletLens(backdrop, node, rim, kind, w, h, rw, rh, unit, plateHeight, trackHeight) {
  const radius = Math.min(w, h) / 2;
  const lens = autoLens();
  const restRatio = (rh * w) / (rw * h);
  const selector = kind === 'tab' || kind === 'segment';
  const rail = selector ? plateHeight / h : 0;
  const restRail = selector ? trackHeight / rh : 0;
  const alternate = lens === 'svg' && (selector || Math.abs(restRatio - 1) * radius > 0.5) ? [] : null;
  const moving = lens === 'svg' && selector ? [] : null;
  const maps = [];
  let scale;
  for (let channel = 0; channel < 3; channel++) {
    const { ray, amount } = dropletRay(kind, w, h, channel, false, rail);
    scale = amount;
    if (moving) {
      moving.push(
        makeMaps(w, h, radius, radius, devicePixelRatio, true, 2, false, {
          vectorOnly: true,
          ray: dropletRay(kind, w, h, channel, true, rail).ray,
          key: 'crossing-' + kind + '-' + channel + '-' + rail,
        }).vector
      );
    }
    if (alternate) {
      alternate.push(
        makeMaps(w, h, radius, radius, Math.min(1, devicePixelRatio), true, 2, false, {
          vectorOnly: true,
          ray: restingRay(kind, w, h, rw, rh, channel, restRail),
          key: [kind, channel, rw, rh, restRail].join('-'),
        }).vector
      );
    }
    maps.push(
      makeMaps(w, h, radius, radius, devicePixelRatio, true, 2, selector && channel === 1, {
        ...rimMetrics(unit),
        vectorOnly: channel !== 1,
        ray,
        droplet: kind !== 'tab',
        coreStart: selector && channel === 1 ? (kind === 'tab' ? 0.27 : 0.45) : undefined,
        key: kind + '-' + channel + '-' + rail,
      })
    );
  }
  // Chromium applies an inset clip to an SVG backdrop as a rectangle
  // on some compositing paths. Use the actual capsule's border radius.
  backdrop(
    lens,
    maps.map((map) => map.vector),
    scale,
    0,
    // The selection tint is already the authored ink colour.
    selector ? 1 : 1.06,
    w,
    h
  );
  if (lens === 'svg' && selector) {
    backdrop.softenRim(maps[1].frost, 0.72 / Math.max(1, devicePixelRatio));
  } else if (lens === 'svg' && (kind === 'slider' || devicePixelRatio > 1)) {
    const ratio = Math.max(1, devicePixelRatio);
    const sigma = kind === 'slider' ? Math.min(0.64, 0.87 / ratio) : 0.54 / ratio;
    backdrop.pane.style.backdropFilter += ' blur(' + sigma.toFixed(3) + 'px)';
  }
  const bend = backdrop.alternate(alternate, moving);
  rim.style.maskImage = 'url("' + maps[1].mask + '")';
  // Follow the actual radius, not the lift spring's linear progress.
  // Extra velocity-dependent strain is intentionally left elastic.
  return (p, gap = 0, ratio = rail) => {
    const sx = p + (1 - p) * (rw / w),
      sy = p + (1 - p) * (rh / h);
    const r = Math.min(w * sx, h * sy) / 2;
    const curve = (r / sx).toFixed(3) + 'px / ' + (r / sy).toFixed(3) + 'px';
    node.style.borderRadius = curve;
    if (node !== rim.parentElement) rim.style.borderRadius = curve;
    const shrink = selector
      ? clamp((ratio - rail) / (restRail - rail), 0, 1)
      : alternate
        ? clamp((sy / sx - 1) / (restRatio - 1), 0, 1)
        : 0;
    const crossing =
      kind === 'segment' ? smooth(0.57, 0.98, gap / radius) : smooth(0.1, 0.72, gap / radius);
    bend?.(shrink, moving ? crossing : 0);
    // Opacity already fades. Keep the edge bent until it meets the inset.
    backdrop.gain(smooth(0, 0.38, p));
  };
}
