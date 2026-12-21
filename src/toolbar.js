import { scaleOf } from './metrics.js';
import { Enhancement, element, restoreAttr, reduceMotion, activeIn, emit } from './dom.js';
import { GlassButton } from './button.js';
import { glassFor } from './glass.js';
import { fusionImages, fusionRim } from './fusion-surface.js';
import { autoLens, makeBackdrop } from './backdrop.js';
import { watchTheme } from './theme.js';
import { toolbarDuration, toolbarPose, toolbarRects, toolbarSpacing } from './toolbar-motion.js';
import { clamp } from './optics.js';
import { mix, smooth } from './trajectory.js';
import { white4x } from './white.js';
import { dismissMenuIn } from './menu.js';

const slots = (host) => Array.from(host.querySelectorAll(':scope > [data-lg-tools]'));
const buttons = (host) =>
  Array.from(host.querySelectorAll(':scope > :is(button,a,[role="button"])')).filter((el) => !el.hidden);
const rects = (group, rtl) =>
  buttons(group).map((el) => ({
    el,
    w: el.offsetWidth,
    h: el.offsetHeight,
    inset: rtl ? el.offsetLeft : group.offsetWidth - el.offsetLeft - el.offsetWidth,
  }));

// Each state owns its real controls. The common lens is present only
// during a morph or a contact that can unite adjacent buttons.
export class GlassToolbar extends Enhancement {
  constructor(host, { initial, theme = 'inherit', spacing = 9, speed = 1 } = {}) {
    super(host);
    this.groups = slots(host);
    if (!this.groups.length || this.groups.some((g) => !buttons(g).length))
      throw TypeError('Toolbar needs [data-lg-tools] groups with actions');
    this.byName = new Map(this.groups.map((g) => [g.dataset.lgTools, g]));
    if (this.groups.length !== this.byName.size) throw TypeError('Duplicate toolbar state');
    if (!Number.isFinite(speed) || !Number.isFinite(spacing))
      throw TypeError('Invalid toolbar parameters');
    this.speed = clamp(speed, 0.1, 3);
    this.spacing = clamp(spacing, 0, 60);
    this.motion = reduceMotion();
    this.media = matchMedia('(dynamic-range: high)');
    this.cls(host, 'lg-changing-toolbar');
    this.bindings = new Map();
    this.pressed = new Set();
    this.ink = new Map();
    this.undo.push(restoreAttr(host, 'data-lg-composing'));
    this.observe = new ResizeObserver(() => this.refresh());
    for (const group of this.groups) {
      for (const name of ['hidden', 'aria-hidden', 'inert', 'data-lg-visible'])
        this.undo.push(restoreAttr(group, name));
      group.hidden = false;
      this.observe.observe(group);
      for (const item of buttons(group)) {
        if (!item.hasAttribute('data-lg') && !glassFor(item)) {
          const b = new GlassButton(item, { theme });
          this.undo.push(() => b.destroy());
        }
      }
    }
    const layer = (this.lens = element('span', 'lg-toolbar-lens'));
    layer.setAttribute('aria-hidden', 'true');
    this.back = makeBackdrop(layer);
    this.rim = element('span', 'lg-toolbar-rim');
    layer.append(this.rim);
    host.prepend(layer);
    this.undo.push(() => layer.remove());
    this.active = this.byName.get(initial) || this.groups[0];
    this.finish();
    watchTheme(host, theme, this.events.signal, (appearance) => {
      this.dark = appearance === 'dark';
      this.refresh();
    });
    this.on(this.motion, 'change', () => this.finish());
    this.on(this.media, 'change', () => this.refresh());
    // Declarative child controls can be enhanced later in the same scan.
    queueMicrotask(() => this.refresh());
  }
  get value() {
    return this.active.dataset.lgTools;
  }
  finish() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.phase = null;
    this.fraction = 0;
    this.keep = null;
    this.lastPose = null;
    this.endPaint();
    for (const group of this.groups) {
      group.toggleAttribute('data-lg-visible', group === this.active);
      group.inert = group !== this.active;
      group.setAttribute('aria-hidden', String(group !== this.active));
    }
    if (this.restoreFocus) {
      this.restoreFocus = false;
      buttons(this.active)
        .find((b) => !b.matches(':disabled,[aria-disabled="true"]'))
        ?.focus({ preventScroll: true });
    }
  }
  endPaint() {
    for (const el of this.pressed) el.removeAttribute('data-lg-lit');
    this.pressed.clear();
    this.host.removeAttribute('data-lg-composing');
    this.lens.hidden = true;
    this.lens.style.removeProperty('width');
    this.lens.style.removeProperty('height');
    this.lastKey = null;
    for (const anim of this.ink.values()) anim.cancel();
    this.ink.clear();
  }
  refresh() {
    if (this.dead) return;
    this.unit = scaleOf(this.host);
    this.rtl = getComputedStyle(this.host).direction === 'rtl';
    for (const group of this.groups)
      for (const el of buttons(group)) {
        const g = glassFor(el);
        if (!g || this.bindings.has(g)) continue;
        const previous = g.onMotion;
        const fn = () => {
          previous?.();
          if (this.active === group && !this.phase && !this.contactFrame) {
            this.contactFrame = requestAnimationFrame(() => {
              this.contactFrame = 0;
              if (!this.phase && !this.dead) this.contact();
            });
          }
        };
        g.onMotion = fn;
        this.bindings.set(g, () => {
          if (g.onMotion === fn) g.onMotion = previous;
        });
      }
    if (this.phase) {
      this.measure();
      this.sample(this.elapsed);
    } else this.contact();
  }
  measure() {
    this.many = rects(this.pair, this.rtl);
    this.single = rects(this.one, this.rtl);
  }
  start(pair, one) {
    this.pair = pair;
    this.one = one;
    this.measure();
    for (const g of this.groups) {
      const visible = g === pair || g === one;
      g.toggleAttribute('data-lg-visible', visible);
      g.inert = true;
      g.setAttribute('aria-hidden', String(g !== this.active));
    }
  }
  pull(target, fraction) {
    const other = this.byName.get(target);
    if (this.dead || this.motion.matches || !other || other === this.active) return;
    if (this.phase !== 'pull') {
      if (buttons(this.active).length !== 1 || buttons(other).length < 2) return;
      this.finish();
      this.start(other, this.active);
      this.phase = 'pull';
    }
    this.fraction = clamp(fraction, 0, 1);
    this.sample(0);
  }
  cancelPull() {
    if (this.phase === 'pull') this.animate('cancel');
  }
  show(name, { immediate = false } = {}) {
    const next = this.byName.get(name);
    if (this.dead || !next) return;
    if (next === this.active) {
      if (immediate) this.finish();
      else this.cancelPull();
      return;
    }
    const prev = this.active;
    const a = buttons(prev).length,
      b = buttons(next).length;
    const fromPull = this.phase === 'pull' && next === this.pair;
    const reverse =
      this.phase && !fromPull && this.lastPose && (this.one === next || this.pair === next);
    this.keep = reverse ? this.lastPose : null;
    if (!fromPull) this.fraction = 0;
    this.restoreFocus ||= prev.contains(activeIn(this.host));
    dismissMenuIn(prev);
    this.active = next;
    if (immediate || this.motion.matches || !a || !b || !this.host.offsetWidth) {
      this.finish();
    } else if (Math.min(a, b) === 1 && a !== b) {
      this.start(a > b ? prev : next, a > b ? next : prev);
      this.animate(a > b ? 'merge' : 'split');
    } else {
      // A replacement with equal action counts has no pinch-off.
      this.start(prev, next);
      this.animate('swap');
    }
    emit(this.host, 'glasstoolbar', { value: this.value, previous: prev.dataset.lgTools });
  }
  animate(mode) {
    cancelAnimationFrame(this.raf);
    this.phase = mode;
    let last = performance.now();
    this.elapsed = 0;
    this.sample(0);
    const draw = (t) => {
      const next = this.elapsed + clamp(t - last, 0, 65) * this.speed;
      last = t;
      if (next >= (toolbarDuration[mode] || 260)) this.finish();
      else {
        this.sample(next);
        this.raf = requestAnimationFrame(draw);
      }
    };
    this.raf = requestAnimationFrame(draw);
  }
  // Animate the real buttons, with the pointer disabled during handoff.
  // WAAPI cancellation restores authored inline transforms and transitions.
  label(item, shape, alpha, blur) {
    const el = item.el;
    const dx = (item.inset + item.w / 2 - shape.inset - shape.w / 2) * (this.rtl ? -1 : 1);
    const frame = {
      transform: 'translateX(' + dx + 'px)',
      opacity: clamp(alpha, 0, 1),
      filter: blur > 0.25 ? 'blur(' + blur + 'px)' : 'none',
    };
    let anim = this.ink.get(el);
    if (!anim) {
      anim = el.animate([frame, frame], { duration: 1000, fill: 'both' });
      anim.pause();
      anim.currentTime = 0;
      this.ink.set(el, anim);
    } else anim.effect.setKeyframes([frame, frame]);
  }
  sample(time) {
    this.elapsed = time;
    const many = this.many,
      one = this.single;
    if (!many?.length || !one?.length) return;
    if (this.phase === 'swap') {
      const t = smooth(0, 260, time);
      const next = t > 0.5;
      const active = next ? one : many;
      const other = next ? many : one;
      const f = next ? 1 - t : t;
      for (const el of other) this.label(el, el, 0, 0);
      const shapes = active.map((a, i) => {
        const b = other[i + other.length - active.length] || other[0];
        const s = { inset: mix(a.inset, b.inset, f), w: mix(a.w, b.w, f), h: mix(a.h, b.h, f) };
        this.label(a, s, 1 - 2 * f, 12 * f);
        return s;
      });
      this.paint(shapes);
      return;
    }
    const pose = toolbarPose(this.phase, time, this.fraction);
    if (this.keep) {
      // Reverse from the exact in-flight outline, including any thin neck.
      const t = smooth(0, 159, time);
      for (const k of ['w', 'h', 'inset'])
        pose.primary[k] = mix(this.keep.primary[k], pose.primary[k], t);
      for (const k of ['reach', 'lobeWidth', 'lobeHeight', 'pair', 'pairBlur', 'solo', 'soloBlur'])
        pose[k] = mix(this.keep[k], pose[k], t);
    }
    this.lastPose = pose;
    const shapes = toolbarRects(pose, many, one);
    const main = shapes.at(-1);
    for (let i = 0; i < many.length; i++) {
      const extra = i < many.length - 1;
      const alpha = pose.pair * (extra ? smooth(0, 42, pose.lobeHeight) : 1);
      this.label(many[i], shapes[i], alpha, pose.pairBlur + (extra ? 1.6 * (1 - alpha) : 0));
    }
    this.label(one[0], main, pose.solo, pose.soloBlur);
    const radius = this.spacing * toolbarSpacing(this.phase, time, this.fraction);
    pose.spacing = this.keep ? mix(this.keep.spacing, radius, smooth(0, 159, time)) : radius;
    this.paint(shapes, pose.spacing);
  }
  contact() {
    const items = buttons(this.active);
    if (
      items.length < 2 ||
      !items.some((el) => glassFor(el)?.face) ||
      items.some((el) => el.getAttribute('aria-expanded') === 'true')
    ) {
      if (this.host.hasAttribute('data-lg-composing')) this.endPaint();
      return;
    }
    this.paint(
      rects(this.active, this.rtl).map((s) => {
        const m = glassFor(s.el)?.face;
        s.el.toggleAttribute('data-lg-lit', !!m);
        if (!m) return s;
        this.pressed.add(s.el);
        const w = s.w * m[0];
        return {
          w,
          h: s.h * m[3],
          inset: s.inset + (s.w - w) * 0.5 + (this.rtl ? 1 : -1) * m[4],
          y: m[5],
        };
      })
    );
  }
  paint(controls, spacing = this.spacing) {
    const items = controls.filter((s) => s.w > 0.5 && s.h > 0.5);
    if (!items.length) return;
    // Size the maps around the current lobes, including overshoot and
    // the smooth union's extra reach. Integer padding keeps texels aligned.
    const gap = 2 + Math.ceil(items.length < 2 ? 0 : items.length === 2 ? spacing / 2 : spacing);
    const pad = gap - Math.floor(Math.min(...items.map((s) => s.inset)));
    const w = Math.ceil(Math.max(...items.map((s) => s.inset + s.w))) + pad + gap;
    const h =
      Math.ceil(Math.max(...items.map((s) => s.h * (s.scaleY || 1) + Math.abs(s.y || 0) * 2))) + gap * 2;
    const shapes = items.map((s) => ({
      x: this.rtl ? pad + s.inset : w - pad - s.inset - s.w,
      y: (h - s.h) / 2 + (s.y || 0),
      w: s.w,
      h: s.h,
      r: s.h * 0.5,
      matrix: s.scaleY && s.scaleY !== 1 ? [1, 0, 0, s.scaleY, 0, 0] : undefined,
    }));
    const moving = !!this.phase;
    const key = JSON.stringify([
      this.dark,
      this.unit,
      moving,
      pad,
      w,
      h,
      shapes,
      spacing,
      this.media.matches,
      devicePixelRatio,
    ]);
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.host.dataset.lgComposing = '';
    this.lens.hidden = false;
    this.lens.style.insetInlineEnd = -pad + 'px';
    this.lens.style.width = w + 'px';
    this.lens.style.height = h + 'px';
    const maps = fusionImages(w, h, shapes, spacing, 12, 0.55, this.dark, moving, this.unit);
    const lens = autoLens();
    this.back(lens, maps.vector, 20, 2, 1.18, w, h, this.dark, maps.coverage);
    this.back.pane.style.maskSize = '100% 100%';
    this.back.pane.style.maskImage = 'url("' + maps.coverage + '")';
    this.back.pane.style.background = this.dark
      ? 'transparent'
      : 'linear-gradient(120deg,#fff3,#ffffff0f,#ffffff20)';
    const hdr = !this.dark && this.media.matches;
    this.rim.style.background = hdr ? 'url("' + white4x + '") center/cover' : 'white';
    this.rim.style.opacity = hdr ? 0.6 : 1;
    fusionRim(this.back, this.rim, lens, this.dark, maps.mask);
  }
  destroy() {
    if (this.dead) return;
    this.restoreFocus = false;
    this.finish();
    this.observe.disconnect();
    cancelAnimationFrame(this.contactFrame);
    for (const off of this.bindings.values()) off();
    this.bindings.clear();
    super.destroy();
  }
}
