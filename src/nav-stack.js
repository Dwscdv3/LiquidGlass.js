import { Enhancement, element, emit, reduceMotion, restoreAttr, action, activeIn } from './dom.js';
import { GlassButton } from './button.js';
import { GlassToolbar } from './toolbar.js';
import { headerEdge } from './edge.js';
import { overlayScrollbar } from './scrollbar.js';
import { Spring } from './motion.js';
import { clamp } from './optics.js';
import { pushMotion, toolbarFollow, toolbarTarget } from './nav-motion.js';

// App-local navigation. Keep native browser history under the page's control.
export class GlassNavigation extends Enhancement {
  constructor(host, { initial, swipe = true, edge } = {}) {
    super(host);
    this.scenes = Array.from(host.querySelectorAll(':scope > [data-lg-scene]'));
    if (!this.scenes.length) throw TypeError('Add at least one [data-lg-scene] child');
    this.stack = [];
    this.swipe = swipe;
    this.motion = reduceMotion();
    this.slide = new Spring(1);
    this.hadStyle = host.hasAttribute('style');
    this.undo.push(restoreAttr(host, 'data-lg-moving'), restoreAttr(host, 'data-lg-swipe'));
    this.cssKeys = [
      '--lg-nav-front',
      '--lg-nav-back',
      '--lg-nav-shade',
      '--lg-nav-front-top',
      '--lg-nav-back-top',
    ];
    for (const key of this.cssKeys) {
      const value = host.style.getPropertyValue(key);
      this.undo.push(() =>
        value ? host.style.setProperty(key, value) : host.style.removeProperty(key)
      );
    }
    this.cls(host, 'lg-navigation');
    this.back = action('', 'lg-back');
    this.back.setAttribute('aria-label', '返回');
    this.back.dataset.lgIcon = 'back';
    this.bar = element('div', 'lg-nav-bar');
    this.title = element('strong');
    this.title.setAttribute('aria-live', 'polite');
    this.bar.append(this.back, this.title);
    host.prepend(this.bar);
    this.undo.push(() => this.bar.remove());
    const back = new GlassButton(this.back, { variant: 'regular' });
    this.undo.push(() => {
      this.backAnim?.cancel();
      back.destroy();
    });
    const tools = host.querySelector(':scope > [data-lg-toolbar]');
    if (tools) {
      const marker = document.createComment('toolbar');
      tools.before(marker);
      this.bar.append(tools);
      this.bar.dataset.hasTools = '';
      try {
        this.toolbar = new GlassToolbar(tools, { initial });
      } catch (e) {
        marker.replaceWith(tools);
        super.destroy();
        throw e;
      }
      this.undo.push(() => {
        this.toolbar.destroy();
        marker.replaceWith(tools);
      });
    }
    for (const el of this.scenes) {
      for (const name of ['hidden', 'tabindex', 'inert', 'data-lg-layer'])
        this.undo.push(restoreAttr(el, name));
      el.tabIndex = -1;
    }
    this.on(host, 'click', (e) => {
      if (
        e.defaultPrevented ||
        e.target.closest('.lg-navigation') !== host ||
        e.target.closest('.lg-menu-layer')
      )
        return;
      const target = e.target.closest('[data-lg-push]');
      if (target) {
        e.preventDefault();
        this.push(target.dataset.lgPush, target);
      }
      if (e.target.closest('[data-lg-back]') || this.back.contains(e.target)) {
        e.preventDefault();
        this.pop();
      }
    });
    this.on(host, 'keydown', (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented && this.depth > 1) {
        e.stopPropagation();
        e.preventDefault();
        this.pop();
      }
    });
    if (swipe) {
      this.on(host, 'pointerdown', (e) => this.begin(e));
      this.on(host, 'pointermove', (e) => this.move(e));
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
        this.on(host, type, (e) => this.end(e));
      this.on(window, 'blur', () => this.end());
    }
    this.edge = headerEdge(this, this.bar, host, edge);
    if (this.edge) {
      if (getComputedStyle(host).position === 'static') this.cls(host, 'lg-edge-position');
      this.layoutScroll = overlayScrollbar(this, host, host, () => [this.bar.offsetHeight, 8]);
    }
    this.on(this.motion, 'change', () => {
      this.backAnim?.finish();
      this.finish();
    });
    this.push(
      this.scenes.some((s) => s.dataset.lgScene === initial) ? initial : this.scenes[0].dataset.lgScene
    );
  }
  get depth() {
    return this.stack.length;
  }
  get current() {
    return this.stack.at(-1)?.scene;
  }
  showBack(visible) {
    const button = this.back;
    if (visible === (!button.hidden && !button.inert)) return;
    // A quick pop during entry (or a push during exit) starts at the
    // current pose. Keep the button mounted but inert throughout exit.
    const hidden = { opacity: 0, scale: 0.75, filter: 'blur(5px)' };
    const shown = { opacity: 1, scale: 1, filter: 'none' };
    let from = visible ? hidden : shown;
    if (this.backAnim || button.style.scale) {
      const { opacity, scale, filter } = getComputedStyle(button);
      from = { opacity, scale, filter };
    }
    if (this.backAnim) {
      this.backAnim.onfinish = null;
      this.backAnim.cancel();
    }
    button.style.removeProperty('scale');
    const finish = () => {
      button.hidden = !visible;
      button.inert = false;
      this.backAnim?.cancel();
      this.backAnim = null;
    };
    if (!this.front || this.motion.matches) return finish();
    button.hidden = false;
    button.inert = !visible;
    this.backAnim = this.clock.animate(button, [from, visible ? shown : hidden], {
      duration: visible ? 380 : 185,
      easing: 'ease-out',
      fill: 'both',
    });
    this.backAnim.onfinish = finish;
  }
  activate(source) {
    const scene = this.current;
    this.title.textContent = scene.dataset.title || scene.dataset.lgScene;
    this.showBack(this.depth > 1);
    this.toolbar?.show(scene.dataset.lgScene, { immediate: !this.front });
    this.host.toggleAttribute('data-lg-swipe', this.swipe && this.depth > 1);
    for (const el of this.scenes) {
      el.inert = el !== scene;
      el.hidden = el !== scene && el !== this.front && el !== this.behind;
    }
    if (this.edge && !this.front && source !== undefined) this.restoreScroll();
    if (source !== undefined) {
      (source?.isConnected && scene.contains(source) ? source : scene).focus({ preventScroll: true });
    }
    emit(this.host, 'glassnavigate', { scene, depth: this.depth });
  }
  push(name, source = activeIn(this.host)) {
    if (this.dead) return;
    const scene = this.scenes.find((n) => n.dataset.lgScene === name);
    if (!scene || scene === this.current) return;
    const old = this.current;
    this.finish();
    if (old && this.edge) this.stack.at(-1).top = this.host.scrollTop;
    this.stack.push({ scene, source, top: 0 });
    if (old && !this.motion.matches) this.prepare(old, scene, 0);
    this.activate(old ? null : undefined);
    if (this.front === scene) this.settle(1, true);
  }
  pop() {
    if (this.dead || this.depth < 2) return;
    const front = this.current,
      behind = this.stack.at(-2).scene;
    this.release();
    if (this.front !== front || this.behind !== behind) {
      this.finish();
      if (!this.motion.matches) this.prepare(behind, front, 1);
    }
    const { source } = this.stack.pop();
    this.activate(source);
    if (this.front === front) this.settle(0);
  }
  prepare(behind, front, amount) {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.dir = getComputedStyle(this.host).direction === 'rtl' ? -1 : 1;
    this.front = front;
    this.behind = behind;
    // Each page keeps its own vertical position during the shared grid
    // animation. The real scrollport is clipped until the gesture settles.
    if (this.edge) {
      if (amount) this.stack.at(-1).top = this.host.scrollTop;
      const a = this.stack.at(-2).top,
        b = this.stack.at(-1).top;
      this.host.style.setProperty('--lg-nav-back-top', -a + 'px');
      this.host.style.setProperty('--lg-nav-front-top', -b + 'px');
      this.backDistance = Math.min(a, this.edge.distance);
      this.frontDistance = Math.min(b, this.edge.distance);
    }
    this.host.toggleAttribute('data-lg-moving', true);
    front.dataset.lgLayer = 'front';
    behind.dataset.lgLayer = 'behind';
    front.hidden = behind.hidden = false;
    behind.inert = true;
    this.slide.reset(amount);
    this.paint();
  }
  paint() {
    const t = clamp(this.slide.x, 0, 1),
      css = this.host.style;
    css.setProperty('--lg-nav-front', this.dir * (1 - t) * 100 + '%');
    css.setProperty('--lg-nav-back', -this.dir * t * 28 + '%');
    css.setProperty('--lg-nav-shade', 0.16 * t);
    if (this.edge) {
      this.edge.previewDistance = this.backDistance * (1 - t) + this.frontDistance * t;
      this.edge.paint();
    }
    if (this.toolbar && this.contact?.started) this.followToolbar(this.contact, 1 - t);
    if ((this.contact?.started || this.back.style.scale) && !this.back.inert)
      this.back.style.scale = String(1 - 0.136 * (1 - t));
  }
  followToolbar(contact, distance) {
    cancelAnimationFrame(contact.frame);
    const now = contact.time;
    const delta = Math.max(0, now - contact.pullTime);
    // After a pause, integrate the hold first. A new move should not
    // interpolate all the way back to a press several seconds ago.
    const hold = Math.max(0, delta - 34);
    const previous = toolbarFollow(contact.pull, contact.distance, contact.distance, hold);
    const pull = toolbarFollow(previous, contact.distance, distance, delta - hold);
    contact.pull = pull;
    contact.distance = distance;
    contact.pullTime = now;
    const target = toolbarTarget(distance);
    const frame = (stamp) => {
      if (this.contact !== contact || !this.behind) return;
      const p = toolbarFollow(pull, distance, distance, stamp - now);
      const done = Math.abs(p - target) < 0.0005;
      this.toolbar.pull(this.behind.dataset.lgScene, done ? target : p);
      if (!done) contact.frame = requestAnimationFrame(frame);
    };
    frame(now);
  }
  settle(target, push = false) {
    cancelAnimationFrame(this.frame);
    if (this.motion.matches) {
      this.finish();
      return;
    }
    if (push) this.slide.v = pushMotion.velocity;
    let prev = this.clock.now();
    const draw = (now) => {
      const p = this.slide.step(
        target,
        clamp((now - prev) / 1000, 0, 0.065),
        push ? pushMotion.omega : 22,
        push ? pushMotion.damping : 0.92
      );
      prev = now;
      this.paint();
      if (p === target && !this.slide.v) this.finish();
      else this.frame = this.clock.frame(draw);
    };
    this.frame = this.clock.frame(draw);
  }
  release() {
    const c = this.contact;
    this.contact = null;
    if (c) cancelAnimationFrame(c.frame);
    if (c && this.host.hasPointerCapture(c.id)) this.host.releasePointerCapture(c.id);
  }
  finish() {
    this.release();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (!this.front) return;
    for (const scene of [this.front, this.behind]) {
      scene.removeAttribute('data-lg-layer');
      scene.hidden = scene.inert = scene !== this.current;
    }
    this.front = this.behind = null;
    this.back.style.removeProperty('scale');
    this.toolbar?.cancelPull();
    this.host.removeAttribute('data-lg-moving');
    for (const prop of this.cssKeys) this.host.style.removeProperty(prop);
    if (this.edge) this.restoreScroll();
  }
  restoreScroll() {
    this.host.scrollTop = this.stack.at(-1).top;
    this.edge.previewDistance = undefined;
    this.edge.refresh();
    this.layoutScroll();
  }
  begin(e) {
    if (
      this.contact ||
      this.depth < 2 ||
      e.button !== 0 ||
      !e.isPrimary ||
      e.defaultPrevented ||
      !this.current.contains(e.target)
    )
      return;
    if (
      e.target.closest('.lg-navigation') !== this.host ||
      e.target.closest(
        'button,a,input,textarea,select,[contenteditable],[role=slider],[data-lg-no-swipe],.lg-control,.lg-tabs,.lg-segment'
      )
    )
      return;
    for (let el = e.target; el && el !== this.host; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(el).overflowX))
        return;
    }
    const width = this.current.getBoundingClientRect().width;
    if (!width) return;
    this.contact = {
      x: e.clientX,
      y: e.clientY,
      id: e.pointerId,
      width,
      time: e.timeStamp,
      pullTime: e.timeStamp,
      value: 1,
      pull: 0,
      distance: 0,
      dir: getComputedStyle(this.host).direction === 'rtl' ? -1 : 1,
    };
  }
  move(e) {
    const c = this.contact;
    if (!c || e.pointerId !== c.id) return;
    const dx = (e.clientX - c.x) * c.dir,
      dy = Math.abs(e.clientY - c.y);
    if (!c.started) {
      if (Math.abs(dx) + dy < 9) return;
      if (dx <= dy * 1.24) {
        this.release();
        return;
      }
      this.finish();
      this.contact = c;
      c.started = true;
      this.host.setPointerCapture(e.pointerId);
      if (!this.motion.matches) this.prepare(this.stack.at(-2).scene, this.current, 1);
    }
    if (e.cancelable) e.preventDefault();
    const value = clamp(1 - dx / c.width, 0, 1);
    const dt = e.timeStamp - c.time;
    if (dt > 0) c.velocity = clamp(((value - c.value) * 1000) / dt, -4, 4);
    c.time = e.timeStamp;
    c.value = value;
    if (this.front) {
      this.slide.reset(value);
      this.paint();
    }
  }
  end(e) {
    const c = this.contact;
    if (!c || (e && e.pointerId !== c.id)) return;
    if (e?.type === 'lostpointercapture' && e.target !== this.host && this.host.hasPointerCapture(c.id))
      return;
    this.release();
    if (!c.started) return;
    const v = e && e.timeStamp - c.time < 85 ? c.velocity || 0 : 0;
    this.slide.v = v;
    if (e?.type === 'pointerup' && c.value + v * 0.11 < 0.56) this.pop();
    else if (this.front) {
      this.toolbar?.cancelPull();
      this.settle(1);
    }
  }
  destroy() {
    this.finish();
    super.destroy();
    if (!this.hadStyle && !this.host.style.length && this.host.hasAttribute('style'))
      this.host.removeAttribute('style');
  }
}
