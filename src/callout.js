import { clockFor } from './timeline.js';
import { scaleOf, rimMetrics } from './metrics.js';
import { element, reduceMotion } from './dom.js';
import { cssContour, applyContour } from './contour.js';
import { autoLens, makeBackdrop } from './backdrop.js';
import { clamp, fieldAt, makeMaps, menuOffset } from './optics.js';
import { mix, trajectory, smooth } from './trajectory.js';

// Time, scale, opacity. There is a VFR gap before the first visible
// frame. The leading-edge origin and the arrow pivot are distinct.
export const appear = trajectory([
  [0, 0.43, 0],
  [42, 0.637, 0.61],
  [65, 0.692, 0.7],
  [82, 0.747, 0.77],
  [98, 0.83, 0.84],
  [115, 0.888, 0.91],
  [133, 0.935, 0.95],
  [150, 0.966, 0.98],
  [167, 0.984, 0.996],
  [183, 1, 1],
  [217, 1.012, 1],
  [250, 1.013, 1],
  [317, 1.005, 1],
  [417, 1, 1],
]);
export const disappear = trajectory([
  [0, 1, 1],
  [17, 0.961, 0.958],
  [33, 0.88, 0.87],
  [52, 0.773, 0.743],
  [68, 0.65, 0.61],
  [85, 0.54, 0.48],
  [102, 0.446, 0.369],
  [118, 0.35, 0.271],
  [135, 0.273, 0.21],
  [152, 0.21, 0.14],
  [168, 0.15, 0.085],
  [202, 0.076, 0.026],
  [235, 0.03, 0],
]);

export function calloutBounds(
  rect,
  w,
  h,
  view,
  { side = 'auto', margin = 10, align = 'center', radius = 28 } = {},
  unit = 1
) {
  const tipHeight = 12 * unit;
  const top = view.y + margin,
    bottom = view.y + view.height - margin;
  const above = rect.y - top - 2,
    below = bottom - rect.y - rect.height - 2;
  const up = side === 'top' || (side === 'auto' && below < h + tipHeight && above > below);
  const room = up ? above : below;
  const center = rect.x + rect.width / 2;
  const preferred =
    align === 'start' ? rect.x : align === 'end' ? rect.x + rect.width - w : center - w / 2;
  const x = clamp(preferred, view.x + margin, view.x + view.width - margin - w);
  // A tall form or keyboard may leave no space beside the anchor. In
  // that case retain scrolling content and suppress the misleading tip.
  const tip = room >= Math.min(44 * unit, h) + tipHeight && w >= 74 * unit ? tipHeight : 0;
  const maxHeight = Math.max(1, tip ? room - tip : bottom - top);
  const height = Math.max(1, Math.min(h, maxHeight));
  const y = clamp(up ? rect.y - height - tip - 2 : rect.y + rect.height + 2, top, bottom - height - tip);
  const guard = Math.min(45 * unit, height * 0.5 + 13 * unit, w / 2);
  const arrow = clamp(Math.round(center - x), guard, w - guard);
  return {
    x,
    y,
    width: w,
    height,
    maxHeight,
    tip,
    arrow,
    up,
    radius: Math.min(w / 2, height / 2, radius),
  };
}

// One distance field covers the body, shoulders and point. Applying
// independent masks to a rotated square would double the highlight at
// the seam and refract the same background twice.
export function calloutField({ width, height, tip, up, arrow }, { span, power }) {
  const sign = up ? 1 : -1;
  const shoulder = 16.5 * (tip / 12),
    blendDepth = 14 * (tip / 12);
  return (x, y) => {
    const yy = up ? y : y - tip;
    const base = fieldAt(x, yy, width, height, span, power);
    const depth = up ? height - yy : yy;
    if (!tip) return base;
    const u = Math.abs(x - arrow) / shoulder;
    if (depth > blendDepth || u >= 1) return base;
    const slope = ((6 * u * (1 - u) * tip) / shoulder) * Math.sign(x - arrow);
    const n = Math.hypot(1, slope);
    const blend = 1 - smooth(0, blendDepth, depth);
    const dx = mix(base.nx, slope / n, blend),
      dy = mix(base.ny, sign / n, blend);
    const normal = Math.hypot(dx, dy) || 1;
    return {
      d: mix(base.d, (depth + tip * (1 - smooth(0, 1, u))) / n, blend),
      nx: dx / normal,
      ny: dy / normal,
    };
  };
}

export function calloutPose(open, ms, to, rtl = false) {
  const [scale, opacity] = (open ? appear : disappear).at(ms);
  const anchorX = open ? (rtl ? to.width : 0) : to.arrow;
  const anchorY = open ? to.height * 0.61 : to.height + to.tip;
  return {
    scale,
    opacity,
    dx: (1 - scale) * anchorX,
    dy: (1 - scale) * (to.up ? anchorY : to.height + to.tip - anchorY),
  };
}

// The blue track reflected at the top and bottom of the same callout
// constrains a much steeper outer shoulder. Keep the broad profile in
// the middle, so the dark panel still transmits the local colour.
export function calloutOffset(d, width, depth = 19.47, ny = -1) {
  // A smooth normal weighting joins the asymmetric upper (13.5pt) and
  // lower (7pt) bends to the original side profile, including the tip.
  const extra = ny * ny * (10.25 - 3.25 * ny) * menuOffset(d, width, (depth * 6.5) / 19.47);
  return (36 * menuOffset(d, width, depth) + extra) / 49.5;
}

// Shares GlassMenu's native popover, focus, scroll and dismissal handling.
// The source stays visible. Only the floating material changes size.
export class CalloutSurface {
  constructor(layer, panel, { speed = 1, onRest }) {
    this.panel = panel;
    this.container = layer;
    this.clock = clockFor(layer);
    this.onRest = onRest;
    this.reduced = reduceMotion();
    this.speed = clamp(speed, 0.1, 3);
    this.progress = { x: 0 };
    this.goal = 0;
    this.frame = element('div', 'lg-morph-frame lg-callout');
    this.viewport = element('div', 'lg-morph-viewport');
    this.shine = element('div', 'lg-morph-shine');
    this.shine.setAttribute('aria-hidden', 'true');
    layer.append(this.frame);
    this.back = makeBackdrop(this.frame);
    // An anchored popover has a second lens for ink. Tint only the
    // standalone callout's backdrop, never that temporary lens.
    this.back.pane.classList.add('lg-callout-backdrop');
    this.back.pane.setAttribute('aria-hidden', 'true');
    this.viewport.append(panel);
    this.frame.append(this.shine, this.viewport);
  }
  configure(from, to) {
    this.unit = scaleOf(this.container);
    this.from = from;
    this.to = to;
    this.rtl = getComputedStyle(this.panel).direction === 'rtl';
    this.draw();
  }
  draw() {
    if (!this.to) return;
    const { width: w, height, up, tip, arrow, radius, x, y } = this.to;
    const h = height + tip;
    const dark = this.container.dataset.theme === 'dark';
    const key = [w, h, tip, arrow, up, dark, radius, devicePixelRatio, this.unit].join('/');
    if (this.key !== key) {
      this.key = key;
      const contour = cssContour(w, height, radius);
      const maps = makeMaps(
        w,
        h,
        contour.span,
        Math.min(19, height / 3),
        devicePixelRatio,
        false,
        contour.power,
        false,
        {
          field: calloutField(this.to, contour),
          ...rimMetrics(this.unit),
          key: 'callout/' + key,
          pull: true,
          depth: 19.47 * this.unit,
          offset: dark ? calloutOffset : undefined,
          rimShift: dark ? 0.125 * this.unit : 0,
          neutralRim: true,
        }
      );
      const lens = autoLens(),
        graded = dark && lens === 'svg';
      // Calibrated on the blue selector and green switch behind the
      // landscape callout. Preserve colour through the specular shoulder.
      this.back(
        lens,
        maps.vector,
        Math.min((dark ? 49.5 : 36) * this.unit, height * (dark ? 0.62 : 0.48)),
        graded ? 3 : 7,
        graded ? 1 : 1.32,
        w,
        h,
        false,
        maps.coverage
      );
      this.back.tone(graded ? { gray: 0.2195, color: 0.4762, base: 25.724 } : null, maps.mask);
      this.frame.toggleAttribute('data-lg-graded', graded);
      const style = this.back.pane.style;
      style.maskImage = 'url("' + maps.coverage + '")';
      style.maskSize = '100% 100%';
      this.shine.style.maskImage = 'url("' + maps.mask + '")';
      this.frame.style.width = w + 'px';
      this.frame.style.height = h + 'px';
      this.viewport.style.top = (up ? 0 : tip) + 'px';
      this.viewport.style.bottom = (up ? tip : 0) + 'px';
      applyContour(this.viewport, contour);
    }
    const { opacity, scale, dx, dy } = this.pose || calloutPose(true, 0, this.to, this.rtl);
    this.progress.x = opacity;
    this.frame.style.visibility = opacity > 0 ? 'visible' : 'hidden';
    // A free-standing callout enters from the recorded leading edge.
    this.frame.style.transform = 'translate(' + (x + dx) + 'px,' + (y + dy) + 'px) scale(' + scale + ')';
    this.shine.style.opacity =
      this.back.pane.style.opacity =
      this.viewport.style.opacity =
        String(opacity);
  }
  seek(open, ms) {
    this.pose = calloutPose(open, ms, this.to, this.rtl);
    this.draw();
  }
  play(open, immediate = false) {
    const curve = open ? appear : disappear;
    const origin = this.pose;
    const fresh = !origin || (open ? origin.opacity === 0 : origin.opacity === 1 && origin.scale === 1);
    this.goal = +open;
    cancelAnimationFrame(this.raf);
    const start = this.clock.now();
    const tick = (now) => {
      const t =
        immediate || this.reduced.matches ? curve.duration : Math.max(0, (now - start) * this.speed);
      this.pose = calloutPose(open, t, this.to, this.rtl);
      if (!fresh && t < curve.duration) {
        // Reversals blend the displacement, size and opacity from the
        // current pose, so neither pivot moves the first frame.
        const p = open ? (this.pose.scale - 0.43) / 0.57 : (1 - this.pose.scale) / 0.97;
        const end = calloutPose(open, curve.duration, this.to, this.rtl);
        for (const key of ['dx', 'dy', 'scale', 'opacity'])
          this.pose[key] = mix(origin[key], end[key], key === 'opacity' ? clamp(p, 0, 1) : p);
      }
      this.draw();
      if (t < curve.duration) this.raf = this.clock.frame(tick);
      else {
        this.raf = 0;
        this.onRest(open);
      }
    };
    tick(start);
  }
  destroy() {
    cancelAnimationFrame(this.raf);
    this.back.dispose();
    this.frame.remove();
  }
}
