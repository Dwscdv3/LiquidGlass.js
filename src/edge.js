import { Enhancement, element } from './dom.js';
import { autoLens } from './backdrop.js';
import { clamp } from './optics.js';
import { watchBackdrop } from './adaptation.js';
import { resolveTheme, watchTheme } from './theme.js';

function validateGradient(blur, dim) {
  if (blur != null && (!Number.isFinite(blur) || blur < 0))
    throw RangeError('Expected a non-negative blur radius in CSS pixels');
  if (dim != null && (!Number.isFinite(dim) || dim < 0 || dim > 1))
    throw RangeError('Expected a dimming amount between 0 and 1');
}

// Attach the edge to an existing header instead of inserting a child into
// the list or virtualized grid. The underlying scroll geometry stays intact.
export class GlassScrollEdge extends Enhancement {
  constructor(
    host,
    {
      scrollTarget,
      side = 'top',
      style = host.dataset.lgEdge || 'soft',
      distance = style === 'gradient' ? 46 : 42,
      adaptive = false,
      blur,
      dim,
    } = {}
  ) {
    super(host);
    if (!['top', 'bottom'].includes(side)) throw TypeError('Invalid scroll edge');
    if (!['soft', 'hard', 'gradient'].includes(style)) throw TypeError('Invalid edge style');
    validateGradient(blur, dim);
    if (!Number.isFinite(distance) || distance <= 0) throw RangeError('Invalid edge distance');
    const root = host.getRootNode();
    const scroll = (this.scroll =
      scrollTarget ||
      (host.dataset.lgScroll && root.getElementById?.(host.dataset.lgScroll)) ||
      host.closest('[data-lg-scroll-root]') ||
      document.scrollingElement);
    if (!(scroll instanceof Element)) throw TypeError('A scrolling element is required');
    this.side = side;
    this.distance = distance;
    const current = getComputedStyle(host);
    if (current.position === 'static') this.cls(host, 'lg-edge-position');
    if (current.zIndex === 'auto') this.cls(host, 'lg-edge-container');
    const veil = (this.veil = element('span', 'lg-scroll-edge'));
    veil.setAttribute('aria-hidden', 'true');
    veil.dataset.side = side;
    veil.dataset.style = style;
    host.append(veil);
    this.undo.push(() => veil.remove());
    const invalidate = () => {
      this.frame ||= requestAnimationFrame(() => {
        this.frame = 0;
        this.paint();
      });
    };
    this.on(scroll === document.scrollingElement ? window : scroll, 'scroll', invalidate, {
      passive: true,
    });
    const resize = () => {
      this.syncKernel();
      invalidate();
    };
    this.on(window, 'resize', resize);
    this.observer = new ResizeObserver(resize);
    this.observer.observe(scroll);
    this.observer.observe(host);
    if (adaptive)
      this.environment = watchBackdrop(
        host,
        () => resolveTheme(host),
        (value) => {
          veil.dataset.tone = value.tone;
        }
      );
    watchTheme(host, 'inherit', this.events.signal, (tone) => {
      if (!this.environment || !veil.dataset.tone) veil.dataset.tone = tone;
      this.environment?.refresh();
    });
    if (style === 'gradient') this.setGradient({ blur, dim });
    else this.paint();
  }
  // Only the decoration changes. Keep the scroll source and its listeners.
  setGradient({ blur, dim } = {}) {
    if (this.dead) return;
    validateGradient(blur, dim);
    const veil = this.veil;
    if (veil.dataset.style !== 'gradient') {
      veil.dataset.style = 'gradient';
      veil.style.removeProperty('opacity');
    }
    // Stay in the separable range of Chromium's blur engine. Re-evaluate
    // on zoom/resize, never read layout on a scroll or a gesture frame.
    if (this.kernel === undefined) {
      this.kernel = autoLens() === 'svg' && CSS.supports('opacity', 'calc(exp(0) * 1px / 1px)');
      veil.toggleAttribute('data-lg-kernel', this.kernel);
      // Zoom can leave either the CSS size or the physical size unchanged.
      // Keep the host in CSS pixels and observe its overlay in device pixels.
      if (this.kernel) this.observer.observe(veil, { box: 'device-pixel-content-box' });
      this.syncKernel();
    }
    if (blur != null) {
      this.blur = blur;
      veil.style.setProperty('--lg-edge-blur', blur + 'px');
    }
    if (dim != null) {
      this.dim = dim;
      veil.style.setProperty('--lg-edge-dim', String(dim));
    }
    if (this.blur === 0) {
      if (veil.childElementCount) veil.replaceChildren();
    } else if (!veil.childElementCount) {
      veil.append(element('span'), element('span'), element('span'));
    }
    // Reuse the last scroll sample when a range input changes the effect.
    if (this.progress == null) this.paint();
    else this.render(this.progress);
  }
  syncKernel() {
    if (!this.kernel || this.dead) return;
    const density = devicePixelRatio * (this.host.currentCSSZoom || 1);
    this.veil.style.setProperty('--lg-edge-min', Math.SQRT1_2 / density + 'px');
  }
  paint() {
    if (this.dead) return;
    const el = this.scroll;
    const distance =
      this.previewDistance ??
      (this.side === 'top' ? el.scrollTop : el.scrollHeight - el.clientHeight - el.scrollTop);
    const progress = clamp(distance / this.distance, 0, 1);
    if (progress === this.progress) return;
    this.progress = progress;
    this.render(progress);
  }
  render(progress) {
    this.veil.hidden = !progress || (this.blur === 0 && this.dim === 0);
    const alpha = progress * progress * (3 - 2 * progress);
    // Opacity on a common ancestor would isolate all nested backdrop filters.
    if (this.veil.dataset.style === 'gradient')
      this.veil.style.setProperty('--lg-edge-progress', String(alpha));
    else this.veil.style.opacity = alpha;
  }
  refresh() {
    this.syncKernel();
    this.paint();
    this.environment?.refresh();
  }
  destroy() {
    if (this.dead) return;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.environment?.dispose();
    super.destroy();
  }
}

// A sheet or colour well supplies the real inner scrollport. Plain DOM
// headers can use GlassScrollEdge directly with the same gradient settings.
export function headerEdge(owner, header, port, options) {
  const enabled = options ?? owner.host.dataset.lgEdge === 'gradient';
  if (!enabled) return;
  if (header === undefined) {
    const id = port.dataset.lgHeader;
    header = id ? port.getRootNode().getElementById?.(id) : port.querySelector(':scope > header');
    if (!header) throw TypeError('Expected a header inside the scroller or a data-lg-header target');
  }
  if (!header) return;
  const edge = new GlassScrollEdge(header, {
    ...(typeof options === 'object' ? options : {}),
    side: 'top',
    style: 'gradient',
    scrollTarget: port,
    adaptive: false,
  });
  owner.undo.push(() => edge.destroy());
  if (header.parentElement === port && header.classList.contains('lg-edge-position'))
    owner.cls(header, 'lg-scroll-sticky');
  return edge;
}

// The author owns the scrollport and its children. Only the decoration
// belongs to this control, including when the bar is an external sibling.
export class GlassScroll extends Enhancement {
  constructor(host, { header, edge } = {}) {
    super(host);
    this.edge = headerEdge(this, header, host, edge);
    this.cls(host, 'lg-scroll-port');
  }
  refresh() {
    this.edge?.refresh();
  }
}
