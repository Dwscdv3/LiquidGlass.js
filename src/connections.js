import { buttonMaterial } from './settings.js';
import { glassFor } from './glass.js';
import { scaleOf } from './metrics.js';
import { radiusOf } from './contour.js';
import { FusionSurface, GroupBase, hitLobe } from './fusion-surface.js';

// Work in the container's CSS coordinates. Measure row membership before
// the press so dragging across a line break never joins two unrelated rows.
export function runs(items, spacing, vertical = false, contactOnly = false) {
  const lines = [];
  const along = vertical ? 'y' : 'x';
  const across = vertical ? 'x' : 'y';
  const length = vertical ? 'w' : 'h';
  const start = vertical ? 'top' : 'left';
  const end = vertical ? 'bottom' : 'right';
  const near = vertical ? 'left' : 'top';
  const far = vertical ? 'right' : 'bottom';
  for (const item of items) {
    const size = item.shape[length];
    const mid = item.shape[across] + size / 2;
    let line = lines.find((r) => Math.abs(r.mid - mid) < Math.min(r.size, size) * 0.45);
    if (!line) lines.push((line = { mid, size, items: [] }));
    line.items.push(item);
  }
  const result = [];
  for (const line of lines) {
    const sorted = line.items.sort((a, b) => a.shape[along] - b.shape[along]);
    let part = [];
    for (const item of sorted) {
      const prev = part.at(-1);
      if (
        prev &&
        ((contactOnly && !item.shape.matrix && !prev.shape.matrix) ||
          item[start] - prev[end] >= spacing ||
          prev[far] <= item[near] ||
          item[far] <= prev[near])
      ) {
        if (part.length > 1) result.push(part);
        part = [];
      }
      part.push(item);
    }
    if (part.length > 1) result.push(part);
  }
  return result;
}

const owners = new WeakMap();

// Connect controls which already have their own glass, focus, pointer
// tracking and menu hand-off. Only the common optical planes are replaced.
export class GlassConnections extends GroupBase {
  constructor(
    host,
    { selector, orientation = 'auto', spacing = 9, contactOnly = false, ...options } = {}
  ) {
    if (!['auto', 'horizontal', 'vertical'].includes(orientation))
      throw TypeError('Unknown group orientation');
    if (selector !== undefined) host.querySelectorAll(selector);
    super(host, { ...buttonMaterial, ...options, spacing });
    this.orientation = orientation;
    this.contactOnly = contactOnly;
    this.selector = selector;
    this.items = [];
    this.joined = new Set();
    this.surfaces = [];
    const root = (this.root = document.createElement('span'));
    root.setAttribute('aria-hidden', 'true');
    root.dataset.glassConnections = '';
    root.style.cssText = 'position:absolute;display:block;inset:0;z-index:-1;pointer-events:none';
    host.append(root);
    this.observer = new ResizeObserver(() => this.refresh());
    this.observer.observe(host);
    const { signal } = this.events;
    const refresh = () => this.refresh();
    this.contrast = matchMedia('(forced-colors:active),(prefers-reduced-transparency:reduce)');
    this.contrast.addEventListener('change', refresh, { signal });
    window.addEventListener('resize', refresh, { signal });
    this.children = new MutationObserver((changes) => {
      // Neither the generated SVG masks nor the light/content planes take
      // part in layout. Only watch geometry, visibility and new controls.
      if (
        changes.some(({ target: t, type }) => {
          if (t === host || this.members.has(t)) return true;
          if (t.matches('[data-liquid-glass]'))
            return type === 'attributes' && this.members.has(t.parentNode);
          if (
            t.closest(
              '[data-glass-connections],[data-liquid-glass],[data-glass-light],[data-glass-content],.lg-menu-layer'
            )
          )
            return false;
          // Ignore moving thumbs, icons and other inner decoration. A resize
          // of their host is handled by ResizeObserver.
          return (
            type === 'childList' ||
            t.matches(this.selector ?? '[data-glass-ignore]') ||
            this.items.some((el) => t.contains(el))
          );
        })
      )
        this.refresh();
    });
    this.children.observe(host, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden', 'data-lg-lifted', 'data-glass-ignore'],
    });
    host.addEventListener('pointerdown', (e) => this.contact(e), { signal });
    this.refresh();
  }
  contact(e) {
    if (
      e.target.closest('button,input,select,a,[role=button],[contenteditable]') ||
      this.items.some((item) => item.contains(e.target))
    )
      return;
    for (const surface of this.surfaces) {
      const box = surface.root.getBoundingClientRect();
      if (
        !box.width ||
        !box.height ||
        e.clientX < box.x ||
        e.clientY < box.y ||
        e.clientX > box.right ||
        e.clientY > box.bottom
      )
        continue;
      const x = ((e.clientX - box.x) * surface.width) / box.width;
      const y = ((e.clientY - box.y) * surface.height) / box.height;
      const glass = hitLobe(surface.shapes, x, y, this);
      if (glass) {
        glass.feedback.down(e, true);
        return;
      }
    }
  }
  syncItems() {
    if (this.root.parentNode !== this.host) this.host.append(this.root);
    const candidates =
      this.selector !== undefined
        ? this.host.querySelectorAll(this.selector)
        : Array.from(this.host.querySelectorAll('[data-liquid-glass]'), (el) => el.parentElement);
    const next = new Set();
    for (const el of candidates) {
      const g = glassFor(el);
      if (
        el === this.host ||
        !g ||
        g.dead ||
        g.state.lens === 'external' ||
        g.gpu ||
        el.hasAttribute('data-glass-ignore') ||
        (owners.has(el) && owners.get(el) !== this)
      )
        continue;
      // A plate and its nested selector may be separate groups. Do not
      // subtract the selector from its own parent.
      let parent = el.parentElement;
      while (parent && parent !== this.host && !next.has(parent)) parent = parent.parentElement;
      if (parent !== this.host) continue;
      next.add(el);
      if (!this.members?.has(el)) this.observer.observe(el);
    }
    for (const el of this.items) if (!next.has(el)) this.observer.unobserve(el);
    this.members = next;
    this.items = [...next];
  }
  refresh() {
    if (this.dead) return;
    this.syncItems();
    const base = this.root.getBoundingClientRect();
    const items = [];
    if (base.width && base.height && !this.contrast.matches && this.spacing > 0) {
      const sx = this.root.clientWidth / base.width,
        sy = this.root.clientHeight / base.height;
      for (const node of this.items) {
        const glass = glassFor(node);
        const area = glass.root.getBoundingClientRect();
        if (
          !area.width ||
          !area.height ||
          getComputedStyle(node).opacity === '0' ||
          getComputedStyle(glass.root).visibility !== 'visible'
        )
          continue;
        const left = (area.left - base.left) * sx,
          top = (area.top - base.top) * sy;
        const sw = area.width * sx,
          sh = area.height * sy;
        const m = glass.face;
        const w = sw / (m?.[0] || 1),
          h = sh / (m?.[3] || 1);
        const shape = {
          x: left + (sw - w) / 2 - (m?.[4] || 0),
          y: top + (sh - h) / 2 - (m?.[5] || 0),
          w,
          h,
          r: radiusOf(node, w, h),
          matrix: m,
        };
        items.push({ node, glass, shape, left, top, right: left + sw, bottom: top + sh });
      }
    }
    const joined = new Set();
    const vertical =
      this.orientation === 'auto'
        ? getComputedStyle(this.host).flexDirection.startsWith('column')
        : this.orientation === 'vertical';
    const groups = runs(items, this.spacing, vertical, this.contactOnly);
    const unit = scaleOf(this.host);
    groups.forEach((row, i) => {
      const surface = (this.surfaces[i] ??= new FusionSurface(this.root, true));
      const left = Math.floor(Math.min(...row.map((el) => el.left))) - 1;
      const top = Math.floor(Math.min(...row.map((el) => el.top))) - 1;
      const width = Math.ceil(Math.max(...row.map((el) => el.right))) - left + 1;
      const height = Math.ceil(Math.max(...row.map((el) => el.bottom))) - top + 1;
      surface.shapes = row.map(({ glass, node, shape }) => {
        joined.add(node);
        return [glass, { ...shape, x: shape.x - left, y: shape.y - top }];
      });
      // Keep layout stable when only an internal seam moves.
      if (
        surface.left !== left ||
        surface.top !== top ||
        surface.width !== width ||
        surface.height !== height
      ) {
        Object.assign(surface.root.style, {
          left: left + 'px',
          top: top + 'px',
          width: width + 'px',
          height: height + 'px',
        });
        surface.left = left;
        surface.top = top;
      }
      surface.width = width;
      surface.height = height;
      surface.render(
        width,
        height,
        surface.shapes.map(([, s]) => s),
        unit,
        this
      );
      for (const item of row) {
        const { crest, face } = item.glass;
        if (!crest || crest.style.display === 'none') continue;
        const sx = face?.[0] ?? 1,
          sy = face?.[3] ?? 1;
        // Intersect only the thin contact reflection. The local wash
        // and the scene continue through the bridge.
        const style = crest.style;
        style.maskImage = 'var(--lg-crest),' + surface.shadow.style.maskImage;
        style.maskSize = '100% 100%, ' + width / sx + 'px ' + height / sy + 'px';
        style.maskPosition = '0 0, ' + (left - item.left) / sx + 'px ' + (top - item.top) / sy + 'px';
        style.maskMode = 'alpha, luminance';
        style.maskComposite = 'intersect';
      }
    });
    while (this.surfaces.length > groups.length) this.surfaces.pop().destroy();
    this.mark(joined);
    this.children.takeRecords();
  }
  mark(joined) {
    for (const item of this.joined)
      if (!joined.has(item)) {
        const style = glassFor(item)?.crest?.style;
        if (style) {
          style.maskImage = 'var(--lg-crest)';
          style.maskSize = '100% 100%';
          style.maskPosition = style.maskMode = style.maskComposite = '';
        }
        item.removeAttribute('data-lg-joined');
        owners.delete(item);
      }
    for (const item of joined)
      if (!this.joined.has(item)) {
        owners.set(item, this);
        item.setAttribute('data-lg-joined', '');
      }
    this.joined = joined;
  }
  destroy() {
    if (this.dead) return;
    this.teardown();
    this.mark(new Set());
    for (const surface of this.surfaces) surface.destroy();
    this.surfaces = [];
    this.items = [];
    this.members.clear();
  }
}
