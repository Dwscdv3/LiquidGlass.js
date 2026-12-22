import { scaleOf } from './metrics.js';
import { Enhancement, element, restoreAttr, reduceMotion, activeIn, emit } from './dom.js';
import { GlassButton } from './button.js';
import { glassFor, materialFade } from './glass.js';
import { projectContact } from './contact-light.js';
import { FusionSurface } from './fusion-surface.js';
import { GlassConnections } from './connections.js';
import { buttonMaterial, defaults } from './settings.js';
import { watchTheme } from './theme.js';
import { toolbarDuration, toolbarPose, toolbarRects, toolbarSpacing } from './toolbar-motion.js';
import { clamp } from './optics.js';
import { mix, smooth } from './trajectory.js';
import { dismissMenuIn } from './menu.js';

const slots = (host) => Array.from(host.querySelectorAll(':scope > [data-lg-tools]'));
const action = ':is(button,a,[role="button"]):not([hidden])';
const buttons = (host) => Array.from(host.querySelectorAll(':scope > ' + action));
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
    this.cls(host, 'lg-changing-toolbar');
    this.ink = new Map();
    this.undo.push(restoreAttr(host, 'data-lg-composing'));
    this.observe = new ResizeObserver(() => this.refresh());
    this.contacts = [];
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
      // A pressure gesture only needs a shared surface when neighbours
      // actually touch. Keep each real control's light, ink and hit area.
      if (buttons(group).length > 1 && this.spacing) {
        const joined = new GlassConnections(group, {
          theme,
          spacing: this.spacing,
          contactOnly: true,
          orientation: 'horizontal',
          selector: ':scope:not([inert]) > ' + action + ':not([aria-expanded="true"])',
        });
        this.contacts.push(joined);
        this.undo.push(() => joined.destroy());
      }
    }
    const layer = (this.lens = element('span', 'lg-toolbar-lens'));
    layer.setAttribute('aria-hidden', 'true');
    this.material = new FusionSurface(layer, true);
    this.undo.push(() => this.material.destroy());
    host.prepend(layer);
    this.undo.push(() => layer.remove());
    this.active = this.byName.get(initial) || this.groups[0];
    this.finish();
    watchTheme(host, theme, this.events.signal, (appearance) => {
      this.dark = appearance === 'dark';
      this.refresh();
    });
    this.on(this.motion, 'change', () => this.finish());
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
    this.departing = null;
    this.endPaint();
    for (const group of this.groups) {
      group.toggleAttribute('data-lg-visible', group === this.active);
      group.inert = group !== this.active;
      group.setAttribute('aria-hidden', String(group !== this.active));
    }
    for (const joined of this.contacts) joined.refresh();
    if (this.restoreFocus) {
      this.restoreFocus = false;
      buttons(this.active)
        .find((b) => !b.matches(':disabled,[aria-disabled="true"]'))
        ?.focus({ preventScroll: true });
    }
  }
  endPaint() {
    this.transfer(0);
    this.contact?.layer.remove();
    this.contact = null;
    this.host.removeAttribute('data-lg-composing');
    this.lens.hidden = true;
    this.lens.style.removeProperty('width');
    this.lens.style.removeProperty('height');
    for (const anim of this.ink.values()) anim.cancel();
    this.ink.clear();
  }
  refresh() {
    if (this.dead) return;
    this.unit = scaleOf(this.host);
    this.rtl = getComputedStyle(this.host).direction === 'rtl';
    if (this.phase) {
      this.measure();
      this.sample(this.elapsed);
    } else for (const joined of this.contacts) joined.refresh();
  }
  measure() {
    this.many = rects(this.pair, this.rtl);
    this.single = rects(this.one, this.rtl);
  }
  start(pair, one) {
    this.transfer(0);
    this.pair = pair;
    this.one = one;
    this.measure();
    const origin = this.active === one ? this.many : this.single;
    this.departing = origin.map((item, i) => {
      const glass = glassFor(item.el);
      return {
        glass,
        face: this.phase ? null : glass?.face,
        item,
        index: origin === this.single ? -1 : i,
        joined: item.el.hasAttribute('data-lg-joined'),
      };
    });
    for (const g of this.groups) {
      const visible = g === pair || g === one;
      g.toggleAttribute('data-lg-visible', visible);
      g.inert = true;
      g.setAttribute('aria-hidden', String(g !== this.active));
    }
    for (const joined of this.contacts) joined.refresh();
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
    let last = this.clock.now();
    this.elapsed = 0;
    this.sample(0);
    const draw = (t) => {
      const next = this.elapsed + clamp(t - last, 0, 65) * this.speed;
      last = t;
      if (next >= (toolbarDuration[mode] || 260)) this.finish();
      else {
        this.sample(next);
        this.raf = this.clock.frame(draw);
      }
    };
    this.raf = this.clock.frame(draw);
  }
  // Animate only the label. A blur or fractional opacity on the whole
  // button would also flatten the live lens when it returns.
  // WAAPI cancellation restores authored inline transforms and transitions.
  label(item, shape, alpha, blur) {
    const el = item.el.querySelector(':scope > [data-glass-content]') || item.el;
    const dx = (item.inset + item.w / 2 - shape.inset - shape.w / 2) * (this.rtl ? -1 : 1);
    const frame = {
      transform: shape.lift
        ? 'translate(' + dx + 'px,' + shape.y + 'px) scale(' + shape.lift + ')'
        : 'translateX(' + dx + 'px)',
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
  // A pressed action can already touch its neighbour at pointerup. The
  // measured toolbar path starts at rest, so blend in from that live pose.
  carry(shapes, time) {
    if (this.phase === 'pull' || !this.departing?.some((s) => s.face)) return 0;
    // When the press already joined two actions, the travelling lobe
    // must catch up before the initial stretch relaxes.
    const joined = this.departing.some((s) => s.joined);
    const held = 1 - (joined ? smooth(0, 146, time) ** 2 : smooth(0, 115, time));
    if (!held) return 0;
    for (const { item, face, index } of this.departing || []) {
      if (!face) continue;
      const shape = shapes.at(index);
      if (!shape) continue;
      const [sx, , , sy, tx, ty] = face;
      const inset = item.inset + (item.w * (1 - sx)) / 2 + (this.rtl ? tx : -tx);
      shape.w = mix(shape.w, item.w * sx, held);
      shape.h = mix(shape.h, item.h * sy, held);
      shape.inset = mix(shape.inset, inset, held);
      shape.y = ty * held;
      shape.lift = [mix(1, sx, held), mix(1, sy, held)];
    }
    return held;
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
    const held = this.carry(shapes, time);
    const main = shapes.at(-1);
    for (let i = 0; i < many.length; i++) {
      const extra = i < many.length - 1;
      const alpha = pose.pair * (extra ? smooth(0, 42, pose.lobeHeight) : 1);
      this.label(many[i], shapes[i], alpha, pose.pairBlur + (extra ? 1.6 * (1 - alpha) : 0));
    }
    this.label(one[0], main, pose.solo, pose.soloBlur);
    const radius = this.spacing * toolbarSpacing(this.phase, time, this.fraction);
    pose.spacing = this.keep ? mix(this.keep.spacing, radius, smooth(0, 159, time)) : radius;
    if (held) pose.spacing = mix(pose.spacing, this.spacing, held);
    this.paint(shapes, pose.spacing);
  }
  // Once the lobes have separated, let their own lenses and shadows
  // take over during the settling motion. The caption keeps its trajectory.
  transfer(amount) {
    if (!amount && !this.returning) return;
    if (!this.returning)
      this.returning = buttons(this.active).map(glassFor).filter(Boolean).map(materialFade);
    for (const fade of this.returning) fade(amount || 1);
    this.material.fade(1 - amount);
    if (!amount) this.returning = null;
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
      2 *
      (Math.ceil(Math.max(...items.map((s) => (s.h * (s.scaleY || 1)) / 2 + Math.abs(s.y || 0)))) + gap);
    const shapes = items.map((s) => ({
      x: this.rtl ? pad + s.inset : w - pad - s.inset - s.w,
      y: (h - s.h) / 2 + (s.y || 0),
      w: s.w,
      h: s.h,
      r: s.h * 0.5,
      matrix: s.scaleY && s.scaleY !== 1 ? [1, 0, 0, s.scaleY, 0, 0] : undefined,
    }));
    const duration = toolbarDuration[this.phase] || 260;
    const amount = Number.isFinite(duration) ? smooth(duration - 88, duration, this.elapsed) : 0;
    this.transfer(amount);
    this.host.dataset.lgComposing = amount ? 'returning' : '';
    this.lens.hidden = false;
    this.lens.style.insetInlineEnd = -pad + 'px';
    this.lens.style.width = w + 'px';
    this.lens.style.height = h + 'px';
    this.material.render(
      w,
      h,
      shapes,
      this.unit,
      {
        ...buttonMaterial,
        dark: this.dark,
        spacing,
        bezelWidth: buttonMaterial.bezel,
        smoothing: defaults.cornerSmoothing,
      },
      true
    );
    const fade = 1 - smooth(36, 226, this.elapsed);
    const lit =
      fade && this.departing?.find((s) => s.glass?.focus[2] && items.includes(controls.at(s.index)));
    if (lit) {
      const shape = shapes[items.indexOf(controls.at(lit.index))];
      const contact = (this.contact ??= projectContact(this.material.root));
      contact.draw(lit.glass, shape, fade, this.material);
    } else if (this.contact) this.contact.layer.style.opacity = 0;
  }
  destroy() {
    if (this.dead) return;
    this.restoreFocus = false;
    this.finish();
    this.observe.disconnect();
    super.destroy();
  }
}
