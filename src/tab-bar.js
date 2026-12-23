import { TabMaterial } from './tab-material.js';
import { scaleOf } from './metrics.js';
import { Enhancement, action, element, emit, reduceMotion, restoreAttr, searchContent } from './dom.js';
import { Spring } from './motion.js';
import { GlassTabs } from './tabs.js';
import { GlassButton } from './button.js';
import { clamp } from './optics.js';
import { glyph, symbols } from './symbols.js';
import { bindClear, refreshClear } from './clear-button.js';

const surface = {
  interactive: false,
  variant: 'regular',
  bezel: 13,
  blur: 13,
  saturation: 1.45,
  refraction: 18,
  shine: 0.61,
};

// Keep the tab hit area stable throughout compaction. Move the painted glass,
// icons and accessory instead of shrinking the coordinate system used to
// select a tab. A hold on the compact icon can continue into a normal slide.
export class GlassTabBar extends Enhancement {
  constructor(
    host,
    { scrollTarget, selected = 0, distance = 24, compact = false, activateOnSelect = false } = {}
  ) {
    super(host);
    const rail = (this.rail = host.querySelector(':scope > [data-lg-rail]'));
    if (!rail || !rail.children.length || Array.from(rail.children).some((b) => !b.matches('button')))
      throw TypeError('Add [data-lg-rail] with button children');
    this.accessory = host.querySelector(':scope > [data-lg-accessory]');
    this.field = host.querySelector(':scope > input[type=search]');
    if (!Number.isInteger(selected) || !rail.children[selected]) throw RangeError('Invalid selection');
    for (const node of [host, rail]) {
      if (!node.hasAttribute('style'))
        this.undo.push(() => {
          if (!node.style.length && node.hasAttribute('style')) node.removeAttribute('style');
        });
    }
    this.cls(host, 'lg-tab-bar');
    this.cls(rail, 'lg-tabs');
    this.tabs = new GlassTabs(rail, { selected, activateOnSelect, glass: false });
    this.motion = reduceMotion();
    this.compact = compact;
    this.searching = false;
    this.fold = new Spring(+compact);
    this.searchLevel = new Spring();
    for (const name of ['data-compact', 'data-searching', 'data-accessory'])
      this.undo.push(restoreAttr(host, name));
    host.toggleAttribute('data-accessory', !!this.accessory);
    host.toggleAttribute('data-compact', compact);
    host.toggleAttribute('data-searching', false);
    const preserve = (el, keys) => {
      const style = el.style;
      const hadStyle = el.hasAttribute('style');
      const entries = keys.map((k) => [k, style.getPropertyValue(k), style.getPropertyPriority(k)]);
      this.undo.push(() => {
        for (const [key, value, priority] of entries)
          if (value) style.setProperty(key, value, priority);
          else style.removeProperty(key);
        if (!hadStyle && !style.length) el.removeAttribute('style');
      });
    };
    preserve(host, ['--lg-rail', '--lg-unit', '--lg-fold', '--lg-lookup', '--lg-expanded']);
    preserve(rail, ['visibility', 'overflow', 'pointer-events']);
    this.undo.push(restoreAttr(rail, 'inert'));
    const plate = (this.plate = element('span', 'lg-tab-plate'));
    plate.setAttribute('aria-hidden', 'true');
    host.insertBefore(plate, rail);
    this.undo.push(() => plate.remove());
    const glass = this.ensureGlass(plate, surface);
    this.material = new TabMaterial(this, glass);
    this.tabs.underlay = plate;
    this.tabs.hasSearch = !!this.field;
    const accessory = this.accessory;
    if (accessory) {
      preserve(accessory, ['inset-inline-start', 'width', 'bottom']);
      this.ensureGlass(accessory, surface);
    }
    for (const button of this.tabs.buttons) {
      preserve(button, ['translate', 'opacity', 'pointer-events', 'visibility']);
      this.undo.push(restoreAttr(button, 'inert'));
    }
    this.tabs.anchorIndex = (e) => {
      if (!this.origin || this.origin.id !== e.pointerId) return;
      if (Math.hypot(e.clientX - this.origin.x, e.clientY - this.origin.y) < 10)
        return this.origin.index;
      this.origin = null;
    };
    this.tabs.onPaint = (x, level) => {
      this.syncLens(x);
      this.material.paint(x, level);
    };
    this.on(
      rail,
      'pointerdown',
      (e) => {
        if (!e.isPrimary || e.button || !this.compact) return;
        this.origin = { x: e.clientX, y: e.clientY, id: e.pointerId, index: this.tabs.selected };
        this.setCompact(false);
      },
      { capture: true }
    );
    this.on(rail, 'keydown', () => this.setCompact(false), { capture: true });
    this.on(rail, 'focusin', (e) => {
      if (e.target.matches(':focus-visible')) this.setCompact(false);
    });
    this.on(rail, 'glassselect', () => {
      this.setCompact(false);
      this.paint();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      this.on(rail, type, () => {
        this.origin = null;
      });
    if (this.field) this.installSearch();
    const scroll =
      scrollTarget ||
      (host.dataset.lgScroll && host.getRootNode().getElementById?.(host.dataset.lgScroll)) ||
      host.closest('[data-lg-scroll-root]');
    if (scroll) {
      let last = scroll.scrollTop,
        dy = 0;
      this.on(
        scroll,
        'scroll',
        () => {
          const y = Math.max(0, scroll.scrollTop),
            step = y - last;
          last = y;
          if (this.searching || this.tabs.pointer != null) {
            dy = 0;
            return;
          }
          if (step * dy < 0) dy = 0;
          dy += step;
          if (y < 12 || dy <= -distance) {
            this.setCompact(false);
            dy = 0;
          } else if (dy >= distance && !rail.querySelector(':focus-visible')) {
            this.setCompact(true);
            dy = 0;
          }
        },
        { passive: true }
      );
    }
    this.observer = new ResizeObserver(() => this.refresh());
    this.observer.observe(host);
    this.on(this.motion, 'change', () => this.wake());
    this.refresh();
  }
  installSearch() {
    const input = this.field;
    this.undo.push(restoreAttr(input, 'hidden'), restoreAttr(input, 'inert'));
    if (!input.hasAttribute('aria-label') && !input.labels?.length)
      this.attr(input, 'aria-label', input.placeholder || '搜索');
    const wrap = (this.lookup = element('div', 'lg-tab-search'));
    const icon = (this.find = action('', 'lg-tab-find')),
      done = (this.cancel = action('', 'lg-tab-exit'));
    icon.append(glyph('M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0'));
    icon.setAttribute('aria-label', '搜索');
    icon.setAttribute('aria-expanded', 'false');
    done.append(glyph(symbols.close));
    done.setAttribute('aria-label', '关闭搜索');
    input.before(wrap);
    searchContent(wrap, icon, input);
    this.clear = bindClear(this, input);
    this.clear.inert = true;
    wrap.after(done);
    this.undo.push(() => {
      wrap.replaceWith(input);
      done.remove();
    });
    this.ensureGlass(wrap, { ...surface, interactive: true });
    const button = new GlassButton(done, {
      styled: false,
      bezel: 12,
      blur: 12,
      refraction: 16,
      shine: 0.62,
    });
    this.undo.push(() => button.destroy());
    input.hidden = false;
    input.inert = true;
    done.inert = true;
    this.on(icon, 'click', () => this.search(true));
    this.on(done, 'click', () => this.search(false));
    this.on(wrap, 'keydown', (e) => {
      if (e.key === 'Escape' && !e.isComposing && this.searching) {
        e.stopPropagation();
        e.preventDefault();
        this.search(false);
      }
    });
  }
  search(open) {
    const input = this.field;
    if (!input || this.dead || (open && input.disabled)) return;
    open = Boolean(open);
    if (this.searching === open) {
      if (open) input.focus({ preventScroll: true });
      return;
    }
    this.searching = open;
    if (open) this.setCompact(false);
    this.host.toggleAttribute('data-searching', open);
    this.find.setAttribute('aria-expanded', String(open));
    this.find.tabIndex = open ? -1 : 0;
    this.rail.inert = open;
    input.inert = !open;
    this.cancel.inert = !open;
    this.clear.inert = !open;
    refreshClear(this.clear, input);
    (open ? input : this.find).focus({ preventScroll: true });
    this.wake();
    emit(this.host, 'glasssearch', { open, value: input.value });
  }
  setCompact(value) {
    const compact = Boolean(value);
    if (this.dead || compact === this.compact || (compact && this.searching)) return;
    this.compact = compact;
    this.host.toggleAttribute('data-compact', compact);
    this.paint();
    this.wake();
    emit(this.host, 'glasscollapse', { compact });
  }
  select(index, options) {
    this.tabs.select(index, options);
    this.paint();
  }
  get selected() {
    return this.tabs.selected;
  }
  refresh() {
    if (this.dead) return;
    const width = this.host.clientWidth;
    if (!width) return;
    this.width = width;
    this.unit = clamp(width / 344, 0.73, scaleOf(this.host));
    this.railWidth = width - (this.field ? 72 * this.unit : 0);
    this.rtl = getComputedStyle(this.host).direction === 'rtl';
    this.host.style.setProperty('--lg-rail', this.railWidth + 'px');
    this.host.style.setProperty('--lg-unit', this.unit);
    if (this.field) {
      this.find.disabled = this.field.disabled;
      refreshClear(this.clear, this.field);
    }
    this.tabs.refresh();
    this.paint();
  }
  syncLens(center) {
    if (!this.width) return;
    const amount = clamp(Math.max(this.fold.x, this.searchLevel.x), 0, 1);
    const side = (24 + 8 * clamp(this.searchLevel.x, 0, 1)) * this.unit;
    const offset = ((this.rtl ? this.railWidth - side : side) - center) * amount;
    this.tabs.lens.style.translate = this.tabs.rim.style.translate = offset + 'px';
    this.tabs.inset.style.filter = 'opacity(' + (1 - amount) + ')';
  }
  paint() {
    if (!this.width) return;
    const { host, width: w, unit: u, railWidth, searchLevel, fold, tabs } = this;
    const f = clamp(fold.x, 0, 1.05),
      s = clamp(searchLevel.x, 0, 1);
    const k = clamp(Math.max(f, s), 0, 1);
    const h = 64 * u,
      small = 48 * u,
      gap = 8 * u;
    host.style.setProperty('--lg-fold', f);
    host.style.setProperty('--lg-lookup', s);
    host.style.setProperty('--lg-expanded', 1 - k);
    // Search replaces the expanded rail in the same row. Only scrolling
    // compacts its height, including when opening search from a folded bar.
    const rowHeight = h - (h - small) * Math.min(f, 1);
    const cap = small + (h - small) * s;
    const railSize = railWidth + (cap - railWidth) * k;
    if (k > 0.008 && this.material.pose) this.material.clear();
    this.plate.style.width = railSize + 'px';
    this.plate.style.height = rowHeight + 'px';
    this.plate.style.visibility = this.rail.style.visibility = s === 1 ? 'hidden' : 'visible';
    // Translated labels keep a full slot, even on the compact end cap. Clip
    // the rail alone so invisible hit areas never widen the surrounding feed.
    this.rail.style.overflow = k > 0.5 ? 'clip' : 'visible';
    this.rail.style.pointerEvents = k > 0.5 ? 'none' : 'auto';
    this.plate.style.opacity = s >= 0.6 ? String((1 - s) * 2.5) : '1';
    const slot = railWidth / tabs.buttons.length;
    const dir = this.rtl ? -1 : 1;
    tabs.buttons.forEach((button, index) => {
      const active = index === tabs.selected;
      const tuck = (index + 0.5 - tabs.buttons.length / 2) * (tabs.pitch - slot);
      const offset = ((cap / 2 - (index + 0.5) * slot) * k + tuck * (1 - k)) * dir;
      button.style.translate = offset + 'px ' + ((h - cap) / 2 + 8 * u) * k + 'px';
      button.style.opacity = (1 - s) * (active ? 1 : 1 - k);
      button.style.visibility = (k === 1 && !active) || s === 1 ? 'hidden' : 'visible';
      button.style.pointerEvents = this.searching || (this.compact && !active) ? 'none' : 'auto';
      button.inert = this.compact && !active;
    });
    const index = this.rtl ? tabs.buttons.length - 1 - tabs.position.x : tabs.position.x;
    this.syncLens(railWidth / 2 + (index + 0.5 - tabs.buttons.length / 2) * tabs.pitch);
    if (this.accessory) {
      const left = (small + gap) * f;
      this.accessory.style.insetInlineStart = left + 'px';
      this.accessory.style.width = w - left - (this.field ? left : 0) + 'px';
      this.accessory.style.bottom = (h + gap) * (1 - f) + 'px';
    }
    if (this.field) {
      this.lookup.style.width = rowHeight + (w - gap - 2 * rowHeight) * s + 'px';
      this.lookup.style.height = this.plate.style.height;
      this.lookup.style.insetInlineEnd = (rowHeight + gap) * s + 'px';
      this.cancel.style.width = this.cancel.style.height = this.plate.style.height;
      this.cancel.style.opacity = s;
      this.cancel.style.scale = 0.55 + 0.45 * s;
      this.cancel.style.visibility = s ? 'visible' : 'hidden';
    }
  }
  wake() {
    if (this.motion.matches) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.fold.reset(+this.compact);
      this.searchLevel.reset(+this.searching);
      this.paint();
      return;
    }
    if (this.raf) return;
    let time = this.clock.now();
    const tick = (t) => {
      const dt = clamp((t - time) / 1000, 0, 0.065);
      time = t;
      const a = this.fold.step(+this.compact, dt, 24, 0.85);
      const b = this.searchLevel.step(+this.searching, dt, 23, 0.86);
      this.paint();
      this.raf =
        a !== +this.compact || b !== +this.searching || this.fold.v || this.searchLevel.v
          ? this.clock.frame(tick)
          : 0;
    };
    this.raf = this.clock.frame(tick);
  }
  destroy() {
    if (this.dead) return;
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.tabs.destroy();
    super.destroy();
  }
}
