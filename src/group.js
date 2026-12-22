import { buttonField, pressWash } from './contact-field.js';
import { pressLamp } from './contact-light.js';
import { scaleOf, pressLength, rimMetrics } from './metrics.js';
import { contactRim } from './contact-rim.js';
import { illumination, bindPress, symbolLight, contentBox } from './motion.js';
import { cornerGeometry, radiusOf } from './contour.js';
import { FusionSurface, GroupBase, hitLobe } from './fusion-surface.js';
import { GlassConnections } from './connections.js';
export { join } from './fusion.js';
export { fusionImages, fusionRim } from './fusion-surface.js';

// Small groups of real, axis-aligned sibling DOM controls. The common
// backdrop is sampled once. Children keep their own hit testing and focus.
export class GlassGroup extends GroupBase {
  static connect(host, options) {
    return new GlassConnections(host, options);
  }
  constructor(host, options) {
    if (!Array.from(host.children).some(eligible)) throw TypeError('GlassGroup needs child elements');
    super(host, options);
    const { signal } = this.events;
    this.faces = new Map();
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.contrast = matchMedia('(prefers-contrast:more),(forced-colors:active)');
    this.material = new FusionSurface(host);
    this.root = this.material.root;
    this.observer = new ResizeObserver(() => this.refresh());
    this.observer.observe(host);
    this.members = new Map();
    this.syncItems();
    this.children = new MutationObserver(() => {
      this.syncItems();
      this.refresh();
    });
    this.children.observe(host, { childList: true });
    // A gap changes the lobes' positions without resizing the row or its
    // members. Follow the CSS transition itself, including speed changes
    // and reversals, instead of guessing its duration from the demo.
    const gap = (name) => name === 'column-gap' || name === 'row-gap';
    const follow = () => {
      this.gapFrame = 0;
      this.refresh();
      if (host.getAnimations().some((a) => gap(a.transitionProperty) && a.playState === 'running'))
        this.gapFrame = requestAnimationFrame(follow);
    };
    host.addEventListener(
      'transitionrun',
      (e) => {
        if (e.target === host && gap(e.propertyName) && !this.gapFrame)
          this.gapFrame = requestAnimationFrame(follow);
      },
      { signal }
    );
    host.addEventListener(
      'pointerdown',
      (e) => {
        if (e.target !== host || !this.shapes?.length) return;
        const base = this.root.getBoundingClientRect();
        const x = ((e.clientX - base.x) * this.root.clientWidth) / base.width;
        const y = ((e.clientY - base.y) * this.root.clientHeight) / base.height;
        const target = hitLobe(this.shapes, x, y, this);
        if (target) this.members.get(target)?.down(e);
      },
      { signal }
    );
    this.refresh();
  }
  controls() {
    return Array.from(this.host.children).filter((el) => el !== this.root && eligible(el));
  }
  syncItems() {
    if (this.root.parentNode !== this.host) this.host.append(this.root);
    const items = (this.items = this.controls());
    for (const [el, member] of this.members)
      if (!items.includes(el)) {
        member.dispose();
        this.members.delete(el);
      }
    for (const el of items) if (!this.members.has(el)) this.members.set(el, this.attach(el));
  }
  attach(item) {
    const controller = new AbortController();
    const authoredStyle = item.hasAttribute('style');
    const position = item.style.position;
    const place = getComputedStyle(item).position === 'static';
    if (place) item.style.position = 'relative';
    const light = illumination(item);
    const label = item.querySelector(':scope > [data-glass-content]');
    const flash = symbolLight(label, controller.signal);
    const lamp = pressLamp(light.el, label);
    const member = { root: item };
    const crest = contactRim(member);
    const hadStyle = label?.hasAttribute('style');
    const transform = label?.style.transform;
    const project = contentBox(label, controller.signal);
    this.observer.observe(item);
    const press = bindPress(item, {
      motion: this.motion,
      signal: controller.signal,
      canPull: !item.hasAttribute('data-glass-handle'),
      draw: (state, fx, fy, beam) => {
        const p = state.pressure.x;
        const h = pressLength(item.offsetHeight, beam?.layout.height),
          w = pressLength(item.offsetWidth, beam?.layout.width);
        let face = '';
        if (
          !this.motion.matches &&
          w &&
          h &&
          (p || state.x.x || state.y.x || state.stretch.some((s) => s.x))
        ) {
          // Share the contour's cache grid with the light and label. A
          // half-pixel translation step used to leave the icon behind.
          const matrix = state.matrix(w, h).map((value, index) => {
            const grid = index < 4 ? 2048 : 32;
            return Math.round(value * grid) / grid;
          });
          this.faces.set(item, matrix);
          face = 'matrix(' + matrix.join(',') + ')';
        } else this.faces.delete(item);
        if (project) label.style.transform = project(this.faces.get(item), w, h);
        light.el.style.transform = face;
        const field =
          beam && w && h ? buttonField(beam, beam.mix, fx, fy, w, h, this.faces.get(item)) : null;
        const gain = field?.strength ?? 1;
        const amount = beam?.light ?? state.light.x;
        const symbol = beam?.symbol ?? state.symbol.x;
        flash(this.motion.matches || field ? 0 : state.symbol.x);
        const preserve = this.motion.matches || this.contrast.matches;
        const hdr = this.media.matches && this.peak > 1;
        if (field && symbol * gain > 0 && !preserve)
          lamp.paint('standard', symbol * gain, amount, hdr, field);
        else lamp.disable();
        const wash = preserve ? 0 : pressWash(beam, amount, this.dark);
        light.paint(amount * gain, hdr, this.peak, fx, fy, field, preserve || beam?.direct, wash);
        member.level = field && !preserve ? amount * gain * 0.32 : 0;
        member.mask = field?.mask;
        member.transform = face;
        this.refresh();
      },
    });
    this.contrast.addEventListener('change', press.paint, { signal: controller.signal });
    this.media.addEventListener('change', press.paint, { signal: controller.signal });
    const reflect = (shape, unit) => {
      if (member.level) {
        const { w, h, r } = shape;
        const key = [w, h, r, unit, devicePixelRatio].join('/');
        if (member.mapKey !== key) {
          member.mapKey = key;
          member.contour = cornerGeometry(w, h, r, this.smoothing);
          member.size = [w, h, member.contour.span];
          member.rimStyle = rimMetrics(unit);
        }
      }
      crest(false, member.level, this.media.matches && this.peak > 1, 0.5, 0.5, member.mask, 0);
      if (!member.level) return;
      member.crest.style.transform = member.transform;
      this.material.clipCrest(member.crest, shape);
    };
    const dispose = () => {
      controller.abort();
      this.observer.unobserve(item);
      this.faces.delete(item);
      member.crest?.remove();
      lamp.remove();
      light.el.remove();
      if (label) {
        label.style.transform = transform;
        if (!hadStyle && !label.style.length && label.hasAttribute('style'))
          label.removeAttribute('style');
      }
      if (place && item.style.position === 'relative') item.style.position = position;
      if (!authoredStyle && !item.style.length && item.hasAttribute('style'))
        item.removeAttribute('style');
    };
    return { dispose, reflect, present: press.present, down: press.down };
  }
  refresh() {
    if (this.dead) return;
    if (this.children.takeRecords().length) this.syncItems();
    const base = this.root.getBoundingClientRect();
    const w = this.root.clientWidth,
      h = this.root.clientHeight;
    if (!w || !h || !base.width || !base.height) return;
    this.shapes = [];
    const shapes = this.items
      .map((el) => {
        const rect = el.getBoundingClientRect();
        const sw = (rect.width * w) / base.width,
          sh = (rect.height * h) / base.height;
        const r = radiusOf(el, sw, sh);
        const x = ((rect.left - base.left) * w) / base.width,
          y = ((rect.top - base.top) * h) / base.height;
        const matrix = this.faces.get(el);
        const shape = { x, y, w: sw, h: sh, r, matrix };
        if (sw && sh) this.shapes.push([el, shape]);
        return shape;
      })
      .filter((s) => s.w && s.h);
    this.root.style.visibility = shapes.length ? 'visible' : 'hidden';
    if (!shapes.length) return;
    const unit = scaleOf(this.host);
    this.material.render(w, h, shapes, unit, this);
    for (const [el, shape] of this.shapes) this.members.get(el)?.reflect(shape, unit);
  }
  destroy() {
    if (this.dead) return;
    cancelAnimationFrame(this.gapFrame);
    this.teardown();
    for (const member of this.members.values()) member.dispose();
    this.members.clear();
    this.material.destroy();
    this.faces.clear();
  }
}

function eligible(el) {
  return el instanceof HTMLElement && !el.matches('script,template,style,[data-glass-ignore]');
}
