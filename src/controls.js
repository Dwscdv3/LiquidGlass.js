import { bindControlLight } from './control-light.js';
import { buttonMaterial } from './settings.js';
import { scaleOf, pressLength } from './metrics.js';
import {
  Enhancement,
  element,
  action,
  emit,
  reduceMotion,
  searchContent,
  addClass,
  updateInput,
} from './dom.js';
import { Spring, illumination, liftLayer } from './motion.js';
import { Droplet, SliderPull, SwitchTint, liftTimeScale, sliderFill } from './droplet.js';
import { dropletLens } from './droplet-optics.js';
import { clamp } from './optics.js';
import { makeBackdrop } from './backdrop.js';
import { GlassMenu } from './menu.js';
import { GlassCaret } from './caret.js';
import { bindClear, refreshClear } from './clear-button.js';
import { GlassTabs } from './tabs.js';
import { white4x } from './white.js';
import { watchTheme } from './theme.js';

export { updateInput };
export function wrap(instance, cls) {
  const input = instance.host;
  const shell = element('span', 'lg-control ' + cls);
  input.before(shell);
  shell.append(input);
  instance.undo.push(() => {
    if (shell.contains(input)) shell.replaceWith(input);
    else shell.remove();
  });
  // A trusted reset button can run microtasks before the browser restores
  // default values. Wait for the reset algorithm to finish, even for touch.
  if (input.form) {
    let timer;
    instance.on(input.form, 'reset', (event) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!instance.dead && !event.defaultPrevented) instance.refresh();
      }, 0);
    });
    instance.undo.push(() => clearTimeout(timer));
  }
  return shell;
}

const switchGloss = 'linear-gradient(160deg,#17273e0f,transparent 48%,#ffffff0b 68%,#ffffff38)';
const switchBacking = '#ffffff0f';

// Opening a sheet reveals several tracks at once. Installing one SVG lens
// dirties style and layout for the next measurement. Read the whole delivery
// first, then paint all the thumbs before this same frame is presented.
const trackObservers = new WeakMap();
const trackOwners = new WeakMap();
function resizeTracks(entries) {
  const sizes = entries.map(({ target }) => trackOwners.get(target)?.measure());
  let failure;
  for (const size of sizes) {
    if (!size) continue;
    try {
      size.track.applyLayout(size);
    } catch (error) {
      // A single failed lens must not lose the rest of this delivery.
      failure ??= error;
    }
  }
  if (failure) throw failure;
}

// Keep the browser's value model, keyboard, label and form submission.
// The overlaid thumb changes from an opaque pill into a refracting lens.
class GlassTrack extends Enhancement {
  constructor(input, isSwitch) {
    super(input);
    if (!input.matches(isSwitch ? 'input[type=checkbox]' : 'input[type=range]'))
      throw TypeError('Expected a native ' + (isSwitch ? 'checkbox' : 'range'));
    this.isSwitch = isSwitch;
    if (isSwitch) this.attr(input, 'role', 'switch');
    this.shell = wrap(this, isSwitch ? 'lg-switch' : 'lg-range');
    this.track = element('span', 'lg-track');
    this.fill = element('span', 'lg-track-fill');
    this.track.append(this.fill);
    this.thumb = element('span', 'lg-knob');
    this.thumb.setAttribute('aria-hidden', 'true');
    this.shell.prepend(this.track, this.thumb);
    bindControlLight(this.shell, this.events.signal, this.track);
    this.lens = makeBackdrop(this.thumb, true);
    const pane = this.lens.pane.style;
    if (isSwitch) {
      pane.background = switchBacking;
      pane.boxShadow =
        'inset 1px 1px 1px #15305732,inset 1px 4px 9px #10234020,inset -1px -1px 1px #fff8';
    } else {
      // On white, the raised lens is defined by its darker upper arc.
      // Keep it under the solid thumb so it appears with the existing lift.
      watchTheme(input, 'inherit', this.events.signal, (theme) => {
        this.lightSlider = theme === 'light';
        pane.background = this.lightSlider
          ? 'linear-gradient(#15234424,#1e244107 39%,#1b254408)'
          : 'linear-gradient(165deg,#ffffff0d,#ffffff1a 55%,#ffffff14)';
        pane.boxShadow = this.lightSlider
          ? 'inset 0 1px 1px #0b21485c,inset 0 3px 5px #10193119,inset 0 -1px 1px #fff9'
          : 'inset 0 -1px 1px #ffffff40,inset 0 1px 3px #17191c19';
        this.paint();
      });
    }
    this.solid = element('span', 'lg-knob-solid');
    this.rim = element('span', 'lg-knob-rim');
    this.thumb.append(this.solid, this.rim);
    this.light = illumination(this.thumb);
    this.media = matchMedia('(dynamic-range: high)');
    this.motion = reduceMotion();
    this.lift = new Spring();
    this.droplet = new Droplet();
    if (isSwitch) {
      this.raised = false;
      this.tint = new SwitchTint(input.checked);
      this.pulse = element('span', 'lg-switch-pulse');
      this.track.append(this.pulse);
    } else this.pull = new SliderPull();
    this.position = new Spring(this.fraction());
    this.target = this.position.x;
    this.down = false;
    this.travelling = false;
    this.on(input, 'input', (event) => {
      // Native range inputs jump on pointerdown, before we know how
      // long the user will hold. Animate that jump from the current
      // position. The native value and input/change events stay immediate.
      // A switch starts its throw on click, after the pointer is released.
      const jump = isSwitch ? !this.down : this.point && !this.point.moved;
      if (jump && event.isTrusted && this.fraction() !== (isSwitch ? this.target : this.position.x)) {
        this.travelling = true;
        this.needsLift = true;
      }
      this.refresh();
    });
    this.on(input, 'change', () => this.refresh());
    this.on(this.media, 'change', () => this.layout());
    this.on(this.motion, 'change', () => this.refresh());
    this.on(input, 'pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary || input.matches(':disabled') || e.defaultPrevented) return;
      input.setPointerCapture(e.pointerId);
      this.down = true;
      if (isSwitch) this.travelling = false;
      this.ignoreClick = false;
      this.holdUntil = this.clock.now() + 96;
      this.needsLift = true;
      this.point = { id: e.pointerId, x: e.clientX, initial: this.fraction(), moved: false };
      this.pull?.start(e.clientX, this.shell, this.distance, this.point.initial, this.direction);
      this.wake();
    });
    this.on(input, 'pointermove', (e) => {
      const point = this.point;
      if (e.pointerId !== point?.id) return;
      const dx = e.clientX - point.x;
      if (Math.abs(dx) > 4) point.moved = true;
      if (!isSwitch) {
        // Use direct tracking as soon as a tap becomes a drag, even
        // when the first native value happened to be snapped to a step.
        if (point.moved) this.travelling = false;
        if (!this.motion.matches) {
          this.pull.move(e.clientX);
          if (this.pull.target || this.pull.animation) this.wake();
        }
        return;
      }
      if (point.moved) {
        this.target = clamp(point.initial + (dx / (this.distance || 24)) * this.direction, 0, 1);
        this.tint.preview(this.target);
        this.wake();
      }
    });
    const end = (e) => {
      const point = this.point;
      if (!point || (e.pointerId !== undefined && e.pointerId !== point.id)) return;
      this.down = false;
      this.point = null;
      if (e.type !== 'pointerup') {
        this.travelling = false;
        this.needsLift = false;
        this.holdUntil = 0;
      }
      if (isSwitch && point.moved && e.type === 'pointerup' && !input.matches(':disabled')) {
        this.ignoreClick = true;
        clearTimeout(this.ignoreTimer);
        this.ignoreTimer = setTimeout(() => {
          this.ignoreClick = false;
        }, 350);
        const next = this.target >= 0.5;
        if (input.checked !== next) {
          input.checked = next;
          updateInput(input);
        }
      }
      this.refresh();
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this.on(input, type, end);
    this.on(window, 'blur', end);
    this.on(
      input,
      'click',
      (e) => {
        if (this.ignoreClick && e.detail) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.ignoreClick = false;
        }
      },
      { capture: true }
    );
    this.on(input, 'keydown', (e) => {
      if (
        [
          ' ',
          'ArrowLeft',
          'ArrowRight',
          'ArrowUp',
          'ArrowDown',
          'PageUp',
          'PageDown',
          'Home',
          'End',
        ].includes(e.key)
      ) {
        if (!isSwitch) this.travelling = false;
        this.needsLift = true;
        this.holdUntil = this.clock.now() + 96;
        this.down = true;
        this.wake();
      }
    });
    const release = () => {
      if (this.down && !this.point) {
        this.down = false;
        this.wake();
      }
    };
    this.on(input, 'keyup', release);
    this.on(input, 'blur', release);
    this.on(window, 'blur', release);
    this.observeSize();
    this.layout();
  }
  observeSize() {
    const { shell } = this;
    const doc = shell.ownerDocument;
    let observer = trackObservers.get(doc);
    if (!observer) {
      observer = new ResizeObserver(resizeTracks);
      trackObservers.set(doc, observer);
    }
    trackOwners.set(shell, this);
    observer.observe(shell);
    this.undo.push(() => {
      observer.unobserve(shell);
      trackOwners.delete(shell);
    });
  }
  fraction() {
    const input = this.host;
    if (this.isSwitch) return +input.checked;
    const min = Number(input.min || 0),
      max = Number(input.max || 100);
    return max <= min ? 0 : clamp((input.valueAsNumber - min) / (max - min), 0, 1);
  }
  refresh() {
    this.target = this.fraction();
    this.tint?.preview(this.target);
    this.wake();
  }
  layout() {
    const size = this.measure();
    if (size) this.applyLayout(size);
  }
  measure() {
    if (this.dead) return;
    const clientWidth = this.shell.clientWidth;
    if (!clientWidth) return;
    const direction = getComputedStyle(this.host).direction === 'rtl' ? -1 : 1;
    const style = getComputedStyle(this.thumb);
    const w = pressLength(this.thumb.clientWidth, parseFloat(style.width));
    const h = pressLength(this.thumb.clientHeight, parseFloat(style.height));
    if (!w || !h) return;
    const unit = scaleOf(this.shell);
    const width = pressLength(clientWidth, parseFloat(getComputedStyle(this.shell).width));
    // Computed styles are live, including custom properties on colour sliders.
    const enclosedWidth = style.getPropertyValue('--lg-contain-thumb').trim() === '1' ? w : 0;
    return { track: this, direction, w, h, unit, width, enclosedWidth };
  }
  applyLayout({ direction, w, h, unit, width, enclosedWidth }) {
    if (this.dead) return;
    this.direction = direction;
    this.unit = unit;
    this.distance = Math.max(0, width - (this.isSwitch ? 42 : 36) * this.unit);
    if (!this.isSwitch) {
      this.cap = Math.max(0, (w - h) / 2);
      this.shell.style.setProperty('--lg-range-cap', this.cap + 'px');
      this.track.style.direction = this.direction < 0 ? 'rtl' : 'ltr';
    }
    this.enclosedWidth = enclosedWidth;
    this.restSize = (36 * this.unit) / w;
    this.restY = (24 * this.unit) / h;
    // ResizeObserver may echo the initial layout after the shared map
    // cache has moved on to other controls. Reuse the installed filter.
    const mapKey = [w, h, this.unit, devicePixelRatio].join('/');
    if (this.mapKey !== mapKey) {
      this.refract = dropletLens(
        this.lens,
        this.thumb,
        this.rim,
        this.isSwitch ? 'switch' : 'slider',
        w,
        h,
        36 * this.unit,
        24 * this.unit,
        this.unit
      );
      this.staticFilter = this.lens.pane.style.backdropFilter;
      this.mapKey = mapKey;
    }
    this.rim.style.background =
      this.isSwitch && this.media.matches ? 'url("' + white4x + '") center/cover' : 'white';
    this.paint();
  }
  paint() {
    if (this.distance === undefined) return;
    liftLayer(this.shell, this.down, this.travelling || this.needsLift || this.lift.x || this.lift.v);
    const p = clamp(this.lift.x, 0, 1);
    const stretch = this.motion.matches ? 0 : this.droplet.strain * p;
    const size = this.restSize;
    const sx = (size + (1 - size) * this.lift.x) * (1 + 0.93 * stretch);
    // On a filled colour track the raised lens grows inward at both
    // limits. Only adjust its painted travel, never the native input.
    const span = Math.max(0, this.distance - this.enclosedWidth * (sx - size));
    const x = (this.position.x - 0.5) * span * this.direction;
    const restY = this.restY;
    const sy = (restY + (1 - restY) * this.lift.x) * (1 - stretch);
    this.thumb.style.transform = 'translate(calc(-50% + ' + x + 'px),-50%) scale(' + sx + ',' + sy + ')';
    this.thumb.style.boxShadow = this.lightSlider
      ? '0 5px 14px rgb(18 27 56 / 0.14)'
      : '0 ' + (2 + 4 * p) + 'px ' + (8 + 8 * p) + 'px rgb(19 26 65 / ' + (0.22 - 0.065 * p) + ')';
    this.solid.style.opacity = 1 - p;
    this.rim.style.opacity = p * (this.isSwitch ? (this.media.matches ? 0.55 : 0.95) : 0.24);
    this.refract(p);
    const blur = 2.65 * Math.sin(Math.PI * p);
    // At rest the opaque thumb covers the lens. A zero displacement still
    // composites three SVG channels on every scroll behind the control.
    this.lens.pane.style.backdropFilter = !p
      ? 'none'
      : blur > 0.05
        ? 'blur(' + blur.toFixed(2) + 'px) ' + this.staticFilter
        : this.staticFilter;
    this.light.paint(this.isSwitch ? p * 0.6 : 0, this.media.matches, 1.8);
    if (this.isSwitch) {
      // A newly exposed switch can compile an expensive clipped gradient
      // during scrolling. Only the antialiased edge shows through at rest.
      // Keep its inset shadows and restore the gradient as soon as it lifts.
      if (this.raised !== !!p) {
        this.raised = !!p;
        this.lens.pane.style.background = p ? switchGloss : switchBacking;
      }
      this.fill.style.opacity = clamp(this.tint.x, 0, 1);
      this.pulse.style.opacity = 0.21 * this.tint.pulse;
    } else this.fill.style.width = 100 * sliderFill(this.position.x, this.distance, this.cap) + '%';
  }
  wake() {
    if (this.dead) return;
    if (this.motion.matches) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.needsLift = false;
      this.holdUntil = 0;
      this.travelling = false;
      this.lift.reset(+this.down);
      this.position.reset(this.target);
      this.droplet.reset();
      this.pull?.clear();
      this.tint?.reset(this.tint.target);
      this.paint();
      return;
    }
    if (this.raf) return;
    this.time = this.clock.now();
    this.raf = this.clock.frame((t) => this.tick(t));
  }
  tick(t) {
    this.raf = 0;
    const elapsed = Math.max(0, t - this.time) / 1000;
    // Slow frames on a first interaction must not skip the visible
    // crossing. Direct manipulation still follows real pointer time.
    const delta = this.travelling ? Math.min(elapsed, 1 / 30) : elapsed;
    this.time = t;
    const pressing = this.down || this.travelling || t < this.holdUntil || this.needsLift;
    this.lift.step(+!!pressing, delta / liftTimeScale, pressing ? 65 : 25, pressing ? 0.72 : 0.67);
    if (this.lift.x > 0.92) this.needsLift = false;
    const previous = this.position.x;
    if (this.travelling) {
      // Lift and travel start together on a quick tap. Only the pause
      // before retraction depends on the switch reaching its endpoint.
      this.position.step(this.target, delta, this.isSwitch ? 32 : 23, 0.9);
      if (Math.abs(this.target - this.position.x) < 0.003 && Math.abs(this.position.v) < 0.6) {
        this.position.reset(this.target);
        this.travelling = false;
        if (this.isSwitch) {
          this.lift.reset(1);
          this.holdUntil = t + 100;
        }
      }
    } else {
      this.position.step(this.target, delta, this.down ? 108 : 35, this.down ? 1 : 0.78);
    }
    // A short switch throw still gives the lens a small kick. Sliders
    // use design-space travel so increasing UI size doesn't add recoil.
    const travel = this.isSwitch ? 86 : (this.distance || 0) / (this.unit || 1);
    const dx = (this.position.x - previous) * travel * (this.direction || 1);
    this.droplet.move(dx, delta, this.down || this.travelling);
    const pulling = this.pull?.step(!!this.point, delta);
    this.tint?.advance(delta);
    this.paint();
    if (
      pulling ||
      this.tint?.moving ||
      this.droplet.moving ||
      this.lift.x !== +this.down ||
      this.position.x !== this.target ||
      this.lift.v ||
      this.position.v ||
      (pressing && !this.down)
    )
      this.raf = this.clock.frame((now) => this.tick(now));
  }
  destroy() {
    if (this.dead) return;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.ignoreTimer);
    this.pull?.clear();
    super.destroy();
  }
}

export class GlassSwitch extends GlassTrack {
  constructor(input) {
    super(input, true);
  }
}
export class GlassSlider extends GlassTrack {
  constructor(input) {
    super(input, false);
  }
}

export class GlassStepper extends Enhancement {
  constructor(input) {
    super(input);
    if (!input.matches('input[type=number]')) throw TypeError('Expected a number input');
    const shell = (this.shell = wrap(this, 'lg-stepper'));
    bindControlLight(shell, this.events.signal);
    this.minus = action('−');
    this.plus = action('＋');
    shell.prepend(this.minus);
    shell.append(this.plus);
    for (const [el, increment] of [
      [this.minus, -1],
      [this.plus, 1],
    ]) {
      el.setAttribute('aria-label', increment > 0 ? '增加' : '减少');
      this.on(el, 'click', () => {
        const old = input.value;
        if (input.disabled || input.readOnly) return;
        if (increment > 0) input.stepUp();
        else input.stepDown();
        if (input.value !== old) updateInput(input);
        this.refresh();
      });
    }
    this.on(input, 'input', () => this.refresh());
    this.observer = new MutationObserver(() => this.refresh());
    this.observer.observe(input, {
      attributes: true,
      attributeFilter: ['disabled', 'readonly', 'min', 'max', 'step', 'value'],
    });
    this.refresh();
  }
  refresh() {
    const input = this.host,
      locked = input.disabled || input.readOnly;
    this.minus.disabled = locked || (input.min !== '' && input.valueAsNumber <= Number(input.min));
    this.plus.disabled = locked || (input.max !== '' && input.valueAsNumber >= Number(input.max));
  }
  destroy() {
    this.observer.disconnect();
    super.destroy();
  }
}

export class GlassSegment extends GlassTabs {
  constructor(host, options = {}) {
    // Let the first layout build segment optics. Generating tab-bar
    // textures and immediately replacing all of them costs a frame.
    const restore = host.classList.contains('lg-segment') ? null : addClass(host, 'lg-segment');
    try {
      super(host, { glass: false, ...options });
    } catch (error) {
      restore?.();
      throw error;
    }
    if (restore) this.restore.push(restore);
  }
}

export class GlassPicker extends Enhancement {
  constructor(select, options = {}) {
    super(select);
    if (!select.matches('select')) throw TypeError('Use an HTML select');
    this.shell = wrap(this, 'lg-picker');
    this.attr(select, 'hidden', '');
    this.button = action('', 'lg-picker-button');
    this.panel = element('div');
    this.panel.hidden = true;
    this.label = element('span');
    this.label.dataset.glassContent = '';
    this.button.append(this.label);
    this.shell.append(this.button, this.panel);
    this.menu = new GlassMenu(
      this.button,
      this.panel,
      {
        ...options,
        onSelect: ({ item }) => {
          const option = select.options[Number(item.dataset.index)];
          if (!option || option.disabled) return;
          const changed = select.multiple || !option.selected;
          if (select.multiple) option.selected = !option.selected;
          else select.selectedIndex = option.index;
          this.refresh();
          if (changed) updateInput(select);
          return !select.multiple;
        },
      },
      // Keep the compact menu's glass transition and the form's natural type size.
      { width: 220, reveal: true }
    );
    this.on(select, 'change', () => this.refresh());
    this.on(select, 'invalid', (e) => {
      e.preventDefault();
      this.button.setAttribute('aria-invalid', 'true');
      this.button.focus();
    });
    this.observer = new MutationObserver(() => this.refresh());
    this.observer.observe(select, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });
    this.refresh();
  }
  refresh() {
    const input = this.host;
    this.button.disabled = input.matches(':disabled');
    if (input.validity.valid) this.button.removeAttribute('aria-invalid');
    this.label.textContent = Array.from(input.selectedOptions, (o) => o.label).join('、') || '选择';
    this.button.setAttribute(
      'aria-label',
      (input.getAttribute('aria-label') || input.title || '选择') + ' ' + this.label.textContent
    );
    const buttons = Array.from(input.options, (option, i) => {
      const button = this.panel.children[i] || action('');
      button.textContent = option.label;
      button.dataset.index = i;
      button.dataset.value = option.value;
      button.disabled = option.matches(':disabled');
      button.hidden = option.hidden;
      button.setAttribute('role', input.multiple ? 'menuitemcheckbox' : 'menuitemradio');
      button.setAttribute('aria-checked', String(option.selected));
      return button;
    });
    const old = this.panel.children;
    if (old.length !== buttons.length) this.panel.replaceChildren(...buttons);
    this.menu.refreshItems();
    this.menu.refresh();
  }
  destroy() {
    this.observer.disconnect();
    this.menu.destroy();
    super.destroy();
  }
}

export class GlassSearch extends Enhancement {
  constructor(input, { tokens = false, caret = input.hasAttribute('data-lg-caret'), ...options } = {}) {
    super(input);
    this.shell = wrap(this, 'lg-search');
    this.tokens = tokens ? [] : null;
    const row = searchContent(this.shell, input);
    this.clear = bindClear(this, input, () => this.setTokens([]));
    try {
      this.glass = this.ensureGlass(this.shell, {
        ...(this.shell.closest('.lg-ui.lg-toolbar')
          ? buttonMaterial
          : {
              variant: 'regular',
              bezel: 11,
              blur: 7,
              refraction: 17,
              shine: 0.58,
            }),
        ...options,
      });
    } catch (error) {
      this.destroy();
      throw error;
    }
    if (caret) {
      this.caret = new GlassCaret(input);
      this.undo.push(() => this.caret.destroy());
    }
    this.on(row, 'click', (e) => {
      if (e.target === row && !input.matches(':disabled')) input.focus();
    });
    this.on(input, 'input', () => this.refresh());
    this.on(input, 'keydown', (e) => {
      if (e.isComposing || !tokens || input.readOnly || input.matches(':disabled')) return;
      const value = input.value.trim();
      if (e.key === 'Enter' && value) {
        e.preventDefault();
        this.setTokens([...this.tokens, value]);
        input.value = '';
        updateInput(input);
      } else if (e.key === 'Backspace' && !value && this.tokens.length) {
        e.preventDefault();
        this.setTokens(this.tokens.slice(0, -1));
      }
    });
    this.refresh();
  }
  setTokens(values) {
    if (!this.tokens) return;
    this.tokens = [...new Set(values)];
    for (const old of this.shell.querySelectorAll('.lg-token')) old.remove();
    for (const value of this.tokens) {
      const chip = action(value + ' ×', 'lg-token');
      chip.setAttribute('aria-label', '移除 ' + value);
      chip.onclick = () => {
        if (this.host.matches(':disabled') || this.host.readOnly) return;
        this.setTokens(this.tokens.filter((v) => v !== value));
        this.host.focus();
      };
      this.host.before(chip);
    }
    this.refresh();
    emit(this.host, 'glasstokens', { values: this.tokens.slice() });
  }
  refresh() {
    refreshClear(this.clear, this.host, this.tokens?.length);
    this.caret?.refresh();
    const disabled = this.host.matches(':disabled');
    if (disabled) this.glass.feedback.reset();
    for (const chip of this.shell.querySelectorAll('.lg-token')) chip.disabled = this.clear.disabled;
  }
}
