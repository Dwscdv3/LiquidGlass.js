import { scaleOf, rimMetrics } from './metrics.js';
import { makeBackdrop, autoLens, observeBlur } from './backdrop.js';
import { cssContour } from './contour.js';
import { clamp, makeMaps } from './optics.js';
import { white4x } from './white.js';
import { action, element, Enhancement, uid } from './dom.js';
import { Spring, bindSurface } from './motion.js';

const sheetMapStep = 62;
const panelBlur = 18;
const panelRefraction = 18;

function scopedProperties(owner, names) {
  const style = owner.host.style;
  const initial = names.map((name) => [
    name,
    style.getPropertyValue(name),
    style.getPropertyPriority(name),
  ]);
  const absent = !owner.host.hasAttribute('style');
  owner.undo.push(() => {
    for (const [name, value, priority] of initial) {
      if (value) style.setProperty(name, value, priority);
      else style.removeProperty(name);
    }
    if (absent && !style.length) owner.host.removeAttribute('style');
  });
  return (name, value) => style.setProperty(name, value);
}

// Apply the displacement to the panel itself. Clipping an intermediate
// background layer can cut it off from the page behind a scrolling host.
export class PanelOptics {
  constructor(owner, options, layer) {
    const host = (this.host = owner.host);
    this.layer = layer;
    this.radius = layer ? options.radius : undefined;
    this.alert = owner.alert;
    this.innerScroll = !!owner.scrollport;
    const set = scopedProperties(owner, [
      '--lg-panel-field',
      '--lg-panel-shape',
      '--lg-panel-span',
      '--lg-panel-radius',
      '--lg-panel-mask',
      '--lg-panel-light',
      '--lg-panel-scroll',
    ]);
    this.set = (name, value) => {
      if (layer && name !== '--lg-panel-field') layer.style.setProperty(name, value);
      if (!layer || (name !== '--lg-panel-mask' && name !== '--lg-panel-light')) set(name, value);
    };
    // A docked panel may have no artwork behind it. Its local rim still
    // needs the same contour and mask, but no displacement or blur probe.
    this.refraction = options.refraction ?? panelRefraction;
    if (this.refraction) this.field = makeBackdrop(layer ?? host, 0, false);
    else this.set('--lg-panel-field', 'initial');
    // A fixed panel owns its material. Press feedback belongs to its
    // controls, so a drag in a list never stretches the entire sidebar.
    if (!layer)
      this.contact = bindSurface(
        host,
        owner.motion,
        owner.events.signal,
        this.alert ? 0.1 : 0.075,
        (e) => owner.opened && !owner.sheet?.drag && !e.target.closest('.lg-grip'),
        options
      );
    const media = matchMedia('(dynamic-range: high)');
    const light = () =>
      this.set('--lg-panel-light', media.matches ? 'url("' + white4x + '") center/cover' : 'white');
    light();
    owner.on(media, 'change', light);
    // An inner scrollport keeps the glass and highlight stationary. Only
    // bottom sheets have a gesture controller that already handles resize.
    if (!owner.sheet) {
      if (!layer && !this.innerScroll)
        owner.on(host, 'scroll', () => this.set('--lg-panel-scroll', host.scrollTop + 'px'), {
          passive: true,
        });
      owner.on(window, 'resize', () => this.refresh());
    }
    this.observer = new ResizeObserver((entries) => {
      this.sampling?.record(entries);
      this.refresh();
    });
    this.observer.observe(host, layer ? { box: 'border-box' } : undefined);
    if (this.field && (layer || this.innerScroll) && autoLens() === 'svg')
      this.sampling = observeBlur(layer ?? host, this.observer, panelBlur);
    owner.undo.push(() => {
      this.observer.disconnect();
      this.sampling?.remove();
      this.field?.dispose();
    });
  }
  refresh() {
    const host = this.host;
    if (!this.layer && !host.open) return;
    if (this.layer) {
      if (!host.parentNode) return this.layer.remove();
      if (
        host.parentNode !== this.layer.parentNode ||
        !(host.compareDocumentPosition(this.layer) & Node.DOCUMENT_POSITION_FOLLOWING)
      )
        host.parentNode.append(this.layer);
    }
    // Anchors and backdrop-filter both use the outer box. clientWidth
    // leaves a straight, unfiltered strip under classic scrollbar gutters.
    const w = this.layer ? host.offsetWidth : host.clientWidth,
      h = this.layer ? host.offsetHeight : host.clientHeight;
    // A collapsed panel has no drawable rim. Hiding its sibling also
    // restarts an authored entrance animation when the panel reopens.
    if (this.layer && this.layer.hidden !== !(w && h)) this.layer.hidden = !(w && h);
    if (!w || !h) return;
    if (this.layer) {
      const style = getComputedStyle(host);
      const visibility = style.visibility === 'visible' ? '' : style.visibility;
      if (this.layer.style.visibility !== visibility) this.layer.style.visibility = visibility;
      if (this.layer.style.zIndex !== style.zIndex) this.layer.style.zIndex = style.zIndex;
      // Never freeze a transient animation sample on the sibling. The
      // app can animate the pair with a common ancestor or CSS timeline.
      const opacity = style.opacity === '1' || host.getAnimations().length ? '' : style.opacity;
      if (this.layer.style.opacity !== opacity) this.layer.style.opacity = opacity;
      if (this.sampling)
        this.appliedBlur = parseFloat(style.backdropFilter.match(/blur\(([^)]*)\)/)?.[1]);
    }
    this.prepare(w, h, scaleOf(host));
  }
  prepare(w, h, scale) {
    const moving = this.moving;
    const dark = (this.alert || this.innerScroll) && this.host.dataset.theme === 'dark';
    const band = moving ? Math.round(h / sheetMapStep) * sheetMapStep : h;
    // Use the same height for the key and the raster. In a short viewport
    // the corner or bevel can change before the next band boundary.
    const maxRadius = this.radius ?? 36 * scale;
    const mapHeight = moving && band - sheetMapStep / 2 >= 4 * maxRadius ? band : h;
    // Dragging already has a tight raster budget. Read the inherited blur
    // when returning to a resting detent, including changes during the drag.
    const limit = moving ? Infinity : (this.sampling?.limit(this.appliedBlur) ?? Infinity);
    const key = [w, scale, mapHeight, devicePixelRatio, !!moving, dark, limit].join('/');
    this.field?.resize(w, h);
    if (this.key === key) return;
    const radius = this.layer ? Math.min(maxRadius, w / 2, h / 2) : Math.min(maxRadius, w / 7, h / 3);
    const { span, power } = cssContour(w, h, radius);
    // Reuse the same raster in either direction instead of encoding the
    // first height visited in each band. Only snap where even the shortest
    // height leaves room for two full shoulders and the bevel. feImage
    // itself always covers the live box, and settled sheets use exact maps.
    const ratio = Math.min(
      dark ? 3 : 1.5,
      devicePixelRatio,
      Math.sqrt((moving ? 34000 : dark ? 950000 : 230000) / (w * mapHeight))
    );
    // Match the edge depth of the larger default sheet. A fixed 18 px
    // displacement almost disappears under the blurred translucent fill.
    const unit = this.innerScroll ? scale : 1;
    const bevel = Math.min(24 * unit, h / 4);
    const depth = 16.25 * unit;
    const maps = makeMaps(w, mapHeight, span, bevel, ratio, false, power, false, {
      neutralRim: true,
      maskOnly: !this.field,
      pull: dark && this.innerScroll,
      depth,
      // Keep at least eight samples across the bent edge without resizing
      // the sharp reflection, even at the strongest blur.
      vectorScale: Math.max(limit, 8 / (dark ? depth : bevel)),
      ...rimMetrics(scale),
    });
    // A failed idle raster must stay retryable at the same size on show.
    this.set('--lg-panel-radius', radius + 'px');
    this.set('--lg-panel-span', span + 'px');
    this.set('--lg-panel-shape', power === 2 ? 'round' : 'superellipse(' + Math.log2(power) + ')');
    if (this.field) {
      this.field(autoLens(), maps.vector, this.refraction * unit, panelBlur, 1.52, w, h);
      this.set('--lg-panel-field', this.field.pane.style.backdropFilter);
    }
    this.set('--lg-panel-mask', 'url("' + maps.mask + '")');
    this.key = key;
  }
}

// A persistent panel can be a native scroller, be hidden by :empty, or
// replace every child while navigating. Keep the filter definitions and
// reflection out of the host, and let CSS track the actual border box.
// Appending at the end preserves adjacent selectors between layout slots.
export class GlassPanel extends Enhancement {
  constructor(host, { radius = 20, theme = 'inherit', refraction = panelRefraction } = {}) {
    super(host);
    if (!Number.isFinite(radius) || radius < 0) throw RangeError('Invalid panel radius');
    if (!Number.isFinite(refraction) || refraction < 0) throw RangeError('Invalid panel refraction');
    if (!['inherit', 'auto', 'dark', 'light'].includes(theme)) throw RangeError('Unknown panel theme');
    if (host instanceof HTMLDialogElement) throw TypeError('Use GlassDialog for a native dialog');
    this.cls(host, 'lg-panel');
    const layer = element('span', 'lg-panel-optics');
    layer.setAttribute('aria-hidden', 'true');
    if (theme !== 'inherit') {
      this.attr(host, 'data-lg-theme', theme);
      layer.dataset.lgTheme = theme;
    }
    if (CSS.supports('width:anchor-size(width)')) {
      const anchor = '--' + uid('panel');
      const names = getComputedStyle(host).anchorName || host.style.anchorName;
      scopedProperties(this, ['anchor-name'])(
        'anchor-name',
        names && names !== 'none' ? names + ', ' + anchor : anchor
      );
      layer.style.positionAnchor = anchor;
    }
    host.parentNode?.append(layer);
    this.undo.push(() => layer.remove());
    try {
      this.optics = new PanelOptics(this, { radius, refraction }, layer);
      this.refresh();
      // Local overrides and stacking changes need not resize the host.
      // Inspect only its own attributes. Never observe content or scrolling.
      const changes = new MutationObserver(() => this.refresh());
      changes.observe(host, { attributes: true, attributeFilter: ['style', 'class'] });
      this.undo.push(() => changes.disconnect());
      for (const type of ['animationend', 'animationcancel', 'transitionend', 'transitioncancel'])
        this.on(host, type, (event) => {
          if (event.target === host) this.refresh();
        });
    } catch (error) {
      this.destroy();
      throw error;
    }
  }
  refresh() {
    if (!this.dead) this.optics.refresh();
  }
}

// Keep the header in its original form. Its containing block is the dialog,
// so it remains fixed as the rest of the form scrolls underneath.
export function sheetScroll(owner) {
  const { host } = owner;
  const content = element('div', 'lg-sheet-scroll');
  content.append(...host.childNodes);
  host.append(content);
  owner.undo.push(() => {
    if (content.parentNode === host) content.replaceWith(...content.childNodes);
  });
  return content;
}

export class SheetGesture {
  constructor(owner) {
    const host = (this.host = owner.host);
    this.owner = owner;
    this.set = scopedProperties(owner, ['--lg-sheet-height', '--lg-sheet-depth', '--lg-sheet-down']);
    const grip = (this.grip = action('', 'lg-grip'));
    grip.setAttribute('aria-label', '调整面板高度');
    this.content = sheetScroll(owner);
    host.prepend(grip);
    this.height = new Spring(0);
    this.down = new Spring(0);
    owner.undo.push(() => {
      this.stop();
      host.removeEventListener('wheel', this.wheel);
      grip.remove();
    });
    const on = (type, func) => owner.on(grip, type, func);
    on('click', (event) => {
      if (!event.detail || !this.dragged)
        owner.detent(host.dataset.detent === 'medium' ? 'large' : 'medium');
    });
    on('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        owner.detent(e.key === 'ArrowUp' ? 'large' : 'medium');
      }
    });
    on('pointerdown', (e) => this.start(e));
    on('pointermove', (e) => this.move(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      on(type, (e) => this.release(e));
    // Precompute the standard sheet's vector and reflection textures while
    // idle. The first real layout still checks author sizes, scale and theme.
    let idle;
    this.prepareWhenIdle = () => {
      if (owner.dead || owner.kind !== 'sheet' || !window.requestIdleCallback || idle != null) return;
      idle = requestIdleCallback(() => {
        idle = undefined;
        if (host.open || !host.isConnected || host.closest('[hidden]')) return;
        const scale = scaleOf(host);
        const width = Math.min(innerWidth - 18, Math.round(548 * scale));
        this.measure();
        if (width > 0) owner.optics.prepare(width, Math.round(this.target()), scale);
      });
    };
    this.prepareWhenIdle();
    owner.undo.push(() => {
      if (idle != null) cancelIdleCallback(idle);
    });
    const resize = () => {
      if (host.open) {
        this.reset();
        owner.optics.refresh();
      } else this.prepareWhenIdle();
    };
    owner.on(window, 'resize', resize);
    if (window.visualViewport) owner.on(window.visualViewport, 'resize', resize);
    owner.on(window, 'blur', () => {
      if (this.drag) this.release({ pointerId: this.drag.id, type: 'blur' });
    });
    owner.on(owner.motion, 'change', resize);
    // First upward scroll expands the panel before scrolling its contents.
    this.wheel = (e) => {
      if (e.deltaY < 2 || this.drag || e.ctrlKey || e.target.closest('textarea,input,select')) return;
      if (e.cancelable) e.preventDefault();
      owner.detent('large');
    };
    owner.on(
      host,
      'touchstart',
      (e) => {
        this.pan =
          e.touches.length === 1 && !e.target.closest('button,textarea,input,select')
            ? e.touches[0].clientY
            : null;
      },
      { passive: true }
    );
    owner.on(
      host,
      'touchmove',
      (e) => {
        if (this.pan == null || this.drag || host.dataset.detent !== 'medium' || e.touches.length !== 1)
          return;
        if (this.pan - e.touches[0].clientY > 14) {
          this.pan = null;
          owner.detent('large');
        }
      },
      { passive: true }
    );
  }
  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    const drag = this.drag;
    this.drag = null;
    if (drag && this.grip.hasPointerCapture(drag.id)) this.grip.releasePointerCapture(drag.id);
    this.owner.optics.moving = false;
  }
  measure() {
    const H = window.visualViewport?.height || innerHeight;
    this.large = Math.max(86, H - 38);
    this.medium = Math.min(this.large, Math.round(H * 0.52));
  }
  reset() {
    this.stop();
    this.measure();
    this.syncDetent();
    if (this.owner.kind !== 'sheet') {
      this.host.style.removeProperty('--lg-sheet-height');
      this.medium = Math.min(this.medium, this.host.scrollHeight + 2);
    }
    this.height.reset(this.target());
    this.down.reset();
    this.paint();
  }
  target() {
    return this.host.dataset.detent === 'medium' ? this.medium : this.large;
  }
  syncDetent() {
    const medium = this.host.dataset.detent === 'medium';
    if (medium === this.expandable) return;
    this.expandable = medium;
    this.grip.setAttribute('aria-expanded', String(!medium));
    // A non-passive listener blocks native wheel scrolling even when its
    // callback returns immediately. Only the medium sheet can consume it.
    if (medium) this.host.addEventListener('wheel', this.wheel, { passive: false });
    else this.host.removeEventListener('wheel', this.wheel);
  }
  paint() {
    const h = this.height.x;
    const depth = clamp((h - this.medium) / Math.max(1, this.large - this.medium), 0, 1);
    this.set('--lg-sheet-height', h.toFixed(2) + 'px');
    this.set('--lg-sheet-depth', depth.toFixed(3));
    this.set('--lg-sheet-down', this.down.x.toFixed(2) + 'px');
  }
  start(e) {
    if (!e.isPrimary || e.button !== 0 || this.host.dataset.state === 'closing') return;
    this.stop();
    // Take over the remaining entrance offset when the grip is caught
    // mid-flight, without teleporting it to the final detent.
    if (this.owner.animation) {
      const top = this.host.getBoundingClientRect().top;
      this.owner.animation.cancel();
      this.owner.animation = null;
      this.down.reset(this.down.x + top - this.host.getBoundingClientRect().top);
      this.paint();
    }
    this.grip.setPointerCapture(e.pointerId);
    const time = performance.now();
    this.drag = {
      id: e.pointerId,
      y: e.clientY,
      h: this.height.x - this.down.x,
      time,
      start: time,
      last: e.clientY,
      v: 0,
    };
    this.dragged = false;
    this.owner.optics.moving = true;
  }
  move(e) {
    const drag = this.drag;
    if (drag?.id !== e.pointerId) return;
    const dy = e.clientY - drag.y;
    if (Math.abs(dy) > 4) this.dragged = true;
    if (!this.dragged) return;
    const now = performance.now();
    drag.v = (e.clientY - drag.last) / Math.max(8, now - drag.time);
    drag.time = now;
    drag.last = e.clientY;
    const raw = drag.h - dy;
    const h = clamp(raw, this.medium, this.large);
    this.height.reset(h);
    this.down.reset(raw < h ? h - raw : Math.max(-20, (h - raw) * 0.12));
    this.paint();
  }
  release(e) {
    const drag = this.drag;
    if (drag?.id !== e.pointerId) return;
    this.drag = null;
    const dy = e.clientY - drag.y;
    const time = performance.now();
    const v = time - drag.time > 110 ? 0 : drag.v * 0.4 + (0.6 * dy) / Math.max(8, time - drag.start);
    if (e.type === 'pointerup' && this.dragged) {
      // A deliberate flick can travel through both detents. Pausing before
      // release lets the sheet rest at medium even after a long drag.
      const flick = v > 0.72 && dy > 95 && drag.h - dy - v * 420 < this.medium;
      const dismiss =
        this.down.x > Math.min(132, this.medium * 0.32) || (this.down.x > 27 && v > 0.74) || flick;
      if (dismiss && this.owner.dismissible) {
        this.owner.close('cancel', false, '0 ' + this.down.x + 'px');
        if (!this.owner.opened) return;
      }
      const next =
        Math.abs(dy) > 30 || Math.abs(v) > 0.48
          ? dy > 0
            ? 'medium'
            : 'large'
          : this.height.x < (this.medium + this.large) / 2
            ? 'medium'
            : 'large';
      this.owner.detent(next);
    } else this.snap();
  }
  snap() {
    // A closed sheet can change detents after its initial preparation.
    // Read the final target once when idle. Otherwise showModal loads
    // the old mask before the click handler builds the new one.
    if (!this.host.open) {
      this.prepareWhenIdle();
      return;
    }
    this.syncDetent();
    if (this.drag) return;
    const target = this.target();
    if (this.owner.motion.matches || (this.height.x === target && !this.down.x)) {
      this.height.reset(target);
      this.down.reset();
      this.owner.optics.moving = false;
      this.paint();
      this.owner.optics.refresh();
      return;
    }
    if (this.raf) return;
    this.owner.optics.moving = true;
    let last = this.owner.clock.now();
    const tick = (now) => {
      const dt = clamp((now - last) / 1000, 0, 0.065);
      last = now;
      const h = this.target();
      this.height.step(h, dt, 26, 0.88);
      this.down.step(0, dt, 27, 0.8);
      const rest =
        Math.abs(this.height.x - h) < 0.12 &&
        Math.abs(this.down.x) < 0.12 &&
        Math.abs(this.height.v) < 4 &&
        Math.abs(this.down.v) < 4;
      if (rest) {
        this.height.reset(h);
        this.down.reset();
        this.raf = 0;
        this.owner.optics.moving = false;
      } else this.raf = this.owner.clock.frame(tick);
      this.paint();
      if (rest) this.owner.optics.refresh();
    };
    this.raf = this.owner.clock.frame(tick);
  }
}
