import { clockFor } from './timeline.js';
import { bindControlLight } from './control-light.js';
import { makeBackdrop } from './backdrop.js';
import { pressLength } from './metrics.js';
import { TabFlex } from './tab-flex.js';
import { Droplet, liftTimeScale } from './droplet.js';
import { dropletLens } from './droplet-optics.js';
import { clamp } from './optics.js';
import { smooth } from './trajectory.js';
import { illumination, Spring, liftLayer } from './motion.js';
import { white4x } from './white.js';
import { disabled, restoreAttr } from './dom.js';
import { LiquidGlass, glassFor } from './glass.js';

// CSS px at unit scale. The navigation rail with Search has its own
// measured height, independent of the larger standalone selector.
export const selectorGeometry = Object.freeze({ bar: 64, rest: 56, held: 78 });

// At rest the first/last cap and the outer cap share a centre. Derive the
// width from that constraint, even when the search accessory tucks the tabs
// inward. On narrow rails move the end slots in just enough to fit a circle.
export function tabGeometry(w, h, count, bar = false) {
  const slot = w / count;
  const inset = bar ? Math.min((10 * h) / 62, 0.04 * w) : 0;
  const pitch = Math.min(
    (w - 2 * inset) / count,
    count > 1 ? Math.max(slot / 2, (w - h) / (count - 1)) : w
  );
  const height = (selectorGeometry.rest * h) / selectorGeometry.bar;
  const width = Math.max(1, w - (count - 1) * pitch - (h - height));
  return { pitch, width, height };
}

export class GlassTabs {
  constructor(host, { selected = 0, peak = 2.4, activateOnSelect = false, glass = true } = {}) {
    const children = Array.from(host.children).filter(
      (el) => !el.matches('[data-liquid-glass],[data-glass-light]')
    );
    const buttons = (this.buttons = children.filter((el) => el.matches('button')));
    if (!buttons.length || buttons.length !== children.length)
      throw TypeError('Use equally spaced button children');
    if (!Number.isInteger(selected) || !buttons[selected]) throw RangeError('Invalid selection');
    this.host = host;
    this.clock = clockFor(host);
    this.panes = buttons.map((b) => {
      const id = b.getAttribute('aria-controls');
      return id ? host.getRootNode().getElementById?.(id) : null;
    });
    this.selected = selected;
    this.peak = clamp(peak, 1, 4);
    this.rate = 1;
    this.position = new Spring(selected);
    this.vertical = new Spring();
    this.pressure = new Spring();
    this.bar = host.hasAttribute('data-lg-rail');
    this.droplet = new Droplet(true, this.bar ? 1.68 : 1);
    this.flex = new TabFlex(this);
    this.contrast = matchMedia('(prefers-contrast: more), (forced-colors: active)');
    this.holdUntil = 0;
    this.sliding = false;
    this.events = new AbortController();
    const { signal } = this.events;
    // A segmented control has a plain track. Only the moving lens
    // reflects light. A tab bar also has a glass plate under the lens.
    this.segment = host.classList.contains('lg-segment');
    if (!this.segment) bindControlLight(host, signal, host, peak);
    this.media = matchMedia('(dynamic-range: high)');
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.restore = [];
    this.hadStyle = host.hasAttribute('style');
    const padding = host.style.getPropertyValue('--lg-tab-padding');
    this.restore.push(() => {
      if (this.padding && host.style.getPropertyValue('--lg-tab-padding') === this.padding)
        host.style.setProperty('--lg-tab-padding', padding);
    });
    if (glass && !glassFor(host)) {
      this.plate = new LiquidGlass(host, {
        variant: 'regular',
        bezel: 14,
        blur: 13,
        saturation: 1.38,
        refraction: 19,
        shine: 0.61,
        peak,
        ...(glass === true ? {} : glass),
        interactive: false,
      });
      this.plate.root.style.zIndex = '-2';
    }
    for (const pane of this.panes) if (pane) this.restore.push(restoreAttr(pane, 'hidden'));
    this.showPane(selected);
    const set = (el, key, value) => {
      const old = el.style[key];
      el.style[key] = value;
      this.restore.push(() => {
        if (el.style[key] === value) el.style[key] = old;
      });
    };
    if (getComputedStyle(host).position === 'static') set(host, 'position', 'relative');
    if (getComputedStyle(host).zIndex === 'auto') set(host, 'zIndex', '0');
    set(host, 'touchAction', 'pan-y');
    const make = (css) => {
      const s = document.createElement('span');
      s.style.cssText =
        'display:block;pointer-events:none;position:absolute;left:0;top:50%;border-radius:999px;' + css;
      s.setAttribute('aria-hidden', 'true');
      host.append(s);
      return s;
    };
    this.inset = make('z-index:-1;background:#0508129e;');
    this.inset.dataset.glassInset = '';
    // The pane and light already inherit the capsule. A second overflow
    // clip makes Chromium drop the pane's centre mask under nonuniform scale.
    this.lens = make('z-index:3;opacity:0;box-shadow:0 4px 12px #05051130;');
    this.lens.dataset.glassSelector = '';
    this.backdrop = makeBackdrop(this.lens, true);
    this.backdrop.pane.style.background = 'linear-gradient(#ffffff26,#ffffff0b,#ffffff20)';
    this.rim = make('z-index:4;opacity:0;mask-size:100% 100%');
    if (!this.segment) this.light = illumination(this.lens);
    // Keep the current spring pose on a tap, including rapid reversals.
    // Motion starts on pointerdown but only the release commits a change.
    const lift = (index) => {
      this.holdUntil = this.clock.now() + 76;
      this.needsLift = true;
      this.sliding = !this.position.settled(index);
    };
    let forwarded;
    const activate = (index) => {
      this.select(index);
      if (!activateOnSelect || disabled(buttons[index])) return;
      // An application can rely on its existing click handler. Avoid
      // treating that forwarded click as a fresh keyboard activation.
      forwarded = buttons[index];
      try {
        forwarded.click();
      } finally {
        forwarded = undefined;
      }
    };
    buttons.forEach((button, i) => {
      const old = button.getAttribute('aria-pressed');
      this.restore.push(() =>
        old === null ? button.removeAttribute('aria-pressed') : button.setAttribute('aria-pressed', old)
      );
      button.addEventListener(
        'click',
        (e) => {
          if (e.detail === 0 && button !== forwarded && !disabled(button)) {
            lift(i);
            this.select(i);
          }
        },
        { signal }
      );
    });
    this.mark(selected);
    const nearest = (e, elastic = false) => {
      // A compact tab bar can supply its own pointer anchor while unfolding.
      const anchored = this.anchorIndex?.(e);
      if (anchored != null) return anchored;
      const r = host.getBoundingClientRect();
      const [a, , , , x] = this.segment || !this.flex.size ? [1, 0, 0, 1, 0] : this.flex.matrix;
      const local = ((e.clientX - r.left) / r.width - 0.5) * host.clientWidth;
      const sign = this.rtl ? -1 : 1;
      let raw = (buttons.length - 1) * 0.5 + (sign * (local - x)) / (a * this.pitch);
      // Aim at the hit tab's centre even when pressing its edge. Blend
      // from relative motion to absolute tracking within half a slot.
      if (this.pointer !== undefined) {
        const dx = e.clientX - this.startX;
        if (Math.abs(dx) <= 3) return this.startIndex;
        const travel = dx - Math.sign(dx) * 3;
        const offset = (sign * travel * host.clientWidth) / (r.width * a * this.pitch);
        const t = Math.min(1, 2 * Math.abs(offset));
        const origin = this.startIndex + offset;
        raw = origin + (raw - origin) * t * t * (3 - 2 * t);
      }
      const goal = clamp(raw, 0, buttons.length - 1);
      // The segment can overshoot its endpoint a few pixels during the
      // gesture, without inventing a selectable index outside the row.
      if ((this.segment || this.bar) && elastic && !this.motion.matches) {
        const extra = Math.min(0.25, (this.bar ? 5.5 : 10) / Math.max(1, this.pitch));
        return goal + extra * Math.tanh(7 * (raw - goal));
      }
      return goal;
    };
    host.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0 || !e.isPrimary || this.pointer !== undefined) return;
        const hit = buttons.indexOf(e.target.closest('button'));
        const index = this.anchorIndex?.(e) ?? (hit < 0 ? Math.round(nearest(e)) : hit);
        if (disabled(buttons[index])) return;
        host.setPointerCapture(e.pointerId);
        this.pointer = e.pointerId;
        this.flex.pull = [0, 0];
        this.startX = e.clientX;
        this.startY = e.clientY;
        this.startIndex = index;
        this.pullY = 0;
        lift(index);
        this.dragTo = index;
        this.mark(index);
        this.paint();
        this.wake();
      },
      { signal }
    );
    host.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== this.pointer) return;
        if (Math.abs(e.clientX - this.startX) > 3) this.sliding = false;
        this.dragTo = nearest(e, true);
        if (!this.segment) this.flex.move(e);
        if (this.segment) this.pullY = Math.tanh((e.clientY - this.startY) / 72);
        this.mark(Math.round(this.dragTo));
        this.wake();
      },
      { signal }
    );
    host.addEventListener(
      'pointerup',
      (e) => {
        if (e.pointerId !== this.pointer) return;
        const next = Math.round(nearest(e));
        this.pointer = undefined;
        if (next !== this.startIndex) this.sliding = false;
        activate(next);
      },
      { signal }
    );
    const cancel = (e) => {
      if (this.pointer === undefined || (e.pointerId !== undefined && e.pointerId !== this.pointer))
        return;
      this.pointer = undefined;
      this.holdUntil = 0;
      this.sliding = false;
      this.needsLift = false;
      this.mark(this.selected);
      this.wake();
    };
    host.addEventListener('pointercancel', cancel, { signal });
    host.addEventListener('lostpointercapture', cancel, { signal });
    window.addEventListener('blur', cancel, { signal });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) cancel({});
      },
      { signal }
    );
    host.addEventListener(
      'keydown',
      (e) => {
        const i = buttons.indexOf(e.target);
        if (i < 0) return;
        const dx = this.rtl ? -1 : 1;
        const next = { ArrowLeft: i - dx, ArrowRight: i + dx, Home: 0, End: buttons.length - 1 }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        let index = clamp(next, 0, buttons.length - 1);
        const step = e.key === 'Home' ? 1 : e.key === 'End' ? -1 : next < i ? -1 : 1;
        while (buttons[index] && disabled(buttons[index])) index += step;
        if (!buttons[index]) return;
        buttons[index].focus();
        lift(index);
        activate(index);
      },
      { signal }
    );
    this.motion.addEventListener('change', () => this.wake(), { signal });
    this.media.addEventListener('change', () => this.refresh(), { signal });
    this.contrast.addEventListener('change', () => this.paint(), { signal });
    this.observer = new ResizeObserver(() => this.refresh());
    this.observer.observe(host);
    this.refresh();
  }
  mark(index) {
    if (disabled(this.buttons[index])) index = this.selected;
    if (this.marked === index) return;
    this.marked = index;
    this.buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
  }
  showPane(index) {
    this.panes.forEach((pane, i) => {
      if (pane) pane.hidden = index !== i;
    });
  }
  select(index, { silent = false } = {}) {
    if (this.dead) return;
    if (!Number.isInteger(index) || !this.buttons[index]) throw RangeError('Invalid selection');
    if (disabled(this.buttons[index])) index = this.selected;
    const changed = this.selected !== index;
    this.mark(index);
    this.selected = index;
    this.showPane(index);
    this.wake();
    if (changed && !silent)
      this.host.dispatchEvent(new CustomEvent('glassselect', { detail: { index }, bubbles: true }));
  }
  refresh() {
    const { clientWidth, clientHeight } = this.host;
    if (!clientWidth || !clientHeight || this.dead) return;
    const css = getComputedStyle(this.host);
    const w = pressLength(clientWidth, parseFloat(css.width));
    const h = pressLength(clientHeight, parseFloat(css.height));
    const { segment } = this;
    const u = h / selectorGeometry.bar;
    this.rtl = css.direction === 'rtl';
    this.slot = w / this.buttons.length;
    this.flex.resize(w, h);
    const unit = h / 62;
    const caps = tabGeometry(w, h, this.buttons.length, this.bar);
    this.pitch = segment ? this.slot : caps.pitch;
    if (!segment && !this.bar && this.host.classList.contains('lg-tabs')) {
      const pad = Math.max(0, (w - this.buttons.length * this.pitch) / 2);
      if (pad > 0 || this.padding) {
        this.padding = pad + 'px';
        this.host.style.setProperty('--lg-tab-padding', this.padding);
      }
    }
    const segmentUnit = h / 32;
    this.segmentUnit = segmentUnit;
    this.h = segment ? 48 * segmentUnit : this.bar ? (221 / 3) * unit : selectorGeometry.held * u;
    this.w = segment
      ? Math.round(this.slot + Math.min(24 * segmentUnit, this.slot * 0.48))
      : this.flex.heldWidth(this.h, (this.buttons.length - 1) * this.pitch);
    this.restW = segment ? Math.max(1, this.slot - 4 * segmentUnit) : caps.width;
    this.restH = segment ? Math.max(1, h - 4 * segmentUnit) : caps.height;
    this.backdrop.pane.style.background = 'transparent';
    this.rim.dataset.glassRim = '';
    // ResizeObserver may echo the initial layout after the shared map
    // cache has moved on to other controls. Reuse the installed filter.
    const mapKey = [
      segment,
      this.w,
      this.h,
      this.restW,
      this.restH,
      h,
      this.flex.heldHeight,
      devicePixelRatio,
    ].join('/');
    if (this.mapKey !== mapKey) {
      this.refract = dropletLens(
        this.backdrop,
        this.lens,
        this.rim,
        segment ? 'segment' : 'tab',
        this.w,
        this.h,
        this.restW,
        this.restH,
        segment ? segmentUnit : u,
        segment ? h : this.flex.heldHeight,
        h
      );
      this.mapKey = mapKey;
    }
    for (const el of [this.lens, this.rim]) {
      el.style.width = this.w + 'px';
      el.style.height = this.h + 'px';
    }
    this.rim.style.background =
      !segment && this.media.matches ? 'url("' + white4x + '") center/cover' : 'white';
    this.inset.style.width = this.restW + 'px';
    this.inset.style.height = this.restH + 'px';
    this.paint();
  }
  paint() {
    if (!this.w) return;
    liftLayer(
      this.host,
      this.pointer !== undefined,
      this.needsLift || this.pressure.x || this.pressure.v
    );
    const p = clamp(this.pressure.x, 0, 1);
    // The last small oscillations already belong to the solid selection.
    // Clear the nearly transparent lens before the first return crest.
    const coverage = p * smooth(0.16, 0.45, p);
    const half = this.flex.size.width * 0.5;
    const relative =
      (this.position.x + 0.5 - this.buttons.length / 2) * this.pitch * (this.rtl ? -1 : 1);
    const [offset, shift] = this.flex.paint(p, relative);
    const x = half + offset;
    // Lift controls glass coverage, not the selector's momentum. Both
    // layers share the same squeeze even after the lens has faded out.
    const stretch = this.motion.matches ? 0 : this.droplet.strain;
    const dy = this.segment ? this.vertical.x * p : 0;
    const wide = 1 + 0.82 * stretch - 0.077 * Math.abs(dy);
    const tall = 1 - stretch + 0.16 * Math.abs(dy);
    const sx = wide * (1 - (1 - p) * (1 - this.restW / this.w));
    const sy = tall * (1 - (1 - p) * (1 - this.restH / this.h));
    const y = 'px,calc(-50% + ' + (dy * 4 + shift) + 'px))';
    this.inset.style.transform =
      'translate(' +
      (x - this.restW / 2) +
      y +
      (wide === 1 && tall === 1 ? '' : ' scale(' + wide + ',' + tall + ')');
    this.inset.style.opacity = this.segment ? clamp(1 - 1.3 * coverage, 0, 1) : 1 - coverage;
    this.lens.style.transform = this.rim.style.transform =
      'translate(' + (x - this.w / 2) + y + ' scale(' + sx + ',' + sy + ')';
    // Opacity on an ancestor would isolate the live backdrop mid-lift.
    this.lens.style.opacity = coverage > 0 ? 1 : 0;
    this.backdrop.pane.style.opacity = coverage;
    this.lens.style.boxShadow = '0 4px 12px rgb(5 5 17 / ' + 0.19 * coverage + ')';
    const gap = ((this.buttons.length - 1) * this.pitch) / 2 - Math.abs(relative);
    this.refract(p, gap, (this.flex.size.height * (this.flex.scaleY ?? 1)) / (this.h * sy));
    this.rim.style.opacity = coverage * (this.segment ? 0.51 : this.media.matches ? this.peak / 4 : 1);
    this.light?.paint(0.055 * coverage, false, 1);
    this.onPaint?.(x, p);
    this.flex.paintInk(coverage, sx, sy, offset, dy * 4);
  }
  wake() {
    if (this.dead) return;
    // A hidden popover may receive an initial selection before its first
    // layout. There is no slot pitch yet, and no visible travel to animate.
    if (!this.w || this.motion.matches) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.vertical.reset(0);
      this.droplet.reset();
      this.flex.state.reset();
      this.position.reset(this.pointer === undefined ? this.selected : this.dragTo);
      this.pressure.reset(this.pointer === undefined ? 0 : 1);
      this.needsLift = false;
      this.sliding = false;
      this.holdUntil = 0;
      this.paint();
      return;
    }
    if (!this.frame) {
      this.time = this.clock.now();
      this.frame = this.clock.frame((t) => this.tick(t));
    }
  }
  tick(t) {
    this.frame = 0;
    const elapsed = (Math.max(0, t - this.time) / 1000) * clamp(this.rate, 0.1, 2);
    // A slow first frame must not swallow the entire slide. As soon as
    // the finger drags, use real time again for direct manipulation.
    const sliding = this.sliding;
    const dt = sliding ? Math.min(elapsed, 1 / 30) : elapsed;
    this.time = t;
    const tracking = this.pointer !== undefined || sliding;
    const held = tracking || t < this.holdUntil || !!this.needsLift;
    const goal = this.pointer !== undefined ? this.dragTo : this.selected;
    const flexing = !this.segment && this.flex.step(held, dt);
    if (this.pointer === undefined) this.pullY = 0;
    const pull = this.pullY || 0;
    if (this.segment) this.vertical.step(pull, dt, held ? 42 : 22, 0.83);
    this.pressure.step(
      +held,
      dt / liftTimeScale,
      this.segment ? (held ? 47 : 38) : held ? 102 : 18,
      this.segment ? 0.82 : 1
    );
    if (this.pressure.x > 0.9) this.needsLift = false;
    const previous = this.position.x;
    if (sliding) {
      this.position.step(goal, dt, 30, 0.91);
      if (Math.abs(this.position.x - goal) < 0.003 && Math.abs(this.position.v) < 0.45) {
        this.position.reset(goal);
        this.sliding = false;
      }
    } else this.position.step(goal, dt, held ? 51 : 25, held ? 0.9 : 0.73);
    // Derive strain from the actual motion in the same units for both
    // taps and drags. Droplet preserves phase even for very fast throws.
    const pitch = this.slot / (this.segment ? this.segmentUnit : 1);
    const dx = (this.position.x - previous) * pitch * (this.rtl ? -1 : 1);
    // A move and a release can arrive in one paint interval. Feed in
    // the remaining travel while the lens lands, even on such a flick.
    this.droplet.move(tracking ? dx : dx * clamp(this.pressure.x, 0, 1), dt, tracking);
    this.paint();
    if (
      flexing ||
      this.droplet.moving ||
      this.position.x !== goal ||
      this.position.v ||
      (this.segment && (this.vertical.v || this.vertical.x !== pull)) ||
      this.pressure.x !== +held ||
      this.pressure.v ||
      (held && this.pointer === undefined)
    )
      this.frame = this.clock.frame((now) => this.tick(now));
  }
  destroy() {
    if (this.dead) return;
    this.dead = true;
    if (this.pointer !== undefined && this.host.hasPointerCapture(this.pointer))
      this.host.releasePointerCapture(this.pointer);
    this.events.abort();
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    liftLayer(this.host, false);
    this.flex.clear();
    this.lens.remove();
    this.rim.remove();
    this.inset.remove();
    this.restore.forEach((fn) => fn());
    this.plate?.destroy();
    if (!this.hadStyle && !this.host.style.length && this.host.hasAttribute('style'))
      this.host.removeAttribute('style');
  }
}
