import { clamp } from './optics.js';
import { activeIn, element, emit, restoreAttr } from './dom.js';
import { radiusOf } from './contour.js';

const lerp = (a, b, t) => a + (b - a) * t;
const center = (v, size, low, high) => clamp(v - 0.5 * size, low, Math.max(low, high - size));
const limit = (value, fallback) => (Number.isFinite(value) && value > 0 ? value : fallback);

// Reserve the command hit targets first. A long list scrolls internally.
// In a short, wide viewport put the preview next to the menu.
export function previewBounds(source, view, menuWidth, menuHeight, ratio, options = {}) {
  const margin = Math.min(14, view.width * 0.04, view.height * 0.04);
  const x = view.x + margin,
    y = view.y + margin;
  const w = Math.max(1, view.width - 2 * margin),
    h = Math.max(1, view.height - 2 * margin);
  const gap = Math.min(11, w * 0.04, h * 0.04);
  const width = Math.max(1, Math.min(w, menuWidth));
  const row = w > h * 1.14 && w >= width + gap + 120;
  const fromRight = source.x + source.width / 2 > view.x + view.width / 2;
  const height = Math.min(menuHeight, row ? h : Math.max(1, h - gap - Math.min(h * 0.33, 138)));
  const maxWidth = Math.max(1, Math.min(limit(options.previewMaxWidth, 480), row ? w - width - gap : w));
  const maxHeight = Math.max(
    1,
    Math.min(limit(options.previewMaxHeight, 490), row ? h : h - height - gap)
  );
  const proportion = clamp(ratio || 1, 0.56, 2.5);
  const pw = Math.min(maxWidth, maxHeight * proportion);
  const ph = pw / proportion;
  const cx = source.x + source.width / 2,
    cy = source.y + source.height / 2;
  const frame = { width: pw, height: ph };
  const menu = { width, height };
  if (row) {
    const joint = width + gap + pw;
    const left = center(cx + ((fromRight ? -1 : 1) * (width + gap)) / 2, joint, x, x + w);
    frame.x = left + (fromRight ? width + gap : 0);
    menu.x = left + (fromRight ? 0 : pw + gap);
    frame.y = center(cy, ph, y, y + h);
    menu.y = center(frame.y + ph / 2, height, y, y + h);
  } else {
    const total = ph + height + gap;
    frame.x = center(cx, pw, x, x + w);
    frame.y = center(cy + (gap + height) / 2, total, y, y + h);
    menu.x = clamp(fromRight ? frame.x + pw - width : frame.x, x, x + w - width);
    menu.y = frame.y + ph + gap;
  }
  const start = {
    x: clamp(cx - 14, menu.x, menu.x + Math.max(0, width - 28)),
    y: row ? menu.y + height / 2 - 14 : menu.y - 8,
    width: 28,
    height: 28,
    radius: 14,
  };
  return { menu, frame, start, row };
}

// Borrow a separate author-supplied node. Never clone interactive controls,
// IDs, input values or a cross-origin image into a canvas.
export class ContextPreview {
  constructor(menu, node) {
    this.menu = menu;
    this.node = node;
    this.marker = document.createComment('preview-anchor');
    node.before(this.marker);
    this.restore = restoreAttr(node, 'hidden');
    node.hidden = false;
    this.shade = element('div', 'lg-context-shade');
    this.shade.setAttribute('aria-hidden', 'true');
    this.frame = element('div', 'lg-context-preview');
    this.frame.append(node);
    menu.layer.prepend(this.shade, this.frame);
    this.finish();
    menu.on(this.frame, 'click', (e) => {
      if (!menu.opened || e.defaultPrevented || !this.source || !this.action()) return;
      if (emit(this.source, 'glasspreview', { source: this.source, preview: node })) menu.close();
    });
  }
  action() {
    return this.node.matches('a[href],button:not([disabled]),[role=button],[tabindex="0"]')
      ? this.node
      : null;
  }
  focus() {
    const action = this.action();
    if (!action || this.frame.inert) return false;
    const next = activeIn(action) === action ? this.menu.rows()[0] : action;
    next?.focus({ preventScroll: true });
    return !!next;
  }
  begin(source) {
    this.finish();
    this.source = source;
    this.cover = restoreAttr(source, 'data-lg-preview-covered');
    source.setAttribute('data-lg-preview-covered', '');
    this.shade.hidden = this.frame.hidden = false;
    this.frame.inert = true;
  }
  measure(view, width, height) {
    const source = this.source;
    const rect = source.getBoundingClientRect();
    const picture = this.node.querySelector('img,canvas') || source.querySelector('img,canvas');
    const w = picture instanceof HTMLCanvasElement ? picture.width : picture?.naturalWidth;
    const h = picture instanceof HTMLCanvasElement ? picture.height : picture?.naturalHeight;
    const ratio = w && h ? w / h : rect.width / Math.max(1, rect.height);
    const layout = previewBounds(rect, view, width, height, ratio, this.menu.options);
    this.from = rect;
    this.to = layout.frame;
    const style = getComputedStyle(source);
    this.radius = radiusOf(source, rect.width, rect.height);
    this.shape = style.cornerTopLeftShape || 'round';
    this.frame.style.cornerShape = this.shape;
    this.menu.layer.dataset.previewLayout = layout.row ? 'row' : 'column';
    return layout;
  }
  draw(amount) {
    if (!this.source || !this.to) return;
    const { from: a, to: b, frame, shade } = this;
    const t = clamp(amount, 0, 1),
      p = clamp(amount, 0, 1.026);
    const width = lerp(a.width, b.width, p);
    const height = lerp(a.height, b.height, p);
    const x = lerp(a.x, b.x, p),
      y = lerp(a.y, b.y, p);
    const radius = lerp(this.radius, Math.min(38, Math.min(b.width, b.height) * 0.14), t);
    frame.style.width = Math.max(1, width) + 'px';
    frame.style.height = Math.max(1, height) + 'px';
    frame.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
    frame.style.borderRadius = radius + 'px';
    frame.style.setProperty('--lg-lift', t);
    shade.style.opacity = String(t);
    const inert = !this.menu.opened || amount < 0.72;
    if (frame.inert !== inert) frame.inert = inert;
  }
  finish() {
    this.cover?.();
    this.cover = null;
    this.source = this.to = null;
    this.frame.hidden = this.shade.hidden = true;
    delete this.menu.layer.dataset.previewLayout;
  }
  destroy() {
    this.finish();
    this.marker.replaceWith(this.node);
    this.restore();
    this.frame.remove();
    this.shade.remove();
  }
}
