import { clockFor } from './timeline.js';
import { scaleOf, rimMetrics } from './metrics.js';
import { clamp, makeMaps } from './optics.js';
import { makeBackdrop, autoLens, backdropBlur } from './backdrop.js';
import { Spring, anchoredAxis } from './motion.js';
import { fadingSymbol, projectContact } from './contact-light.js';
import { PullDownMotion, verticalGrowth, verticalRoom } from './pull-down.js';
import { retractField } from './retract-field.js';
import { calloutField } from './callout.js';
import { drawSymbol, projectSymbol } from './menu-symbol.js';
import { element, reduceMotion } from './dom.js';
import { cssContour, applyContour } from './contour.js';

const mix = (a, b, t) => a + (b - a) * t;
const edges = ['x', 'y', 'width', 'height', 'radius'];
// Estimated from WWDC25/219 at 305–307 s. The sides, the anchored edge,
// and the lettering do not travel together. Values are [rad/s, damping].
export const menuTiming = Object.freeze({
  open: [23, 0.69],
  close: [18, 0.72],
  heightIn: [25, 0.76],
  heightOut: [16.5, 0.72],
  centerIn: [19.5, 0.51],
  centerOut: [17.5, 0.76],
  tailIn: [8, 0.75],
  tailOut: [11, 0.6],
  inkIn: [14, 0.81],
  inkOut: [19, 0.85],
});

const channels = ['progress', 'height', 'center', 'tail', 'ink'];

// Live playback and video scrubbing integrate the same damped modes.
// Only an explicit seek or a completed transition clears their velocities.
export class MenuMotion {
  constructor() {
    for (const name of channels) this[name] = new Spring();
  }
  reset(value) {
    for (const name of channels) this[name].reset(value);
  }
  step(open, dt) {
    const goal = +open;
    for (const name of channels) {
      const key = name === 'progress' ? (open ? 'open' : 'close') : name + (open ? 'In' : 'Out');
      this[name].step(goal, dt, ...menuTiming[key]);
    }
    const p = this.progress;
    if ((!open && p.x <= 0.012 && p.v <= 0) || (p.x === goal && !p.v)) this.reset(goal);
  }
  seek(open, seconds) {
    this.reset(open ? 0 : 1);
    this.step(open, Math.max(0, seconds));
    if (!open && this.progress.x <= 0.012) this.reset(0);
  }
  frame(from, to) {
    return morphFrame(from, to, this.progress.x, this.ink.x, {
      height: this.height.x,
      center: this.center.x,
      tail: this.tail.x,
    });
  }
}
function smooth(a, b, t) {
  t = clamp((t - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

// The inside corner stays close to the source while the opposite edges travel.
// Work in viewport coordinates so a nested transform cannot shift the popover.
export function menuBounds(
  rect,
  width,
  height,
  view,
  { align = 'auto', side = 'auto', margin = 10 } = {}
) {
  const l = view.x + margin,
    t = view.y + margin,
    r = view.x + view.width - margin,
    b = view.y + view.height - margin;
  const w = Math.min(width, Math.max(1, r - l)),
    h = Math.min(height, Math.max(1, b - t));
  const fromRight =
    align === 'end' ||
    ((align === 'auto' || (align === 'prefer-start' && rect.x + w > r)) &&
      rect.x + rect.width / 2 > (l + r) / 2);
  const up =
    side === 'top' || (side === 'auto' && b - rect.y < h && rect.y - t > b - rect.y - rect.height);
  const x =
    align === 'center'
      ? rect.x + (rect.width - w) / 2
      : fromRight
        ? rect.x + rect.width - w + 4
        : rect.x - 4;
  const y = up ? rect.y + rect.height - h + 4 : rect.y - 4;
  return { x: clamp(x, l, r - w), y: clamp(y, t, b - h), width: w, height: h, up, fromRight, view };
}

export function morphFrame(from, to, amount, ink = amount, axes = {}) {
  const q = clamp(amount, 0, 1),
    s = smooth(0, 1, q);
  const p = clamp(amount, 0, 1.085),
    room = verticalRoom(to),
    v = verticalGrowth(clamp(axes.height ?? p, 0, 1.085), room),
    tail = axes.tail ?? v;
  // Signed center travel mirrors the lift for menus that open down or
  // toward the left. Keep the excursion small on desktop-sized popovers.
  const dx = to.x - from.x + (to.width - from.width) / 2,
    dy = to.y - from.y + (to.height - from.height) / 2;
  const lift = room * (v - tail) * smooth(0, 0.16, q);
  const drift = (axes.center ?? p) - p;
  const swing = clamp(dx, -72, 72) * drift;
  let w = mix(from.width, to.width, p),
    h = mix(from.height, to.height, v);
  let x = mix(from.x, to.x, p) + clamp(swing, -9, 9),
    y = mix(from.y, to.y, v) + clamp(dy, -80, 80) * 0.29 * lift;
  // Limit the overshoot on a small screen. A source can itself be partially
  // outside the visual viewport, so include it in the permitted envelope.
  if (to.view) {
    const view = to.view;
    const l = Math.min(view.x, from.x),
      t = Math.min(view.y, from.y),
      r = Math.max(view.x + view.width, from.x + from.width),
      b = Math.max(view.y + view.height, from.y + from.height);
    w = Math.min(w, r - l);
    h = Math.min(h, b - t);
    x = clamp(x, l, r - w);
    y = clamp(y, t, b - h);
  }
  const round = mix(from.radius, to.radius, s);
  const wave = Math.sin(Math.PI * q);
  const u = clamp(ink, 0, 1);
  // The rows stay closer to their resting positions as the mask reveals
  // them. Scaling the whole clipped surface would pull them into the button.
  const legibility = q * 0.64 + u * 0.36;
  return {
    x,
    y,
    w,
    h,
    r: Math.min(w / 2, h / 2, round + wave * 8),
    source: 1 - smooth(0, 0.27, q),
    surface: smooth(0, 0.18, q),
    content: smooth(0.015, 0.965, legibility),
    blur: 2.6 * (1 - smooth(0.24, 0.92, legibility)),
    zoom: 1 + 0.68 * (1 - u) + Math.sin(Math.PI * u) * 0.17,
    inkX: clamp(dx, -65, 65) * (0.85 * (1 - p) + 0.33 * (p - u) - 0.65 * drift + 0.06 * wave),
    inkY: clamp(dy, -75, 75) * (0.85 * (1 - v) - 0.03 * lift),
    warp: smooth(0.05, 0.55, u) * (1 - smooth(0.79, 1, u)),
    depth: s,
  };
}

export class MorphSurface {
  constructor(container, content, { speed = 1, onRest, cornerSmoothing = 0.55 } = {}) {
    this.smoothing = cornerSmoothing;
    this.clock = clockFor(container);
    this.frame = element('div', 'lg-morph-frame');
    this.base = element('div', 'lg-morph-base');
    this.shine = element('div', 'lg-morph-shine');
    this.base.setAttribute('aria-hidden', 'true');
    this.shine.setAttribute('aria-hidden', 'true');
    this.shine.style.maskSize = '100% 100%';
    this.panel = content;
    container.append(this.frame);
    // Chromium drops backdrop sampling under an overflow clip with shaped
    // corners. Clip *only* the authored rows. Both lenses stay outside it.
    this.viewport = element('div', 'lg-morph-viewport');
    this.viewport.append(content);
    this.frame.append(this.base, this.viewport);
    this.back = makeBackdrop(this.base);
    this.frost = element('div', 'lg-morph-frost');
    this.frost.style.cssText =
      'position:absolute;inset:0;pointer-events:none;border-radius:inherit;corner-shape:inherit;mask-size:100% 100%;backdrop-filter:' +
      backdropBlur(13);
    this.base.append(this.frost);
    // This *second* lens samples the actual menu rows, not a screenshot.
    // Remove it entirely when the content settles, for clean type and input.
    this.front = makeBackdrop(this.frame);
    this.front.pane.style.maskSize = this.viewport.style.maskSize = '100% 100%';
    this.symbol = element('span', 'lg-return-symbol');
    this.symbol.setAttribute('aria-hidden', 'true');
    this.symbol.style.cssText =
      'position:absolute;display:none;place-items:center;pointer-events:none;white-space:nowrap;line-height:1';
    this.frame.append(this.shine);
    // Keep the returning caption in the same viewport space as its target.
    // The shrinking lens has its own subpixel transform and raster origin.
    container.append(this.symbol);
    this.container = container;
    this.reduced = reduceMotion();
    this.motion = new MenuMotion();
    this.progress = this.motion.progress;
    this.speed = clamp(speed, 0.1, 3);
    this.onRest = onRest;
    this.goal = 0;
  }
  configure(from, to, trigger) {
    this.unit = scaleOf(this.container);
    if (this.progress.x === 0 && !this.goal) {
      this.landing = null;
      const pull = !!(to.pullDown || to.reveal);
      if (pull !== this.motion instanceof PullDownMotion) {
        this.motion = pull ? new PullDownMotion() : new MenuMotion();
        this.progress = this.motion.progress;
      }
      this.pull = pull;
      this.returnInk = pull && (!to.reveal || to.attached);
      this.hasSymbol = this.returnInk && projectSymbol(trigger, this.symbol);
      this.symbol.style.display = 'none';
    }
    this.from = from;
    this.trigger = trigger;
    const old = this.destination;
    this.destination = to;
    const resized = old && (old.height !== to.height || old.width !== to.width);
    if (this.goal && this.progress.x > 0.65 && (resized || this.edges) && !this.reduced.matches) {
      // Submenus, validation messages and in-place forms can change height
      // while visible. Preserve edge velocities across a second retarget.
      this.edges ??= Object.fromEntries(edges.map((k) => [k, new Spring(this.to[k])]));
      this.wake();
      return;
    }
    this.edges = null;
    this.to = to;
    this.mapIndex = null;

    this.draw();
  }
  // A held button can be bigger than its resting rect. Changing the source
  // in-place halfway through a morph jumps both near edges on that frame.
  // Retarget the source separately, retaining velocity on repeated reversals.
  landAt(rect) {
    // A form may change both the text and the size of its trigger while
    // the menu owns the glass. Project its current value on the way back.
    if (this.returnInk) this.hasSymbol = projectSymbol(this.trigger, this.symbol, rect);
    this.handoff?.clearCoat();
    if (this.progress.x === 1 || this.reduced.matches) {
      this.landing = null;
      this.from = rect;
      return;
    }
    if (!this.landing && edges.every((k) => this.from[k] === rect[k])) return;
    this.landing ??= Object.fromEntries(edges.map((k) => [k, new Spring(this.from[k])]));
    this.anchor = rect;
  }
  // Interpolate the boundary every frame. A small intermediate vector field
  // follows the changing aspect ratio instead of stretching the final map.
  updateMaps(p, actual, dark, source, blend) {
    const index = Math.round(clamp(p, 0, 1) * 24);
    const vertical = this.pull ? index : Math.round(clamp(this.motion.height.x, 0, 1) * 24);
    const f = this.pull
      ? actual
      : morphFrame(this.from, this.to, index / 24, undefined, { height: vertical / 24 });
    const drop = f.drop > 0.012;
    const tip = f.tip || 0;
    const w = Math.max(1, Math.round(f.w)),
      h = Math.max(1, Math.round(f.h));
    const settled = p === 1 && !this.progress.v && !this.edges;
    const warp = actual.warp > 0.003;
    const measured = this.pull && !this.to.reveal && dark;
    const key = [
      dark,
      blend,
      this.unit,
      devicePixelRatio,
      settled,
      warp,
      tip,
      tip && this.to.arrow,
      ...(this.pull
        ? [
            w,
            h,
            Math.round(f.r * 2),
            drop,
            Math.round(f.drop * 32),
            Math.round(f.tail * 32),
            f.flip,
            f.up,
          ]
        : [index, vertical, Math.round(w / 6), Math.round(h / 6)]),
    ].join('/');
    if (this.mapIndex === key) return;
    this.mapIndex = key;
    const { span, power } = cssContour(w, h - tip, f.r, this.smoothing);
    const ratio = settled
      ? Math.min(dark ? 3 : 1.5, devicePixelRatio)
      : Math.min(drop ? 1.6 : 1, Math.sqrt(32000 / w / h));
    const style = { neutralRim: true, pull: measured && blend, ...rimMetrics(this.unit) };
    if (drop) {
      style.field = retractField(w, h, span, power, f);
      style.key = 'drop/' + key;
    } else if (tip) {
      const arrow = (this.to.arrow * w) / this.to.width;
      style.field = calloutField({ width: w, height: h - tip, tip, arrow, up: f.up }, { span, power });
      style.key = 'tip/' + key;
    }
    // The measured dark surface blurs its input before refraction. Its
    // interior mask is only needed while the text lens is actually in use.
    const bezel = Math.min(32, w / 3, h / 3);
    const maps = makeMaps(
      w,
      h,
      span,
      source ? mix(Math.min(source.bezel, w / 2, h / 2), bezel, blend) : bezel,
      ratio,
      false,
      power,
      !measured || warp,
      style
    );
    this.shine.style.background = 'white';
    this.back.pane.style.maskSize = '100% 100%';
    this.back.pane.style.maskImage = maps.coverage ? 'url("' + maps.coverage + '")' : 'none';
    this.frost.style.display = measured ? 'none' : '';
    this.frost.style.maskImage = maps.frost ? 'url("' + maps.frost + '")' : 'none';
    const reach = measured ? Math.min(43.65, 0.42 * Math.min(w, h)) : 22;
    const floor = dark && (measured ? 1 - blend : 1);
    this.back(autoLens(), maps.vector, reach, 0, 1, w, h, floor, maps.coverage);
    this.reach = reach;
    this.filter = this.back.pane.style.backdropFilter.replace(/^none$/, '');
    // The rows already carry an animated focus filter. A second tiny blur
    // on the displacement lens stalls the first render on cold Chromium.
    if (warp) this.front(autoLens(), maps.vector, 21, 0, 1, w, h);
    this.shine.style.maskImage = 'url("' + maps.mask + '")';
  }
  draw() {
    if (!this.from) return;
    const p = this.progress.x,
      f = this.motion.frame(this.from, this.to);
    const { frame, base, panel, front, back, shine } = this;
    if (this.to.tip !== undefined) {
      // Grow the arrow out of the same refracting contour. The contents
      // occupy only the body and keep their normal layout through the lift.
      f.tip = this.to.tip * smooth(0.44, 1, f.depth);
      f.inkY += (this.destination.tip - f.tip) / 2;
      this.viewport.style.top = (f.up ? 0 : f.tip) + 'px';
      this.viewport.style.bottom = (f.up ? f.tip : 0) + 'px';
      applyContour(this.viewport, cssContour(f.w, f.h - f.tip, f.r, this.smoothing));
    }
    let scaleX = 1,
      scaleY = 1;
    if (this.drag) {
      const dx = this.drag.x * f.depth,
        dy = this.drag.y * f.depth;
      if (this.drag.recorded) {
        const dw = Math.min(f.w, 250) * (0.043 * Math.abs(dx) - 0.051 * Math.abs(dy));
        const dh = Math.min(f.h, 150) * (0.07 * Math.abs(dy) - 0.047 * Math.abs(dx));
        f.w += dw;
        f.h += dh;
        f.x += 12 * dx - dw * (this.to.fromRight ? 0.96 : 0.04);
        f.y += 13.2 * dy - dh * 0.5;
      } else {
        // Apply one transform to the whole glass, contents and selection.
        // The already-rendered backdrop stays live without rasterizing a
        // different displacement map at every subpixel of contact.
        const edge = Math.min(f.w, f.h, 150);
        // A stationary press only lights the menu. Movement from that
        // press stretches it even while tracking rows inside the glass.
        const distance = Math.hypot(dx, dy);
        const along = 0.068 / (1 + 0.09 * distance);
        const across = 0.062 / (1 + 0.46 * distance);
        const [tx, sx] = anchoredAxis(dx, along * Math.abs(dx) - across * Math.abs(dy), 0);
        const [ty, sy] = anchoredAxis(dy, along * Math.abs(dy) - across * Math.abs(dx), 0);
        const dw = edge * sx,
          dh = edge * sy;
        f.x += edge * tx - dw / 2;
        f.y += edge * ty - dh / 2;
        scaleX += dw / Math.max(f.w, 1);
        scaleY += dh / Math.max(f.h, 1);
      }
    }
    const w = Math.max(1, f.w),
      h = Math.max(1, f.h);
    frame.style.width = w + 'px';
    frame.style.height = h + 'px';
    this.scaleX = scaleX;
    this.scaleY = scaleY;
    frame.style.transform =
      'translate(' +
      f.x +
      'px,' +
      f.y +
      'px)' +
      (scaleX === 1 && scaleY === 1 ? '' : ' scale(' + scaleX + ',' + scaleY + ')');
    const contour = cssContour(w, h, f.r, this.smoothing);
    applyContour(frame, contour);
    if (this.to.tip === undefined) {
      // During lift the capsule lasts only a frame between two continuous
      // clips. Stay on that clip path for the rows and projected contact
      // to avoid compiling a new analytic clip shader on a faster reopen.
      // Changing the frame itself also changes antialiasing of the glass.
      this.viewport.style.cornerShape =
        this.smoothing > 0 && this.motion.goal && f.linger > 0 && contour.power === 2
          ? 'superellipse(1.0001)'
          : '';
    }
    const dark = this.container.dataset.theme === 'dark';
    const custom = f.drop > 0.012 || !!f.tip;
    // The closing shape reaches button size well before the DOM handoff.
    // Change substrate with the glass depth, independently of ownership.
    const source = this.to.attached && this.handoff?.glass?.options;
    const blend = source ? smooth(0, 0.56, f.depth) : 1;
    this.updateMaps(p, f, dark, source, blend);
    base.style.setProperty('--lg-menu-mix', blend);
    if (source) this.handoff.coat(back.pane, f.surface * (1 - blend));
    // The collapsing lobe has its own coverage, normal and reflection.
    // Never clip the ancestor of a sampled backdrop.
    if (custom) frame.style.borderRadius = '0';
    base.style.boxShadow = custom || dark ? 'none' : '';
    base.style.setProperty('--lg-surface', f.surface);
    if (source && f.linger > 0.003 && this.handoff.glass.size && this.handoff.glass.focus[2]) {
      const { x, y, width, height } = this.from;
      const contact = (this.contact ??= projectContact(this.viewport, true));
      // Correct the overlap of the two light planes just like their
      // undercoats. The calibrated symbol pulse can reach 84% opacity.
      const exposure = +this.handoff.glass.glow.style.opacity;
      const light = f.linger / Math.max(1e-5, 1 - exposure * f.source);
      const w = width * 1.18,
        h = height * 1.18;
      contact.draw(
        this.handoff.glass,
        {
          x: (x - f.x) * 0.65 + (width - w) / 2,
          y: (y - f.y) * 0.65 + (height - h) / 2,
          w,
          h,
        },
        light
      );
    } else if (this.contact) {
      this.contact.layer.remove();
      this.contact = null;
    }
    if (this.pull && f.linger > 0.003 && dark && !source) {
      const { x, y, width, height } = this.from;
      const wash = (this.afterLight ??= fadingSymbol(this.viewport));
      wash.opacity = (0.365 * f.linger).toFixed(3);
      wash.width = 1.12 * width + 'px';
      wash.height = 1.12 * height + 'px';
      wash.left = x - 0.06 * width - f.x + 'px';
      wash.top = y - 0.06 * height - f.y + 'px';
    } else if (this.afterLight) this.afterLight.opacity = 0;
    const projected = this.hasSymbol && this.handoff?.ink && f.iconLight > 0;
    if (this.hasSymbol) drawSymbol(this.symbol, f, this.from, projected, this.goal);
    if (this.pull && !this.to.attached && !this.hasSymbol && f.dots) {
      const fallback = Math.max(0, (f.dots - 0.58) / 0.42);
      f.source = Math.max(f.source, fallback);
      f.surface = 1 - f.source;
    }
    this.onFrame?.(p);
    frame.style.boxShadow = custom
      ? 'none'
      : '0 ' +
        (2 + 8 * f.depth) +
        'px ' +
        (14 + 26 * f.depth) +
        'px rgba(6,10,29,' +
        (0.08 + 0.075 * f.depth) * f.surface +
        ')';
    frame.style.visibility = p > 0 ? 'visible' : 'hidden';
    if (this.handoff) this.handoff.fade(f.source, projected, source ? f : null, this.from);
    else if (this.trigger) this.trigger.style.opacity = String(f.source);
    // Two half-opaque backdrops let a quarter of the unfiltered image
    // through, briefly undoing the shadow lift. Once the lens reaches
    // the dark button, keep coverage at 1 - s³ while its share s returns.
    const s = dark && source && !f.depth && !f.linger && f.surface ? f.source : 0;
    const coverage = 1 + s + s * s;
    back.pane.style.opacity = f.surface * coverage;
    const measured = this.pull && !this.to.reveal && dark;
    this.frost.style.opacity = measured ? 0 : f.surface * (0.06 * blend + 0.94 * f.depth ** 2);
    base.style.setProperty('--lg-depth', f.depth);
    back.resize(w, h);
    const gain = 0.7 + 0.3 * f.depth;
    // Exchange the extra coverage for less displacement, blur variance
    // and saturation. The returning button has already applied saturation
    // once to its share of the background.
    back.gain(source ? mix(source.refraction / this.reach / coverage, gain, blend) : gain);
    // Leave a sharp refracted shoulder. The independently masked frost
    // smooths only the interior without wiping out the edge displacement.
    // Measured on four static open frames. Blur the *source* before
    // bending it, otherwise the narrow image at the rim disappears.
    const compact = measured && !source ? 1 - smooth(0.34, 0.88, f.depth) : 0;
    const blur = measured ? 2.25 + 2.7 * f.depth : 2.25;
    const saturation = 1.18 + f.depth * 0.48;
    const chroma = source ? source.saturation - 1 : 0;
    const remaining = Math.max(0, 1 + chroma / (coverage * (1 + s * chroma)));
    const filter =
      backdropBlur(source ? mix(source.blur / Math.sqrt(coverage), blur, blend) : blur) +
      ' saturate(' +
      (source ? mix(remaining, saturation, blend) : saturation) +
      ') ' +
      this.filter +
      (compact ? ' contrast(' + (1 - 0.204 * compact).toFixed(4) + ')' : '');
    back.pane.style.backdropFilter = filter;
    shine.style.opacity = f.surface * 0.97;
    panel.style.opacity = f.content;
    // Keep focus blur constant in screen space while the type magnifies.
    // Optical softness belongs to the scaled glyphs. Applying the inverse
    // zoom to both terms provokes a costly cold filter pass in Chromium.
    const focusBlur = Math.hypot(f.blur / f.zoom, 0.63 * f.warp);
    panel.style.filter = focusBlur > 0.31 ? 'blur(' + focusBlur.toFixed(2) + 'px)' : 'none';
    panel.style.transform =
      'translate(' +
      ((w - this.destination.width) / 2 + f.inkX) +
      'px,' +
      ((h - this.destination.height) / 2 + f.inkY) +
      'px) scale(' +
      f.zoom +
      ')';
    if (f.warp > 0.003) {
      front.pane.style.display = 'block';
      this.viewport.style.maskImage = front.pane.style.maskImage = this.frost.style.maskImage;
      front.resize(w, h);
      front.gain(f.warp);
    } else {
      front.pane.style.display = 'none';
      this.viewport.style.maskImage = 'none';
    }
    frame.style.pointerEvents = this.goal && p > 0.65 ? 'auto' : 'none';
  }
  play(open, immediate = false) {
    this.goal = +open;
    if (!open || immediate || this.reduced.matches) this.lift = null;
    if (immediate || this.reduced.matches) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.edges = null;
      this.to = this.destination;
      if (this.landing) this.from = this.anchor;
      this.landing = null;
      this.motion.reset(this.goal);
      this.draw();
      this.onRest?.(open);
      return;
    }
    this.wake();
  }
  wake() {
    if (this.raf) return;
    this.time = this.clock.now();
    this.raf = this.clock.frame((t) => this.tick(t));
  }
  tick(now) {
    this.raf = 0;
    if (this.lift) {
      const { until, face } = this.lift;
      if (now < until) {
        this.raf = this.clock.frame((t) => this.tick(t));
        return;
      }
      const { x, y, width, height } = face.getBoundingClientRect();
      if (width && height) {
        const source = this.from;
        const scale = Math.min(width / source.width, height / source.height);
        this.from = {
          x,
          y,
          width,
          height,
          radius: Math.min(width / 2, height / 2, source.radius * scale),
        };
      }
      this.time = until;
      this.lift = null;
    }
    const dt = clamp((now - this.time) / 1000, 0, 0.065) * this.speed;
    this.time = now;
    this.motion.step(this.goal, dt);
    if (this.landing) {
      const from = {};
      let done = true;
      for (const k of edges) {
        const spring = this.landing[k];
        from[k] = spring.step(this.anchor[k], dt, 40, 0.94);
        if (spring.v || spring.x !== this.anchor[k]) done = false;
      }
      this.from = from;
      if (done || (!this.goal && this.progress.x <= 0.012)) {
        this.from = this.anchor;
        this.landing = null;
      }
    }
    if (this.edges) {
      const to = { ...this.destination };
      let done = true;
      for (const k of edges) {
        const spring = this.edges[k];
        to[k] = spring.step(this.destination[k], dt, 29, 0.86);
        if (spring.v || spring.x !== this.destination[k]) done = false;
      }
      this.to = to;
      if (done || (!this.goal && this.progress.x < 0.02)) this.edges = null;
    }
    this.draw();
    if (!this.edges && this.progress.x === this.goal && !this.progress.v) {
      this.onRest?.(!!this.goal);
    } else this.raf = this.clock.frame((t) => this.tick(t));
  }
  destroy() {
    cancelAnimationFrame(this.raf);
    this.frame.remove();
    this.symbol.remove();
  }
}
