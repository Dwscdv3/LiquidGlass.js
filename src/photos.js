import { Enhancement, element, action, emit, reduceMotion } from './dom.js';
import { glyph, symbols } from './symbols.js';
import { GlassButton } from './button.js';
import { clamp } from './optics.js';
import { Spring } from './motion.js';
import { applyContour, cssContour, radiusOf } from './contour.js';

export function contained(width, height, iw, ih) {
  const scale = Math.min(width / Math.max(1, iw), height / Math.max(1, ih));
  return { x: (width - iw * scale) / 2, y: (height - ih * scale) / 2, w: iw * scale, h: ih * scale };
}
export function zoomAround({ zoom, x, y }, next, anchorX, anchorY, frame) {
  const w = frame.w + 2 * frame.x,
    h = frame.h + 2 * frame.y;
  const dx = Math.max(0, (frame.w * next - w) / 2),
    dy = Math.max(0, (frame.h * next - h) / 2);
  const scale = next / zoom;
  return {
    zoom: next,
    x: dx ? clamp(anchorX + (x - anchorX) * scale, -dx, dx) : 0,
    y: dy ? clamp(anchorY + (y - anchorY) * scale, -dy, dy) : 0,
  };
}
// Project the most recent movement, ignoring stale momentum and brief
// touch jitter. Returning toward the starting image can cancel a long drag.
export function photoCommit(distance, extent, velocity, vertical) {
  if (Math.abs(distance) < (vertical ? 28 : 23)) return false;
  const projectedSpeed = clamp(velocity * Math.sign(distance), -2.4, 2.4);
  const cutoff = extent * (vertical ? 0.17 : 0.21);
  return Math.abs(distance) + projectedSpeed * 110 > cutoff || projectedSpeed > (vertical ? 0.68 : 0.6);
}
const average = (a, b) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
  d: Math.hypot(a.x - b.x, a.y - b.y),
});
const lerp = (a, b, t) => a + (b - a) * t;
const reset = () => ({ x: 0, y: 0, zoom: 1 });
const paths = {
  close: symbols.close,
  previous: symbols.back,
  next: symbols.forward,
  zoom: 'M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0 M7.5 10.5h6M10.5 7.5v6',
};
function command(kind, label) {
  const node = action('', 'lg-photo-' + kind);
  node.setAttribute('aria-label', label);
  node.append(glyph(paths[kind]));
  return node;
}

// Author keeps the real thumbnail buttons. Open and close use the CURRENT
// source rect, even after swiping to another image, scrolling or rotating.
export class GlassPhotoViewer extends Enhancement {
  constructor(host, { maxZoom = 4, labels = {} } = {}) {
    super(host);
    this.limit = clamp(Number(maxZoom) || 4, 1, 8);
    this.motion = reduceMotion();
    this.points = new Map();
    this.offset = reset();
    const dialog = (this.dialog = element('dialog', 'lg-photo-view'));
    dialog.setAttribute('aria-label', labels.viewer || '图片预览');
    const curtain = (this.curtain = element('div', 'lg-photo-curtain'));
    const stage = (this.stage = element('div', 'lg-photo-stage'));
    const tools = (this.tools = element('div', 'lg-photo-tools'));
    this.picture = element('img', 'lg-photo-current');
    this.picture.draggable = false;
    this.picture.decoding = 'async';
    this.peer = element('img', 'lg-photo-peer');
    this.peer.alt = '';
    this.peer.draggable = false;
    this.peer.hidden = true;
    const count = (this.count = element('div', 'lg-photo-count'));
    count.setAttribute('aria-live', 'polite');
    this.previous = command('previous', labels.previous || '上一张');
    this.next = command('next', labels.next || '下一张');
    this.exit = command('close', labels.close || '关闭');
    this.magnify = command('zoom', labels.zoom || '切换缩放');
    this.magnify.hidden = this.limit === 1;
    tools.append(this.exit, count, this.magnify, this.previous, this.next);
    stage.append(this.picture, this.peer);
    dialog.append(curtain, stage, tools);
    // Keep dialogs out of grids, native buttons, and links.
    const root = host.getRootNode();
    (root instanceof ShadowRoot ? root : document.body).append(dialog);
    this.undo.push(() => dialog.remove(), this.clock.attach(dialog));
    this.on(host, 'click', (e) => {
      const trigger = e.target.closest('[data-lg-photo]');
      if (
        e.defaultPrevented ||
        !trigger ||
        !host.contains(trigger) ||
        trigger.matches(':disabled,[aria-disabled=true]')
      )
        return;
      e.preventDefault();
      this.open(trigger);
    });
    this.on(dialog, 'cancel', (e) => {
      e.preventDefault();
      this.close();
    });
    this.on(dialog, 'close', () => {
      if (!dialog.open) this.finished();
    });
    this.on(this.exit, 'click', () => this.close());
    this.on(this.next, 'click', () => this.select(this.selected + 1));
    this.on(this.previous, 'click', () => this.select(this.selected - 1));
    this.on(this.magnify, 'click', () => this.toggleZoom());
    this.on(dialog, 'keydown', (e) => {
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        this.select(this.selected + (e.key === 'ArrowRight' ? 1 : -1));
      } else if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '0') {
        e.preventDefault();
        this.zoomTo(e.key === '0' ? 1 : this.offset.zoom * (e.key === '-' ? 0.67 : 1.5));
      }
    });
    this.on(
      stage,
      'wheel',
      (e) => {
        if (!this.opened || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        this.zoomTo(
          this.offset.zoom * Math.exp(-clamp(e.deltaY, -300, 300) * 0.002),
          e.clientX,
          e.clientY
        );
      },
      { passive: false }
    );
    this.on(window, 'resize', () => this.refresh());
    this.on(this.motion, 'change', () => this.refresh());
    this.on(this.picture, 'load', () => {
      if (this.opened && !this.transition) this.layout();
    });
    // Chromium still tracks a fling on a touch-action:none stage. A tap
    // just after dismissal can then stop that fling instead of clicking
    // the grid. Only the stage owns all its gestures (including double tap)
    // via Pointer Events. Leave the sibling toolbar and grid fully native.
    this.on(
      stage,
      'touchstart',
      (e) => {
        if (e.cancelable) e.preventDefault();
      },
      { passive: false }
    );
    this.on(stage, 'pointerdown', (e) => this.start(e));
    this.on(stage, 'pointermove', (e) => this.move(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      this.on(stage, type, (e) => this.end(e));
    this.on(window, 'blur', () => {
      if (this.points.size) this.refresh();
    });
  }
  collect() {
    const list = Array.from(this.host.querySelectorAll('[data-lg-photo]'));
    if (this.host.hasAttribute('data-lg-photo')) list.unshift(this.host);
    this.items = list.filter(
      (b) =>
        b.querySelector('img') &&
        !b.matches(':disabled,[aria-disabled=true]') &&
        !b.closest('[hidden]') &&
        b.getClientRects().length
    );
  }
  open(which = 0, preview = null) {
    if (this.dead || this.dialog.open) return;
    this.collect();
    const index = Number.isInteger(which) ? which : this.items.indexOf(which);
    if (!this.items[index]) return;
    if (!emit(this.host, 'glassbeforeopen', { source: this.items[index] })) return;
    if (!this.buttons) {
      this.buttons = Array.from(
        this.tools.querySelectorAll('button'),
        (b) =>
          new GlassButton(b, {
            styled: false,
            theme: 'dark',
            bezel: 10,
            refraction: 15,
            blur: 9,
            shine: 0.62,
          })
      );
    }
    this.opened = true;
    this.active = true;
    this.dialog.showModal();
    this.showImage(index);
    this.exit.focus({ preventScroll: true });
    this.travel(true, preview);
    emit(this.host, 'glassopen', { source: this.items[index] });
  }
  showImage(index) {
    this.selected = index;
    const item = this.items[index];
    this.source = item.querySelector('img');
    this.picture.alt = this.source.alt;
    this.picture.referrerPolicy = this.source.referrerPolicy;
    this.picture.src = this.source.currentSrc || this.source.src;
    this.count.textContent =
      (this.source.alt ? this.source.alt + '  ·  ' : '') + (index + 1) + ' / ' + this.items.length;
    this.previous.hidden = this.next.hidden = this.items.length < 2;
    this.previous.disabled = index === 0;
    this.next.disabled = index === this.items.length - 1;
    this.peer.hidden = true;
    this.peer.removeAttribute('src');
    this.offset = reset();
    this.layout();
    emit(this.host, 'glassphoto', { index, source: item });
  }
  layout() {
    const { source, dialog } = this;
    this.w = dialog.clientWidth;
    this.h = dialog.clientHeight;
    this.frame = contained(
      this.w,
      this.h,
      source.naturalWidth || this.picture.naturalWidth || 1,
      source.naturalHeight || this.picture.naturalHeight || 1
    );
    this.paint();
  }
  showRect(rect, r = 0) {
    this.nominalRadius = r;
    const s = this.picture.style;
    s.width = rect.w + 'px';
    s.height = rect.h + 'px';
    s.transform = 'translate3d(' + rect.x + 'px,' + rect.y + 'px,0)';
    applyContour(this.picture, cssContour(rect.w, rect.h, r));
  }
  box() {
    const { w, h, frame, offset: o } = this;
    return {
      w: frame.w * o.zoom,
      h: frame.h * o.zoom,
      x: (w - frame.w * o.zoom) / 2 + o.x,
      y: (h - frame.h * o.zoom) / 2 + o.y,
    };
  }
  paint() {
    this.showRect(this.box());
    this.tools.style.opacity = this.curtain.style.opacity = '1';
    this.magnify.setAttribute('aria-pressed', String(this.offset.zoom > 1.001));
  }
  stop() {
    cancelAnimationFrame(this.frameId);
    this.frameId = 0;
    this.transition = null;
  }
  animate(draw, end, omega = 24, zeta = 0.85) {
    this.stop();
    if (this.motion.matches) {
      draw(1);
      end();
      return;
    }
    const spring = new Spring();
    let last = this.clock.now();
    this.transition = spring;
    draw(0);
    const tick = (t) => {
      const p = spring.step(1, clamp((t - last) / 1000, 0, 0.064), omega, zeta);
      last = t;
      draw(p);
      if (p === 1 && !spring.v) {
        this.stop();
        end();
      } else this.frameId = this.clock.frame(tick);
    };
    this.frameId = this.clock.frame(tick);
  }
  travel(opening, launch = null) {
    const { source, dialog } = this;
    // Preserve the tapped preview's actual shape on the first frame. The
    // reverse path always targets the currently selected thumbnail.
    const anchor = launch?.isConnected && launch.getClientRects().length ? launch : source;
    const rect = anchor.getBoundingClientRect();
    const valid =
      anchor.isConnected &&
      rect.width &&
      rect.height &&
      rect.bottom > 0 &&
      rect.y < this.h &&
      rect.right > 0 &&
      rect.x < this.w;
    const thumb = valid ? { x: rect.x, y: rect.y, w: rect.width, h: rect.height } : this.frame;
    const visible = this.picture.getBoundingClientRect();
    const start = opening ? thumb : { x: visible.x, y: visible.y, w: visible.width, h: visible.height };
    const end = opening ? this.frame : thumb;
    const r = valid ? radiusOf(anchor, rect.width, rect.height) : 0;
    const profile = valid ? getComputedStyle(anchor).cornerTopLeftShape : 'round';
    const startRadius = opening ? r : parseFloat(this.picture.style.borderRadius) || 0;
    const startShape = this.picture.style.cornerShape;
    const initial = opening ? (anchor === source ? 0 : 0.35) : Number(this.curtain.style.opacity);
    const shown = opening ? 0 : Number(this.tools.style.opacity);
    dialog.dataset.state = opening ? 'opening' : 'closing';
    this.animate(
      (p) => {
        const t = clamp(p, 0, 1);
        const round = lerp(startRadius, opening ? 0 : r, t);
        const box = {};
        for (const k of ['x', 'y', 'w', 'h']) box[k] = lerp(start[k], end[k], p);
        this.showRect(box, round);
        this.picture.style.borderRadius = round + 'px';
        this.picture.style.cornerShape = (!opening && t === 0 ? startShape : profile) || 'round';
        this.tools.style.opacity = lerp(shown, Number(opening), t);
        this.curtain.style.opacity = lerp(initial, Number(opening), t);
        this.picture.style.opacity = valid ? 1 : opening ? t : 1 - t;
      },
      () => {
        if (opening) {
          dialog.dataset.state = 'open';
          this.layout();
        } else this.finishClose();
      },
      opening ? 23 : 27,
      0.87
    );
  }
  zoomTo(next, x = this.w / 2, y = this.h / 2, animate = false) {
    if (!this.opened || this.points.size) return;
    this.stop();
    const start = this.offset;
    const target = zoomAround(
      start,
      clamp(next, 1, this.limit),
      x - this.w / 2,
      y - this.h / 2,
      this.frame
    );
    const settle = () => {
      this.offset = target;
      this.paint();
    };
    if (!animate || this.motion.matches) {
      settle();
      return;
    }
    this.animate(
      (t) => {
        this.offset = {
          x: lerp(start.x, target.x, t),
          y: lerp(start.y, target.y, t),
          zoom: lerp(start.zoom, target.zoom, t),
        };
        this.paint();
      },
      settle,
      28,
      1
    );
  }
  toggleZoom(x, y) {
    this.zoomTo(this.offset.zoom > 1.01 ? 1 : 2.5, x, y, true);
  }
  adjacent(dx) {
    const dir = Math.sign(dx);
    const next = this.items[this.selected - dir];
    const gap = this.w + 16;
    const x = next ? dx : Math.tanh(dx / gap) * gap * 0.22;
    this.picture.style.transform = 'translate3d(' + (this.frame.x + x) + 'px,' + this.frame.y + 'px,0)';
    this.peer.hidden = !next || !dir;
    if (!this.peer.hidden) {
      const img = next.querySelector('img');
      const src = img.currentSrc || img.src;
      if (this.peer.src !== src) {
        this.peer.referrerPolicy = img.referrerPolicy;
        this.peer.src = src;
      }
      this.peer.style.transform = 'translate3d(' + (x - dir * gap) + 'px,0,0)';
    }
  }
  select(index, start = 0) {
    if (!this.opened || !Number.isInteger(index) || !this.items[index] || this.points.size) return;
    if (this.selected === index) return;
    this.stop();
    this.dialog.dataset.state = 'open';
    const dir = this.selected - index;
    if (this.motion.matches || Math.abs(dir) !== 1 || this.offset.zoom !== 1) {
      this.showImage(index);
      return;
    }
    this.paint();
    this.animate(
      (t) => this.adjacent(lerp(start, dir * (this.w + 16), t)),
      () => this.showImage(index),
      28,
      1
    );
  }
  start(e) {
    if (!this.opened || e.button !== 0 || this.points.size >= 2) return;
    this.stage.setPointerCapture(e.pointerId);
    this.stop();
    this.dialog.dataset.state = 'open';
    this.peer.hidden = true;
    this.picture.style.opacity = 1;
    this.paint();
    const point = { x: e.clientX, y: e.clientY };
    this.points.set(e.pointerId, point);
    this.contact = { ...point, t: e.timeStamp, last: point, initial: this.offset };
    if (this.points.size === 2) {
      this.contact.kind = 'pinch';
      this.contact.anchor = average(...this.points.values());
    }
  }
  move(e) {
    if (!this.points.has(e.pointerId) || !this.opened) return;
    const c = this.contact;
    this.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.points.size === 2) {
      const now = average(...this.points.values());
      const prev = c.anchor;
      const zoom = clamp((c.initial.zoom * now.d) / Math.max(1, prev.d), 1, this.limit);
      const focus = zoomAround(c.initial, zoom, prev.x - this.w / 2, prev.y - this.h / 2, this.frame);
      this.offset = zoomAround(
        { ...focus, x: focus.x + now.x - prev.x, y: focus.y + now.y - prev.y },
        zoom,
        0,
        0,
        this.frame
      );
      this.paint();
      return;
    }
    const dx = e.clientX - c.x,
      dy = e.clientY - c.y;
    if (!c.kind && Math.hypot(dx, dy) < 5) return;
    c.kind ||= c.initial.zoom > 1 ? 'pan' : Math.abs(dx) > Math.abs(dy) ? 'swipe' : 'dismiss';
    if (c.kind !== 'pan') {
      const dt = e.timeStamp - c.t;
      const axis = c.kind === 'swipe' ? 'x' : 'y';
      const current = this.points.get(e.pointerId);
      if (dt > 0) c.speed = (current[axis] - c.last[axis]) / dt;
      c.last = current;
      c.t = e.timeStamp;
    }
    if (c.kind === 'pan') {
      this.offset = zoomAround(
        { ...c.initial, x: c.initial.x + dx, y: c.initial.y + dy },
        c.initial.zoom,
        0,
        0,
        this.frame
      );
      this.paint();
    } else if (c.kind === 'swipe') {
      this.adjacent(dx);
    } else {
      const progress = clamp((Math.abs(dy) / this.h) * 1.6, 0, 1);
      const scale = this.motion.matches ? 1 : 1 - progress * 0.32;
      const w = this.frame.w * scale,
        h = this.frame.h * scale;
      this.showRect({ w, h, x: (this.w - w) / 2 + dx, y: (this.h - h) / 2 + dy }, progress * 34);
      this.tools.style.opacity = Math.max(0, 1 - progress * 3);
      this.curtain.style.opacity = 1 - progress * 0.95;
    }
  }
  end(e) {
    if (!this.points.delete(e.pointerId) || !this.opened) return;
    const c = this.contact;
    if (this.points.size) {
      const rem = this.points.values().next().value;
      this.contact = { ...rem, kind: 'pan', t: e.timeStamp, initial: this.offset };
      return;
    }
    // A lost contact may have no coordinates. Resume from the last painted
    // point instead of substituting an unrelated pointerup/cancel location.
    const dx = (c.last || c).x - c.x,
      dy = (c.last || c).y - c.y;
    const speed = e.timeStamp - c.t < 90 ? c.speed || 0 : 0;
    const released = e.type === 'pointerup';
    if (c.kind === 'swipe') {
      const next = this.selected - Math.sign(dx);
      if (released && this.items[next] && photoCommit(dx, this.w, speed, false)) {
        this.select(next, dx);
      } else
        this.animate(
          (t) => this.adjacent(dx * (1 - t)),
          () => {
            this.peer.hidden = true;
            this.paint();
          },
          27,
          0.84
        );
    } else if (c.kind === 'dismiss') {
      if (released && photoCommit(dy, this.h, speed, true)) {
        this.close();
        return;
      }
      const { x, y, width: w, height: h } = this.picture.getBoundingClientRect();
      const opacity = Number(this.curtain.style.opacity);
      const toolbar = Number(this.tools.style.opacity);
      const radius = this.nominalRadius;
      this.animate(
        (t) => {
          const box = {};
          for (const [key, value] of Object.entries({ x, y, w, h }))
            box[key] = lerp(value, this.frame[key], t);
          const q = clamp(t, 0, 1);
          this.showRect(box, radius * (1 - q));
          this.curtain.style.opacity = lerp(opacity, 1, q);
          this.tools.style.opacity = lerp(toolbar, 1, q);
        },
        () => this.paint(),
        28,
        0.8
      );
    } else if (!c.kind && released) {
      const last = this.lastTap;
      if (
        last &&
        e.timeStamp - last.t < 310 &&
        Math.hypot(last.x - e.clientX, last.y - e.clientY) < 26
      ) {
        this.lastTap = null;
        this.toggleZoom(e.clientX, e.clientY);
      } else this.lastTap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    }
  }
  refresh() {
    if (!this.opened) return;
    this.points.clear();
    this.stop();
    this.peer.hidden = true;
    this.offset = reset();
    this.dialog.dataset.state = 'open';
    this.layout();
  }
  close(immediate = false) {
    if (!this.dialog.open || (!this.opened && !immediate)) return;
    if (!immediate && !emit(this.host, 'glassbeforeclose', { index: this.selected })) {
      this.refresh();
      return;
    }
    this.opened = false;
    this.points.clear();
    this.peer.hidden = true;
    if (immediate) {
      this.stop();
      this.finishClose();
    } else this.travel(false);
  }
  finishClose() {
    this.dialog.close();
    this.finished();
  }
  finished() {
    if (!this.active) return;
    this.stop();
    this.active = this.opened = false;
    this.picture.removeAttribute('src');
    this.peer.removeAttribute('src');
    this.lastTap = null;
    const source = this.items[this.selected];
    if (source.isConnected) source.focus({ preventScroll: true });
    emit(this.host, 'glassclose', { index: this.selected, source });
  }
  destroy() {
    if (this.dead) return;
    this.close(true);
    this.stop();
    this.buttons?.forEach((b) => b.destroy());
    super.destroy();
  }
}
