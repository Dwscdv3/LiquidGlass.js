import { headerEdge } from './edge.js';
import { bindControlLight } from './control-light.js';
import { scaleOf } from './metrics.js';
import { Enhancement, disabled, element, emit, reduceMotion, uid, restoreAttr } from './dom.js';
import { clamp } from './optics.js';
import { wrap, updateInput } from './controls.js';

function enabledIndex(options, index, direction = 1) {
  const n = options.length;
  const start = clamp(index, 0, n - 1);
  for (let i = 0; i < n; i++) {
    for (const k of [start + i * direction, start - i * direction]) {
      if (options[k] && !options[k].hidden && !disabled(options[k])) return k;
    }
  }
  return -1;
}

export function paintWheelRows(rows, center, previous, reduced) {
  if (center === previous) return;
  // Tilt and opacity saturate three rows away. Include the entire swept
  // interval on a jump: skipped rows must flip from +60° to -60° too.
  const start = previous == null ? 0 : Math.max(0, Math.ceil(Math.min(previous, center) - 3));
  const end =
    previous == null ? rows.length : Math.min(rows.length, Math.ceil(Math.max(previous, center) + 3));
  for (let i = start; i < end; i++) {
    const a = clamp(i - center, -3, 3);
    const style = rows[i].style;
    style.transform = reduced
      ? 'none'
      : 'perspective(320px) rotateX(' + -a * 20 + 'deg) scale(' + (1 - Math.abs(a) * 0.055) + ')';
    style.opacity = clamp(1 - Math.abs(a) * 0.265, 0.14, 1);
  }
}

// The select remains in the form. Options in the wheel reflect its value and
// disabled state. A single scrollable list allows native touch momentum.
export class GlassWheel extends Enhancement {
  constructor(select, { rowHeight } = {}) {
    super(select);
    if (!select.matches('select:not([multiple])')) throw TypeError('Use a single-selection HTML select');
    this.rowHeight = rowHeight;
    this.attr(select, 'hidden', '');
    this.shell = wrap(this, 'lg-wheel');
    bindControlLight(this.shell, this.events.signal);
    const list = (this.list = element('div', 'lg-wheel-roll'));
    list.setAttribute('role', 'listbox');
    list.setAttribute(
      'aria-label',
      select.getAttribute('aria-label') || select.labels?.[0]?.textContent.trim() || '选择'
    );
    this.shell.append(list);
    this.motion = reduceMotion();
    this.on(this.motion, 'change', () => {
      this.center = undefined;
      this.paint();
    });
    this.on(list, 'scroll', () => {
      if (!this.scrolling) {
        this.scrolling = requestAnimationFrame(() => {
          this.scrolling = 0;
          this.paint();
        });
      }
      if (!this.programmatic) {
        const index = this.nearest();
        if (index !== -1 && index !== select.selectedIndex) {
          select.selectedIndex = index;
          this.stepping = true;
          select.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
    });
    this.on(list, 'scrollend', () => {
      if (this.programmatic) {
        this.programmatic = false;
        return;
      }
      const i = this.nearest();
      if (i >= 0) this.scroll(i, true);
      if (this.stepping) {
        this.stepping = false;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    for (const type of ['pointerdown', 'wheel', 'touchstart'])
      this.on(
        list,
        type,
        () => {
          this.programmatic = false;
        },
        { passive: true }
      );
    this.on(list, 'click', (e) => {
      const item = e.target.closest('[data-index]');
      if (item && !disabled(item)) this.choose(Number(item.dataset.index));
    });
    this.on(list, 'keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const old = select.selectedIndex;
      const next = {
        ArrowUp: old - 1,
        ArrowDown: old + 1,
        Home: 0,
        End: select.options.length - 1,
        PageDown: old + 4,
        PageUp: old - 4,
      }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      this.choose(enabledIndex(select.options, next, next < old ? -1 : 1));
    });
    this.on(select, 'change', () => {
      if (!this.updating) this.refresh();
    });
    this.observer = new MutationObserver(() => this.rebuild());
    this.observer.observe(select, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['disabled', 'selected', 'label', 'hidden'],
    });
    this.resize = new ResizeObserver(() => this.refresh());
    this.resize.observe(list);
    this.rebuild();
  }
  rebuild() {
    // Hidden options keep their native indices but consume no scroll space.
    // Build both directions here, including after option or optgroup edits.
    this.rows = [];
    this.positions = [];
    this.center = this.active = undefined;
    this.list.removeAttribute('aria-activedescendant');
    this.list.replaceChildren(
      ...Array.from(this.host.options, (option, i) => {
        const item = element('div', '', option.label);
        item.dataset.index = i;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-disabled', String(disabled(option)));
        item.hidden = option.hidden;
        item.id = uid('option');
        this.positions.push(item.hidden ? -1 : this.rows.length);
        if (!item.hidden) {
          item.setAttribute('aria-selected', 'false');
          this.rows.push(item);
        }
        return item;
      })
    );
    this.refresh();
  }
  nearest() {
    const center = this.list.scrollTop / this.height;
    const row = this.rows[clamp(Math.round(center), 0, this.rows.length - 1)];
    if (!row) return -1;
    return enabledIndex(this.host.options, +row.dataset.index, center < this.center ? -1 : 1);
  }
  paint() {
    if (this.dead) return;
    const center = this.list.scrollTop / this.height;
    paintWheelRows(this.rows, center, this.center, this.motion.matches);
    this.center = center;
    // Keyboard selection changes before the smooth scroll reaches its row.
    const active = this.rows[this.positions[this.host.selectedIndex]];
    if (active === this.active) return;
    this.active?.setAttribute('aria-selected', 'false');
    this.active = active;
    if (active) {
      active.setAttribute('aria-selected', 'true');
      this.list.setAttribute('aria-activedescendant', active.id);
    } else this.list.removeAttribute('aria-activedescendant');
  }
  scroll(index, immediate) {
    if (!this.list.clientHeight) return;
    const position = this.positions[index];
    if (position == null) return this.paint();
    const top = Math.max(0, position) * this.height;
    if (Math.abs(this.list.scrollTop - top) > 0.5) {
      this.programmatic = true;
      this.list.scrollTo({ top, behavior: immediate || this.motion.matches ? 'instant' : 'smooth' });
    }
    this.paint();
  }
  refresh() {
    this.height =
      this.rowHeight === undefined ? 38 * scaleOf(this.shell) : clamp(this.rowHeight, 28, 64);
    if (this.rowHeight !== undefined) this.shell.style.setProperty('--lg-wheel-row', this.height + 'px');
    const inert = disabled(this.host);
    this.list.tabIndex = inert ? -1 : 0;
    this.list.inert = inert;
    this.list.setAttribute('aria-disabled', String(inert));
    this.scroll(this.host.selectedIndex, true);
  }
  choose(i) {
    if (i < 0 || disabled(this.host) || !this.host.options[i] || disabled(this.host.options[i])) return;
    const previous = this.host.selectedIndex;
    this.host.selectedIndex = i;
    this.stepping = false;
    this.scroll(i, false);
    if (previous !== i) {
      this.updating = true;
      try {
        updateInput(this.host);
      } finally {
        this.updating = false;
      }
    }
  }
  destroy() {
    this.resize.disconnect();
    this.observer.disconnect();
    cancelAnimationFrame(this.scrolling);
    super.destroy();
  }
}

// For a sidebar, thumbnail grid, or a single-select list. Author the entries
// as ordinary buttons. Selection can optionally show an aria-controls pane.
export class GlassList extends Enhancement {
  constructor(host, { selected, columns = 1, multiple = false, header, edge } = {}) {
    super(host);
    this.columns = columns;
    this.multiple = multiple;
    this.items = Array.from(host.children).filter((b) => b.matches('button,[data-lg-item]'));
    if (!this.items.length) throw TypeError('List needs button children');
    this.edge = headerEdge(this, header, host, edge);
    bindControlLight(host, this.events.signal, (el) => this.items.find((row) => row.contains(el)));
    this.values = new Set();
    if (!host.hasAttribute('role')) this.attr(host, 'role', 'group');
    for (const [i, item] of this.items.entries()) {
      if (item.getAttribute('aria-pressed') === 'true') this.values.add(i);
      this.undo.push(restoreAttr(item, 'aria-pressed'), restoreAttr(item, 'tabindex'));
      if (!item.matches('button')) this.attr(item, 'role', 'button');
      const pane = this.pane(i);
      if (pane) this.undo.push(restoreAttr(pane, 'hidden'));
      this.on(item, 'click', () => this.select(i));
      this.on(item, 'keydown', (e) => {
        if (!item.matches('button') && [' ', 'Enter'].includes(e.key)) {
          e.preventDefault();
          item.click();
          return;
        }
        const dx = getComputedStyle(host).direction === 'rtl' ? -1 : 1;
        const count = typeof columns === 'function' ? columns(host) : columns;
        const next = {
          ArrowLeft: i - dx,
          ArrowRight: i + dx,
          ArrowUp: i - count,
          ArrowDown: i + count,
          Home: 0,
          End: this.items.length - 1,
        }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        const index = enabledIndex(this.items, next, next < i ? -1 : 1);
        if (index < 0) return;
        this.items[index].focus();
        if (!multiple) this.select(index);
        else this.mark(index);
      });
    }
    this.selected = enabledIndex(this.items, selected ?? this.values.keys().next().value ?? 0);
    if (!multiple) this.values = new Set([this.selected]);
    this.mark(this.selected);
  }
  pane(i) {
    const id = this.items[i]?.getAttribute('aria-controls');
    return id && this.host.getRootNode().getElementById?.(id);
  }
  mark(index) {
    this.items.forEach((item, i) => {
      item.tabIndex = i === index ? 0 : -1;
      item.setAttribute('aria-pressed', String(this.values.has(i)));
      const panel = this.pane(i);
      if (panel) panel.hidden = !this.values.has(i);
    });
  }
  select(index) {
    if (this.dead || !this.items[index] || disabled(this.items[index])) return;
    if (!this.multiple && index === this.selected) return;
    this.selected = index;
    if (!this.multiple) this.values.clear();
    if (this.values.has(index)) this.values.delete(index);
    else this.values.add(index);
    this.mark(index);
    emit(this.host, 'glassselect', { index, indices: Array.from(this.values), item: this.items[index] });
  }
}
