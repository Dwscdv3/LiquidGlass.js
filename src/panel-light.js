import { clockFor } from './timeline.js';
import { ContactField, controlRelease, lightReach, releaseField } from './contact-field.js';
import { radiusOf } from './contour.js';
import { scaleOf } from './metrics.js';
import { clamp } from './optics.js';
import { mix, smooth } from './trajectory.js';
import { mountInk } from './contact-light.js';
import { white4x } from './white.js';

// CSS px, in the local coordinate system of a surface. No viewport, screen
// or DPR term. The radius describes the bright core, not a cutoff.
const fullStops = [0, 0.18, 0.36, 0.55, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.3, 2.65, 3.1, 3.6, 4.2];
// Fit the 15-stop material over the full drag range. Release only scales
// the radius and intensity for both panels and controls. Include both
// endpoints in Graphite's eight stops. A ninth can force a buffer-backed
// shader compilation on the first touch of a large scrolling sheet.
const sdrStops = [0, 0.28, 0.64, 1.64, 2.08, 2.51, 3.22, 4.2];
const gaussian = (x) => Math.exp(-0.5 * x * x);
const valid = (v, fallback) => (Number.isFinite(v) && v > 0 ? v : fallback);

export function panelProfile(
  radius,
  spreadRadius,
  spread,
  release = 0,
  opacity = 1,
  reach = 0,
  control = false
) {
  const initial = mix(radius, spreadRadius, spread);
  const soft = mix(1.09, 1.25, spread);
  const { width, fade, density } = control
    ? controlRelease(initial, release, spread, Math.sqrt(2 * Math.LN2) * soft)
    : releaseField(initial, reach, release, spread);
  const energy = opacity * fade * density;
  const strength = mix(1, 0.59, spread) * energy;
  // The measured text/icon gain falls faster at the centre and spreads
  // slightly farther than the material. Both follow the same contact.
  const inkStrength = mix(3.4, 1.7, spread) * energy;
  const inkSoft = mix(1.09, 1.36, spread);
  function envelope(distance, softness) {
    const d = distance / width;
    return gaussian(d / softness) * (1 - smooth(3.1, 4.2, d));
  }
  const at = (distance) => strength * envelope(distance, soft);
  const inkGain = (distance) => inkStrength * envelope(distance, inkSoft);
  return { width, strength, at, inkGain };
}
function reachOf(node, w, h, x, y) {
  const span = radiusOf(node, w, h);
  const shape = getComputedStyle(node).cornerTopLeftShape;
  const n = shape?.match(/^superellipse\(([-\d.]+)\)$/);
  return lightReach(w, h, x, y, span, n ? 2 ** Number(n[1]) : 2);
}

function radial(x, y, r, stops) {
  return (
    'radial-gradient(circle ' +
    r.toFixed(2) +
    'px at ' +
    x.toFixed(2) +
    'px ' +
    y.toFixed(2) +
    'px,' +
    stops +
    ')'
  );
}
function ramp(profile, stops, ink = false, gain = 1, shade = false) {
  const rgb = shade ? '0 0 0' : '255 255 255';
  return stops
    .map((d) => {
      const a = ink ? profile.inkGain(d * profile.width) : profile.at(d * profile.width);
      // The opaque white floor attenuates the 8x PQ plate only inside
      // the glyphs. Match white-relative brightness on the material.
      const alpha = ink ? 1 - ((1 + a) ** (1 / 2.4) - 1) / (8 ** (1 / 2.4) - 1) : a * gain;
      return 'rgb(' + rgb + ' / ' + alpha.toFixed(4) + ') ' + Math.round(d * 100) + '%';
    })
    .join(',');
}

export class PanelLight {
  constructor(node, signal, reduced, options = {}, rows) {
    this.node = node;
    this.clock = clockFor(node);
    this.reduced = reduced;
    this.radius = valid(options.highlightRadius, 80);
    this.spreadRadius = valid(options.dragHighlightRadius, 128);
    this.rows = rows;
    this.ink = [];
    this.hdr = matchMedia('(dynamic-range: high)');
    this.contrast = matchMedia(
      '(forced-colors: active), (prefers-contrast: more), (prefers-reduced-transparency: reduce)'
    );
    this.wide = options.glass?.peak !== 1 && options.glass?.light !== 'sdr';
    for (const media of [this.hdr, reduced, this.contrast])
      media.addEventListener(
        'change',
        () => {
          if (this.held) this.wake();
          else this.clear();
        },
        { signal }
      );
    signal.addEventListener('abort', () => this.clear(), { once: true });
  }
  press(x, y, origin) {
    const now = this.clock.now();
    this.x = x;
    this.y = y;
    this.field = new ContactField(origin?.x ?? x, origin?.y ?? y, scaleOf(this.node));
    this.field.move(x, y, now, origin?.samples);
    this.down = now;
    this.held = true;
    this.level = 0;
    this.wake();
  }
  move(x, y, samples) {
    if (!this.held) return;
    this.x = x;
    this.y = y;
    this.field.move(x, y, this.clock.now(), samples);
    this.wake();
  }
  release(immediate = false) {
    if (immediate || this.reduced.matches) return this.clear();
    if (!this.held) return;
    this.held = false;
    this.field.release(this.clock.now(), this.level);
    this.wake();
  }
  wake() {
    if (!this.frame) this.frame = this.clock.frame((t) => this.tick(t));
  }
  tick(t) {
    this.frame = 0;
    if (!this.held && !this.field.advance(t)) return this.clear();
    if (this.held) this.level = this.reduced.matches ? 1 : smooth(0, 87, t - this.down);
    const spread = this.held ? this.field.spread(t, this.reduced.matches) : this.field.mix;
    this.paint(this.x, this.y, spread, this.field.elapsed, this.held ? this.level : this.field.light);
    if (!this.held || this.level < 1 || (this.field.diffuseAt !== null && spread < 1)) this.wake();
  }
  pose(x, y, spread, release, intensity) {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.held = false;
    this.paint(x, y, spread, release, intensity);
  }
  restoreInk() {
    for (const { undo } of this.ink) undo();
    this.ink.length = 0;
  }
  clear() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.held = false;
    this.resetPaint();
    this.onEnd?.();
  }
  resetPaint() {
    this.restoreInk();
    if (!this.painted) return;
    this.painted = false;
    this.node.removeAttribute('data-lg-spot');
    if (this.control) this.node.removeAttribute('data-lg-pulse');
    this.node.style.removeProperty('--lg-spot-mask');
    this.node.style.removeProperty('--lg-spot-source');
  }
  paint(x, y, spread, elapsed, opacity) {
    const node = this.node;
    if (opacity < 0.0005 || this.contrast.matches) return this.resetPaint();
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) return this.resetPaint();
    const sx = node.offsetWidth / rect.width,
      sy = node.offsetHeight / rect.height;
    const px = (x - rect.left) * sx - node.clientLeft,
      py = (y - rect.top) * sy - node.clientTop;
    const reach =
      elapsed && !this.control ? reachOf(node, node.offsetWidth, node.offsetHeight, px, py) : 0;
    const profile = panelProfile(
      this.radius,
      this.spreadRadius,
      spread,
      elapsed,
      opacity,
      reach,
      this.control
    );
    if (profile.strength < 0.0005) return this.resetPaint();
    const dark = node.closest('[data-theme]')?.dataset.theme === 'dark';
    const hdr = this.wide && this.hdr.matches;
    const mode = dark ? 'dark' : hdr ? 'hdr' : 'light';
    const glyphs = dark && hdr && this.rows && !this.reduced.matches;
    if (!glyphs) this.restoreInk();
    else if (!this.ink.length) {
      this.ink = this.rows()
        .filter(
          (el) =>
            el.getClientRects().length &&
            !el.matches(':disabled,[aria-disabled=true],[data-lg-destructive],[data-destructive]') &&
            !el.querySelector('img,canvas,input,video,select,iframe')
        )
        .slice(0, 24)
        .map((el) => {
          const colour = getComputedStyle(el).color;
          const undo = mountInk(el, false, true);
          el.style.setProperty('--lg-ink-lit', colour);
          return { el, undo };
        });
    }
    const positions = this.ink.map(({ el, undo }) => (undo.plane || el).getBoundingClientRect());
    if (this.control && !this.painted) {
      // Rails can place a masked light above the fill and under the
      // moving thumb. Native fields keep all their text and box metrics.
      node.dataset.lgPulse = node.matches('.lg-track,.lg-tabs,.lg-control') ? 'rail' : 'fill';
    }
    if (node.dataset.lgSpot !== mode) {
      node.dataset.lgSpot = mode;
      if (mode === 'hdr') node.style.setProperty('--lg-spot-source', 'url("' + white4x + '")');
      else node.style.removeProperty('--lg-spot-source');
    }
    this.painted = true;
    const gain = this.control && node.dataset.lgPulse === 'fill' ? (dark ? 0.15 : 0.32) : 1;
    // Ordinary buttons darken on contact. Keep the release wave subtractive as well.
    const shade = this.control && node.dataset.lgPulse === 'fill' && node.matches('button');
    const stops = hdr ? fullStops : sdrStops;
    node.style.setProperty(
      '--lg-spot-mask',
      radial(px, py, profile.width, ramp(profile, stops, false, gain, shade))
    );
    if (this.ink.length) {
      const light = ramp(profile, fullStops, true);
      for (let i = 0; i < this.ink.length; i++) {
        const b = positions[i];
        const el = this.ink[i].el;
        el.style.setProperty(
          '--lg-ink-field',
          radial((x - b.left) * sx, (y - b.top) * sy, profile.width, light)
        );
      }
    }
  }
}
