import { bindControlLight } from './control-light.js';
import { scaleOf } from './metrics.js';
import { Enhancement, disabled, element, action, emit, reduceMotion, uid, restoreAttr } from './dom.js';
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
    this.list.replaceChildren(
      ...Array.from(this.host.options, (option, i) => {
        const item = element('div', '', option.label);
        item.dataset.index = i;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-disabled', String(disabled(option)));
        item.hidden = option.hidden;
        item.id = uid('option');
        return item;
      })
    );
    this.refresh();
  }
  nearest() {
    const visible = Array.from(this.list.children).filter((c) => !c.hidden);
    const index = clamp(Math.round(this.list.scrollTop / this.height), 0, visible.length - 1);
    return enabledIndex(
      this.host.options,
      Number(visible[index]?.dataset.index ?? -1),
      this.list.scrollTop < this.lastTop ? -1 : 1
    );
  }
  paint() {
    if (this.dead) return;
    const y = this.list.scrollTop;
    this.lastTop = y;
    let n = 0;
    for (const item of this.list.children) {
      if (item.hidden) continue;
      const diff = n++ - y / this.height;
      const selected = +item.dataset.index === this.host.selectedIndex;
      if (selected) this.list.setAttribute('aria-activedescendant', item.id);
      item.setAttribute('aria-selected', String(selected));
      const a = clamp(diff, -3, 3);
      item.style.transform = reduceMotion().matches
        ? 'none'
        : 'perspective(320px) rotateX(' + -a * 20 + 'deg) scale(' + (1 - Math.abs(a) * 0.055) + ')';
      item.style.opacity = clamp(1 - Math.abs(a) * 0.265, 0.14, 1);
    }
  }
  scroll(index, immediate) {
    const item = this.list.children[index];
    if (!item || !this.list.clientHeight) return;
    const top =
      Array.from(this.list.children)
        .filter((c) => !c.hidden)
        .indexOf(item) * this.height;
    if (Math.abs(this.list.scrollTop - top) > 0.5) {
      this.programmatic = true;
      this.list.scrollTo({ top, behavior: immediate || reduceMotion().matches ? 'instant' : 'smooth' });
    }
    this.paint();
  }
  refresh() {
    this.height =
      this.rowHeight === undefined ? 38 * scaleOf(this.shell) : clamp(this.rowHeight, 28, 64);
    if (this.rowHeight !== undefined) this.shell.style.setProperty('--lg-wheel-row', this.height + 'px');
    this.list.tabIndex = disabled(this.host) ? -1 : 0;
    this.list.inert = disabled(this.host);
    this.list.setAttribute('aria-disabled', String(disabled(this.host)));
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
  constructor(host, { selected, columns = 1, multiple = false } = {}) {
    super(host);
    this.columns = columns;
    this.multiple = multiple;
    this.items = Array.from(host.children).filter((b) => b.matches('button,[data-lg-item]'));
    if (!this.items.length) throw TypeError('List needs button children');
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

// The browser's numeric constraints, labels, focus and form value still apply.
export class GlassRating extends Enhancement {
  constructor(input) {
    super(input);
    if (!input.matches('input[type=range]')) throw TypeError('Use a range from 0 to the star count');
    this.count = clamp(Math.floor(+input.max || 5), 1, 10);
    this.attr(input, 'min', '0');
    this.attr(input, 'max', this.count);
    this.attr(input, 'step', 1);
    this.shell = wrap(this, 'lg-rating');
    bindControlLight(this.shell, this.events.signal);
    this.stars = element('span', 'lg-stars');
    this.stars.setAttribute('aria-hidden', 'true');
    this.shell.prepend(this.stars);
    for (let i = 0; i < this.count; i++) this.stars.append(element('span', '', '★'));
    this.on(input, 'input', () => this.refresh());
    this.on(input, 'change', () => this.refresh());
    this.on(input, 'click', (e) => {
      if (!e.detail || disabled(input)) return;
      const bounds = input.getBoundingClientRect();
      const f =
        getComputedStyle(input).direction === 'rtl' ? bounds.right - e.clientX : e.clientX - bounds.left;
      const n = clamp(Math.ceil((this.count * f) / bounds.width), 1, this.count);
      if (input.valueAsNumber !== n) {
        input.valueAsNumber = n;
        updateInput(input);
      }
    });
    this.undo.push(restoreAttr(input, 'aria-valuetext'));
    this.refresh();
  }
  refresh() {
    const value = this.host.valueAsNumber;
    this.host.setAttribute('aria-valuetext', value + ' 星，共 ' + this.count + ' 星');
    Array.from(this.stars.children, (star, i) => {
      star.toggleAttribute('data-active', i < value);
    });
  }
}
