import { Enhancement, element } from './dom.js';
import { clamp } from './optics.js';
import { watchBackdrop } from './adaptation.js';
import { resolveTheme, watchTheme } from './theme.js';

// Attach the edge to an existing header instead of inserting a child into
// the list or virtualized grid. The underlying scroll geometry stays intact.
export class GlassScrollEdge extends Enhancement {
  constructor(
    host,
    { scrollTarget, side = 'top', style = 'soft', distance = 42, adaptive = true } = {}
  ) {
    super(host);
    if (!['top', 'bottom'].includes(side)) throw TypeError('Invalid scroll edge');
    if (!['soft', 'hard'].includes(style)) throw TypeError('Invalid edge style');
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
    this.on(window, 'resize', invalidate);
    this.observer = new ResizeObserver(invalidate);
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
    this.paint();
  }
  paint() {
    if (this.dead) return;
    const el = this.scroll;
    const distance =
      this.side === 'top' ? el.scrollTop : el.scrollHeight - el.clientHeight - el.scrollTop;
    const progress = clamp(distance / this.distance, 0, 1);
    if (progress === this.progress) return;
    this.progress = progress;
    this.veil.hidden = !progress;
    this.veil.style.opacity = progress * progress * (3 - 2 * progress);
  }
  refresh() {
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
