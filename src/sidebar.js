import { Enhancement, uid, disabled, emit, activeIn, reduceMotion, restoreAttr } from './dom.js';
import { trajectory, mix } from './trajectory.js';

// The settings column stays put while the main scene uncovers it.
// In the capture the last stationary frame and first moving frame are
// 903 ms apart. The initial 33 ms are extrapolated, as is the return.
export const reveal = trajectory(
  [
    [0, 0],
    [17, 98],
    [33, 294],
    [50, 466],
    [67, 664],
    [83, 818],
    [100, 944],
    [117, 1032],
    [133, 1094],
    [150, 1136],
    [167, 1166],
    [183, 1184],
    [200, 1196],
    [233, 1210],
    [267, 1216],
    [300, 1220],
  ].map(([ms, x]) => [ms, x / 1220])
);

export class GlassSidebar extends Enhancement {
  constructor(host, { open = false, mode = 'split' } = {}) {
    super(host);
    const side = (this.side = host.querySelector(':scope > [data-lg-side]'));
    const main = (this.main = host.querySelector(':scope > [data-lg-main]'));
    if (!side || !main || side === main)
      throw TypeError('Expected separate data-lg-side and data-lg-main children');
    if (!['split', 'push'].includes(mode)) throw TypeError('Unknown sidebar mode');
    this.triggers = [...host.querySelectorAll('[data-lg-sidebar-toggle]')].filter(
      (el) =>
        !el.closest('[data-lg="sidebar"],.lg-sidebar') ||
        el.closest('[data-lg="sidebar"],.lg-sidebar') === host
    );
    this.cls(host, 'lg-sidebar');
    this.attr(host, 'data-lg-sidebar-mode', mode);
    if (!side.id) this.attr(side, 'id', uid('sidebar'));
    this.attr(side, 'hidden', null);
    this.undo.push(restoreAttr(side, 'inert'), restoreAttr(main, 'inert'));
    this.mainInert = main.inert;
    const style = host.style,
      name = '--lg-sidebar-offset',
      value = style.getPropertyValue(name);
    const priority = style.getPropertyPriority(name),
      original = host.getAttribute('style'),
      initial = style.cssText;
    this.undo.push(() => {
      if (value) style.setProperty(name, value, priority);
      else style.removeProperty(name);
      if (original === null && !style.length) host.removeAttribute('style');
      else if (original !== null && style.cssText === initial) host.setAttribute('style', original);
    });
    for (const btn of this.triggers) {
      this.attr(btn, 'aria-expanded', String(!!open));
      this.attr(btn, 'aria-controls', side.id);
      this.on(btn, 'click', (e) => {
        if (disabled(btn) || e.defaultPrevented) return;
        e.preventDefault();
        this.toggle();
      });
    }
    this.on(host, 'keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !this.opened) return;
      e.stopPropagation();
      e.preventDefault();
      this.show(false);
    });
    this.motion = reduceMotion();
    this.on(this.motion, 'change', () => {
      if (this.motion.matches) this.finish();
    });
    this.observer = new ResizeObserver(() => this.refresh());
    this.observer.observe(side);
    this.observer.observe(host);
    this.undo.push(() => this.observer.disconnect());
    this.opened = !!open;
    this.position = +this.opened;
    side.inert = !open;
    this.refresh();
  }
  refresh() {
    if (this.dead) return;
    this.width = this.side.offsetWidth;
    this.covered = this.width > 0 && this.width >= this.host.clientWidth - 1;
    this.paint(this.position);
  }
  paint(position) {
    this.position = position;
    this.host.style.setProperty('--lg-sidebar-offset', position * this.width + 'px');
    this.main.inert =
      this.mainInert ||
      (this.covered && this.opened && this.triggers.some((node) => !this.main.contains(node)));
  }
  show(open, { immediate = false } = {}) {
    if (this.dead) return;
    open = !!open;
    const changed = this.opened !== open;
    if (changed) {
      const panel = this.side;
      if (!emit(this.host, open ? 'glassbeforeopen' : 'glassbeforeclose', { panel }) || this.dead)
        return;
      this.opened = open;
      for (const btn of this.triggers) btn.setAttribute('aria-expanded', String(open));
      const restore = !open && panel.contains(activeIn(panel));
      panel.inert = !open;
      this.refresh();
      if (restore)
        this.triggers
          .find((btn) => !panel.contains(btn) && !btn.matches(':disabled'))
          ?.focus({ preventScroll: true });
    } else if (!immediate) return;
    cancelAnimationFrame(this.raf);
    this.pending ||= changed;
    const from = this.position,
      goal = +open;
    if (this.motion.matches || immediate || from === goal || !this.width) {
      this.finish();
      return;
    }
    const start = performance.now();
    const tick = (now) => {
      const age = Math.max(0, now - start);
      if (age >= reveal.duration) {
        this.finish();
        return;
      }
      this.paint(mix(from, goal, reveal.at(age)[0]));
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  toggle() {
    this.show(!this.opened);
  }
  finish() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.paint(+this.opened);
    if (!this.pending) return;
    this.pending = false;
    emit(this.host, this.opened ? 'glassopen' : 'glassclose', { panel: this.side });
  }
  destroy() {
    cancelAnimationFrame(this.raf);
    super.destroy();
  }
}
