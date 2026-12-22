import { Enhancement, action, element, disabled, emit, uid } from './dom.js';
import { GlassSegment, GlassSlider, wrap } from './controls.js';
import { glyph } from './symbols.js';
import { GlassButton } from './button.js';
import { GlassMenu } from './menu.js';
import { headerEdge } from './edge.js';
import { clamp } from './optics.js';
import { colorGrid, hexRGB, parseHex, spectrumAt, spectrumPoint } from './color-space.js';

const colors = colorGrid();
const names = ['红色', '绿色', '蓝色', '不透明度'];
function iconButton(name, label, d) {
  const button = action('', 'lg-color-' + name);
  button.setAttribute('aria-label', label);
  if (d) button.append(glyph(d));
  return button;
}

const swatch = (hex) => {
  const b = action('', 'lg-color-tile');
  b.value = hex;
  b.style.backgroundColor = hex;
  b.setAttribute('aria-label', hex.toUpperCase());
  return b;
};

// The sRGB value and optional opacity live in the original form, including
// reset, labels and FormData. Internal controls have no form names.
export class GlassColorWell extends Enhancement {
  constructor(input, { opacity, eyedropper = true, edge, ...options } = {}) {
    super(input);
    if (
      !input.matches('input[type=color]') ||
      !parseHex(input.value) ||
      input.hasAttribute('alpha') ||
      input.getAttribute('colorspace') === 'display-p3'
    )
      throw TypeError('Use a six-digit sRGB color input');
    const id = input.dataset.lgOpacity;
    if (id && !opacity) opacity = input.getRootNode().getElementById(id);
    if (
      (id || opacity) &&
      (!opacity?.matches('input[type=range]') ||
        Number(opacity.min || 0) !== 0 ||
        Number(opacity.max || 100) !== 100 ||
        opacity.hasAttribute('data-lg') ||
        opacity.form !== input.form)
    )
      throw TypeError('Use a separate 0–100 range input in the same form for opacity');
    this.alpha = opacity;
    this.shell = wrap(this, 'lg-picker lg-color-control');
    this.attr(input, 'hidden', '');
    if (opacity) this.attr(opacity, 'hidden', '');
    this.button = action('', 'lg-picker-button lg-color-trigger');
    const disc = element('span', 'lg-color-disc');
    disc.dataset.glassContent = '';
    disc.append(element('span', 'lg-color-chip'));
    this.button.append(disc);
    this.name = input.getAttribute('aria-label') || input.labels?.[0]?.textContent.trim() || '选择颜色';
    const p = (this.panel = element('div', 'lg-colors'));
    p.hidden = true;
    p.setAttribute('aria-label', this.name);
    this.shell.append(this.button, p);
    this.dirty = new Set();
    this.sliders = [];
    this.entries = [];
    const bar = element('div', 'lg-color-heading');
    const done = iconButton('done', '完成');
    done.dataset.lgDismiss = '';
    done.dataset.primary = '';
    const drop = iconButton(
      'drop',
      '吸取屏幕颜色',
      'M13 7 17 3Q19 1 21 3Q23 5 21 7L17 11ZM11 6 18 13M13 8 4 17 3 21 7 20 16 11'
    );
    drop.disabled = !eyedropper || !window.EyeDropper || !window.isSecureContext;
    if (drop.disabled) drop.style.visibility = 'hidden';
    else this.on(drop, 'click', () => this.pick());
    bar.append(drop, element('strong', '', '颜色'), done);
    const modes = element('div', 'lg-color-modes');
    const namesOfModes = ['网格', '光谱', '滑块'];
    modes.setAttribute('aria-label', '选色方式');
    const panes = element('div', 'lg-color-panes');
    this.views = namesOfModes.map((name, i) => {
      const b = action(name);
      const view = element('div', ['lg-color-grid', 'lg-color-field', 'lg-color-channels'][i]);
      view.id = uid('color');
      view.setAttribute('aria-label', name);
      b.setAttribute('aria-controls', view.id);
      modes.append(b);
      panes.append(view);
      return view;
    });
    const body = element('div', 'lg-color-body');
    body.append(modes, panes);
    p.append(bar, body);
    for (const button of [drop, done]) {
      button.dataset.lgIcon = button === done ? 'done' : '';
      const control = new GlassButton(button);
      this.undo.push(() => control.destroy());
    }
    this.segment = new GlassSegment(modes);
    this.grid();
    this.spectrum();
    for (let i = 0; i < 3; i++) this.channel(i, this.views[2]);
    this.hex = element('input');
    this.hex.setAttribute('aria-label', '十六进制 sRGB');
    this.hex.spellcheck = false;
    this.hex.maxLength = 7;
    this.hex.autocomplete = 'off';
    const line = element('label', 'lg-color-hex', '十六进制 sRGB');
    line.append(this.hex);
    this.views[2].append(line);
    this.on(this.hex, 'input', () => {
      const rgb = parseHex(this.hex.value);
      const valid = !!rgb;
      this.hex.setAttribute('aria-invalid', String(!valid));
      if (valid && this.hex.value.replace(/^#/, '').length === 6) this.apply(rgb, false);
    });
    this.on(this.hex, 'change', () => this.finishHex());
    this.on(this.hex, 'blur', () => this.finishHex());
    this.on(p, 'keydown', (e) => {
      if (e.target.matches('input') && e.key === 'Enter') {
        e.preventDefault();
        e.target.blur();
      }
    });
    if (opacity) this.channel(3, body);
    this.preview = element('div', 'lg-color-chip');
    const bottom = element('div', 'lg-color-bottom');
    this.saved = element('div', 'lg-color-saved');
    const add = iconButton('add', '存入当前色板', 'M5 12h14M12 5v14');
    this.on(add, 'click', () => {
      const list = [...this.saved.children];
      const alpha = this.alpha?.value ?? '100';
      const found = list.find((b) => b.value === this.host.value && b.dataset.opacity === alpha);
      if (found) found.remove();
      if (this.saved.children.length >= 5) this.saved.lastElementChild.remove();
      const tile = swatch(this.host.value);
      tile.dataset.opacity = alpha;
      if (this.alpha) {
        tile.setAttribute('aria-label', this.preview.title);
        tile.style.setProperty('--lg-swatch', tile.value);
        tile.style.setProperty('--lg-alpha', Number(alpha) / 100);
        tile.classList.add('lg-color-chip');
      }
      this.saved.prepend(tile);
      this.paint();
    });
    this.on(this.saved, 'click', (e) => {
      if (!e.target.matches('button') || disabled(input) || input.readOnly) return;
      if (this.alpha && !disabled(this.alpha)) this.send(this.alpha, e.target.dataset.opacity);
      this.apply(parseHex(e.target.value), true);
    });
    bottom.append(this.preview, this.saved, add);
    body.append(bottom);
    // Avoid exposing an internal slider's draft value as an extra form event.
    for (const type of ['input', 'change']) this.on(p, type, (e) => e.stopPropagation());
    this.menu = new GlassMenu(
      this.button,
      p,
      { ...options, mode: 'popover' },
      { width: 358, radius: 34, scrollport: body }
    );
    this.edge = headerEdge(this, bar, body, edge);
    this.on(this.button, 'glassbeforeopen', () => this.refresh());
    this.on(this.button, 'glassclose', () => {
      this.request?.abort();
      this.commit();
    });
    this.on(input, 'click', (e) => {
      if (e.defaultPrevented) return;
      e.preventDefault();
      if (!disabled(input)) this.menu.open({ keyboard: !e.detail });
    });
    this.observer = new MutationObserver(() => this.refresh());
    for (const control of [input, opacity].filter(Boolean)) {
      this.on(control, 'input', () => {
        if (!this.sending) this.refresh();
      });
      this.on(control, 'change', () => {
        if (!this.sending) this.refresh();
      });
      this.observer.observe(control, {
        attributes: true,
        attributeFilter: ['disabled', 'value', 'readonly'],
      });
    }
    this.refresh();
  }
  drag(node, select) {
    let pointer = null;
    const update = (e) => {
      const r = node.getBoundingClientRect();
      select(clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1));
    };
    this.on(node, 'pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0 || pointer !== null) return;
      e.preventDefault();
      pointer = e.pointerId;
      node.setPointerCapture(pointer);
      node.dataset.picking = '';
      update(e);
    });
    this.on(node, 'pointermove', (e) => {
      if (e.pointerId === pointer) update(e);
    });
    const end = (e) => {
      if (pointer !== e.pointerId) return;
      if (e.type === 'pointerup') update(e);
      delete node.dataset.picking;
      pointer = null;
      this.commit();
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this.on(node, type, end);
  }
  grid() {
    const grid = this.views[0];
    grid.setAttribute('role', 'group');
    this.tiles = colors.map((hex) => {
      const tile = swatch(hex);
      tile.tabIndex = -1;
      tile.setAttribute('aria-pressed', 'false');
      return tile;
    });
    grid.append(...this.tiles);
    this.drag(grid, (x, y) => {
      const index = Math.min(11, Math.floor(x * 12)) + 12 * Math.min(9, Math.floor(y * 10));
      this.apply(parseHex(colors[index]), false);
    });
    this.on(grid, 'click', (e) => {
      if (!e.detail && e.target.matches('button')) this.apply(parseHex(e.target.value), true);
    });
    this.on(grid, 'keydown', (e) => {
      const i = this.tiles.indexOf(e.target);
      if (i < 0) return;
      const offset = {
        ArrowLeft: -1,
        ArrowRight: 1,
        ArrowUp: -12,
        ArrowDown: 12,
        Home: -i,
        End: 119 - i,
      }[e.key];
      if (offset === undefined) return;
      e.preventDefault();
      const item = this.tiles[clamp(i + offset, 0, 119)];
      this.apply(parseHex(item.value), true);
      item.focus({ preventScroll: true });
    });
  }
  spectrum() {
    const field = this.views[1];
    this.dot = element('span', 'lg-color-dot');
    field.append(this.dot);
    field.tabIndex = 0;
    field.setAttribute('role', 'group');
    field.setAttribute('aria-description', '左右调整色相，上下调整明度。按住 Shift 加快调整。');
    const pick = (x, y, end) => {
      this.point = [x, y];
      this.apply(spectrumAt(x, y), end, true);
    };
    this.drag(field, (x, y) => pick(x, y, false));
    this.on(field, 'keydown', (e) => {
      const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
        e.key
      ];
      if (!delta) return;
      e.preventDefault();
      const [x, y] = this.point,
        step = e.shiftKey ? 0.1 : 0.01;
      pick(clamp(x + delta[0] * step, 0, 1), clamp(y + delta[1] * step, 0, 1), true);
    });
  }
  channel(i, parent) {
    const row = element('div', 'lg-color-row');
    const label = element('label', '', names[i]);
    const range = element('input');
    range.type = 'range';
    range.id = uid('channel');
    range.min = '0';
    range.max = i === 3 ? '100' : '255';
    range.step = i === 3 ? this.alpha.step || '1' : '1';
    label.htmlFor = range.id;
    const number = element('input');
    number.inputMode = 'numeric';
    number.autocomplete = 'off';
    number.maxLength = 3;
    number.setAttribute('aria-label', names[i] + (i === 3 ? '百分比' : '数值'));
    row.append(label, range, number);
    parent.append(row);
    const slider = new GlassSlider(range);
    this.sliders.push(slider);
    this.entries.push(number);
    const apply = (v) => {
      if (i === 3) {
        if (!disabled(this.alpha)) {
          this.send(this.alpha, String(v));
          this.paint();
        }
      } else {
        const next = parseHex(this.host.value);
        next[i] = v;
        this.apply(next, false);
      }
    };
    this.on(range, 'input', () => apply(range.valueAsNumber));
    this.on(range, 'change', () => this.commit());
    this.on(number, 'input', () => {
      const valid = /^\d{1,3}$/.test(number.value) && Number(number.value) <= Number(range.max);
      number.setAttribute('aria-invalid', String(!valid));
      if (valid) apply(Number(number.value));
    });
    const finish = () => {
      number.removeAttribute('aria-invalid');
      number.value = range.value;
      this.commit();
    };
    this.on(number, 'change', finish);
    this.on(number, 'blur', finish);
  }
  async pick() {
    if (!this.menu.opened || this.dead) return;
    this.request?.abort();
    const controller = (this.request = new AbortController());
    try {
      const result = await new window.EyeDropper().open({ signal: controller.signal });
      if (!controller.signal.aborted && this.menu.opened && !this.dead)
        this.apply(parseHex(result.sRGBHex), true);
    } catch (error) {
      if (error.name !== 'AbortError' && !controller.signal.aborted)
        emit(this.host, 'glasserror', { error });
    }
  }
  finishHex() {
    const next = parseHex(this.hex.value);
    if (next) this.apply(next, true);
    this.hex.value = this.host.value.slice(1).toUpperCase();
    this.hex.removeAttribute('aria-invalid');
  }
  send(input, value) {
    if (input.value === value) return;
    const before = input.value;
    input.value = value;
    if (before === input.value) return;
    this.dirty.add(input);
    this.sending = true;
    try {
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } finally {
      this.sending = false;
    }
  }
  commit() {
    const changed = Array.from(this.dirty);
    this.dirty.clear();
    for (const input of changed) input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  apply(rgb, final, keepPoint = false) {
    if (!rgb || this.dead || disabled(this.host) || this.host.readOnly) return;
    this.send(this.host, hexRGB(rgb));
    if (!this.dead) this.paint(keepPoint);
    if (final) this.commit();
  }
  paint(keepPoint = false) {
    const input = this.host,
      hex = input.value;
    const rgb = parseHex(hex);
    if (!rgb) return;
    const opacity = this.alpha ? this.alpha.valueAsNumber : 100;
    for (const el of [this.button, this.panel]) {
      el.style.setProperty('--lg-swatch', hex);
      el.style.setProperty('--lg-alpha', opacity / 100);
    }
    const description = hex.toUpperCase() + (this.alpha ? ' ' + opacity + '%' : '');
    this.button.setAttribute('aria-label', this.name + ' ' + description);
    this.preview.title = description;
    const selected = colors.indexOf(hex);
    if (this.index !== selected) {
      const old = this.tiles[Math.max(0, this.index ?? 0)];
      old.tabIndex = -1;
      old.setAttribute('aria-pressed', 'false');
      const current = this.tiles[Math.max(0, selected)];
      current.tabIndex = 0;
      current.setAttribute('aria-pressed', String(selected >= 0));
      this.index = selected;
    }
    for (const b of this.saved.children)
      b.setAttribute('aria-pressed', String(b.value === hex && Number(b.dataset.opacity) === opacity));
    if (!keepPoint) this.point = spectrumPoint(rgb, this.point?.[0]);
    this.dot.style.left = this.point[0] * 100 + '%';
    this.dot.style.top = this.point[1] * 100 + '%';
    this.views[1].setAttribute('aria-label', '光谱 ' + hex.toUpperCase());
    const focused = this.panel.getRootNode().activeElement;
    if (this.hex !== focused) {
      this.hex.value = hex.slice(1).toUpperCase();
      this.hex.removeAttribute('aria-invalid');
    }
    for (const [i, slider] of this.sliders.entries()) {
      const entry = this.entries[i],
        range = slider.host;
      range.disabled = entry.disabled = i === 3 && disabled(this.alpha);
      const value = String(i === 3 ? opacity : rgb[i]);
      if (entry !== focused) {
        entry.value = value;
        entry.removeAttribute('aria-invalid');
      }
      if (range.value !== value) {
        range.value = value;
        slider.refresh();
      }
      const color = (limit) =>
        i === 3 ? hex + (limit ? 'ff' : '00') : hexRGB(rgb.map((n, k) => (k === i ? limit : n)));
      slider.track.style.setProperty('--lg-low', color(0));
      slider.track.style.setProperty('--lg-high', color(255));
    }
  }
  refresh() {
    this.button.disabled = disabled(this.host) || this.host.readOnly;
    if (this.button.disabled && this.menu.opened) this.menu.close({ immediate: true });
    this.paint();
  }
  destroy() {
    if (this.dead) return;
    this.request?.abort();
    this.observer.disconnect();
    this.menu.destroy();
    this.segment.destroy();
    for (const slider of this.sliders) slider.destroy();
    super.destroy();
  }
}
