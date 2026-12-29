import { overlayScrollbar } from './scrollbar.js';
import { buttonMaterial } from './settings.js';
import { scaleOf } from './metrics.js';
import { Enhancement, element, emit, disabled, uid, restoreAttr, activeIn } from './dom.js';
import { glassFor } from './glass.js';
import { CalloutSurface, calloutBounds } from './callout.js';
import { MorphSurface, menuBounds } from './morph.js';
import { watchTheme } from './theme.js';
import { GlassButton } from './button.js';
import { radiusOf } from './contour.js';
import { bindSurface } from './motion.js';
import { trackMenu } from './menu-tracking.js';
import { handoff } from './menu-handoff.js';
import { MenuLevels } from './menu-levels.js';
import { CascadingMenus } from './menu-cascade.js';
import { ContextPreview } from './context-preview.js';

const entries = 'button,a[href],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio]';
const fields = 'input,button,textarea,select,a[href],[tabindex]';
const available = (el) =>
  !disabled(el) &&
  !el.closest('[aria-hidden="true"]') &&
  el.getClientRects().length > 0 &&
  getComputedStyle(el).visibility === 'visible';
const tabStop = (el) => el.tabIndex >= 0 && available(el);

function focusFirst(panel, selector, accepts) {
  for (const el of panel.querySelectorAll(selector)) {
    if (!accepts(el)) continue;
    // An explicit marker on a static label can still reject focus.
    el.focus?.({ preventScroll: true });
    if (activeIn(panel) === el) return true;
  }
  return false;
}

function focusRow(panel, item) {
  item.focus({ preventScroll: true });
  // During the morph the clipping viewport is much smaller than the panel.
  // Reveal the row only in the menu's own scrollport, never in its ancestors.
  if (panel.scrollHeight > panel.clientHeight)
    item.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      container: 'nearest',
      behavior: 'instant',
    });
}

const modeDefaultRadius = ({ mode }) => (mode === 'popover' ? 37 : 32);
const containing = new WeakMap();
const previews = new WeakSet();
let active;
export function dismissMenuIn(node) {
  if (active && node.contains(active.host)) active.close({ restore: false, immediate: true });
}
const viewRect = () => ({
  x: window.visualViewport?.offsetLeft || 0,
  y: window.visualViewport?.offsetTop || 0,
  width: window.visualViewport?.width || document.documentElement.clientWidth,
  height: window.visualViewport?.height || document.documentElement.clientHeight,
});

export class GlassMenu extends Enhancement {
  constructor(trigger, panel, options = {}, design = {}) {
    super(trigger);
    if (
      !(panel instanceof HTMLElement) ||
      panel === trigger ||
      panel.contains(trigger) ||
      trigger.contains(panel)
    )
      throw TypeError('Use separate trigger and menu elements');
    if (containing.has(panel) || previews.has(panel)) throw Error('Menu already attached');
    if (options.highlightLabels) panel.querySelectorAll(options.highlightLabels);
    this.panel = panel;
    this.callout = options.transition === 'callout';
    if (this.callout && options.mode !== 'popover') throw TypeError("Use mode 'popover' with a callout");
    this.options = {
      mode: 'menu',
      activation: 'click',
      width: design.width ?? (this.callout ? 240 : 228),
      radius: design.radius ?? (this.callout ? 28 : modeDefaultRadius(options)),
      transition: 'auto',
      align: 'auto',
      side: 'auto',
      ...options,
    };
    const { mode, activation, glass, preview, contextTarget } = this.options;
    // Share the pull-down trajectory independently of row density. A
    // context command may originate at a point or beside a live preview.
    this.reveal =
      this.options.transition !== 'standard' &&
      (activation === 'context' || !!design.reveal || mode === 'popover');
    if (!['auto', 'pull-down', 'standard', 'callout'].includes(this.options.transition))
      throw TypeError('Unknown menu transition');
    this.defaultWidth = options.width === undefined;
    this.useCompactWidth = this.defaultWidth && design.width === undefined;
    this.defaultRadius = options.radius === undefined;
    this.useCompactRadius = this.defaultRadius && design.radius === undefined;
    if (options.holdTarget) {
      if (!contextTarget) throw TypeError('A hold target requires a delegated context menu');
      trigger.querySelector(options.holdTarget);
    }
    if (contextTarget) {
      if (activation !== 'context') throw TypeError('Delegation requires a context menu');
      // Validate a supplied selector before mounting or reparenting anything.
      trigger.querySelector(contextTarget);
    }
    if (
      preview &&
      (activation !== 'context' ||
        mode !== 'menu' ||
        !(preview instanceof HTMLElement) ||
        previews.has(preview) ||
        containing.has(preview) ||
        preview.contains(trigger) ||
        preview.contains(panel) ||
        panel.contains(preview) ||
        trigger.contains(preview))
    ) {
      throw TypeError('Use a separate, unbound HTML preview for a context menu');
    }
    this.opened = false;
    this.glass = glassFor(trigger);
    // Only borrow an already mounted shared lens. The trigger still owns
    // the listeners, ARIA state and focus, including when a neighbour is held.
    if (
      !this.glass &&
      glass !== false &&
      !preview &&
      !contextTarget &&
      trigger.matches('.lg-tool[data-glass-control] > [data-glass-content] > button')
    )
      this.glass = glassFor(trigger.closest('.lg-tool'));
    if (glass !== false && !this.glass && !preview && !contextTarget) {
      const button = new GlassButton(trigger, {
        styled: false,
        ...(trigger.closest('.lg-ui.lg-toolbar')
          ? buttonMaterial
          : { blur: 2, bezel: 13, refraction: 21 }),
        theme: options.theme ?? 'inherit',
        ...glass,
      });
      this.glass = button.glass;
      this.undo.push(() => button.destroy());
    }
    this.anchor = this.glass?.host || trigger;
    containing.set(panel, this);
    if (!panel.id) this.attr(panel, 'id', uid('menu'));
    this.attr(trigger, 'aria-expanded', 'false');
    this.attr(trigger, 'aria-controls', panel.id);
    this.attr(trigger, 'aria-haspopup', mode === 'menu' ? 'menu' : 'dialog');
    this.attr(panel, 'hidden', '');
    this.undo.push(restoreAttr(panel, 'inert'));
    this.attr(panel, 'role', mode === 'menu' ? 'menu' : 'dialog');
    this.attr(panel, 'tabindex', '-1');
    if (!panel.hasAttribute('aria-label') && !panel.hasAttribute('aria-labelledby')) {
      if (!trigger.id) this.attr(trigger, 'id', uid('source'));
      this.attr(panel, 'aria-labelledby', trigger.id);
    }
    this.cls(panel, 'lg-menu');
    if (mode === 'menu' && options.width === 'auto') this.attr(panel, 'data-lg-auto-width', '');
    if (mode !== 'menu') this.cls(panel, 'lg-popover');
    this.originalStyle = panel.getAttribute('style');
    this.marker = document.createComment('menu-anchor');
    panel.before(this.marker);
    this.layer = element('div', 'lg-menu-layer');
    this.layer.setAttribute('popover', 'manual');
    // A native popover escapes clipping without reparenting the authored
    // content out of its form or delegated event boundary.
    const container =
      options.container ||
      (this.layer.showPopover && panel.parentElement) ||
      trigger.closest('dialog') ||
      document.body;
    container.append(this.layer);
    this.undo.push(this.clock.attach(this.layer));
    this.syncTheme = watchTheme(trigger, options.theme, this.events.signal, (value) => {
      this.layer.dataset.theme = value;
      if (this.visible) {
        this.surface?.draw();
        this.contact?.render();
        this.levels?.layout?.();
      }
    });
    // An arrow is a property of the final outline. Only a floating
    // callout lacks a glass trigger whose contour can keep moving.
    this.floating = this.callout && (!this.glass || glass === false || activation === 'context');
    const Surface = this.floating ? CalloutSurface : MorphSurface;
    this.surface = new Surface(this.layer, panel, {
      speed: options.speed,
      cornerSmoothing: options.cornerSmoothing,
      onRest: (open) => this.settled(open),
    });
    if (this.callout) this.surface.frame.classList.add('lg-callout');
    const port = design.scrollport || panel;
    this.scrollLayout = overlayScrollbar(this, port, this.surface.viewport, () => {
      const inset = Math.ceil(this.surface.to?.radius ?? this.options.radius);
      if (port === panel) return [inset, inset];
      const header = port.previousElementSibling;
      return [
        Math.max(inset, port.offsetTop, header ? header.offsetTop + header.offsetHeight : 0),
        Math.max(inset, panel.clientHeight - port.offsetTop - port.offsetHeight),
      ];
    });
    if (preview) {
      previews.add(preview);
      this.preview = new ContextPreview(this, preview);
      this.surface.onFrame = (p) => this.preview.draw(p);
    }
    this.restoreItems = new Map();
    if (mode === 'menu')
      this.levels =
        options.submenu === 'cascade' ? new CascadingMenus(this, entries) : new MenuLevels(this);
    this.refreshItems();
    if (mode === 'menu' && activation !== 'manual' && options.tracking !== false)
      this.clearTracking = trackMenu(this, entries);
    else if (options.tracking !== false) {
      const press = bindSurface(
        this.surface.frame,
        this.surface.reduced,
        this.events.signal,
        0.16,
        () => this.opened,
        this.options,
        this.surface.viewport
      );
      this.clearTracking = (immediate) => (immediate ? press.reset() : press.release());
    }
    if (activation === 'click') {
      this.on(trigger, 'click', (e) => {
        if (disabled(trigger) || e.defaultPrevented) return;
        e.preventDefault();
        this.toggle({ keyboard: e.detail === 0, contact: e.detail > 0 });
      });
    }
    if (activation === 'context') {
      this.on(trigger, 'contextmenu', (e) => {
        if (e.shiftKey || disabled(trigger) || e.target.closest('input,textarea,[contenteditable=true]'))
          return;
        const source = this.contextSource(e.target);
        if (!source || disabled(source)) return;
        e.preventDefault();
        this.open({ source, point: { x: e.clientX, y: e.clientY } });
      });
      this.on(
        trigger,
        'click',
        (e) => {
          if (this.opened && e.detail) {
            e.preventDefault();
            e.stopImmediatePropagation();
          }
        },
        { capture: true }
      );
    }
    if (activation !== 'manual')
      this.on(trigger, 'keydown', (e) => {
        if (
          (!contextTarget && ['ArrowDown', 'ArrowUp'].includes(e.key)) ||
          e.key === 'ContextMenu' ||
          (e.shiftKey && e.key === 'F10')
        ) {
          const source = this.contextSource(e.target);
          if (!source || disabled(source)) return;
          e.preventDefault();
          this.open({ source, keyboard: true, last: e.key === 'ArrowUp' });
        }
      });
    this.on(this.layer, 'pointerdown', (e) => {
      if (e.target === this.layer) {
        e.preventDefault();
        this.close();
      }
    });
    this.on(this.layer, 'keydown', (e) => this.key(e));
    this.on(this.layer, 'pointermove', (e) => {
      if (this.opened && e.pointerType === 'mouse' && (e.movementX || e.movementY))
        this.layer.dataset.moved = '';
    });
    this.on(this.levels?.scope || panel, 'click', (e) => {
      if (mode !== 'menu' && e.target.closest('[data-lg-dismiss]')) {
        this.close();
        return;
      }
      const item = e.target.closest(entries);
      if (!item || mode !== 'menu' || !this.levels.owner(item)) return;
      if (disabled(item)) {
        e.preventDefault();
        return;
      }
      if (e.defaultPrevented) return;
      if (item.hasAttribute('data-lg-submenu')) {
        e.preventDefault();
        this.levels.forward(item, e.detail === 0);
        return;
      }
      if (item.hasAttribute('data-lg-back')) {
        e.preventDefault();
        this.levels.back();
        return;
      }
      const detail = {
        value: item.dataset.value ?? item.getAttribute('value') ?? item.textContent.trim(),
        item,
        trigger: this.source || trigger,
      };
      if (e.defaultPrevented || !emit(detail.trigger, 'glassaction', detail)) return;
      if (this.options.onSelect?.(detail) === false || item.hasAttribute('data-lg-keep-open')) return;
      this.close();
    });
    this.on(this.layer, 'toggle', (e) => {
      if (e.newState === 'closed' && this.opened && !this.layer.matches(':popover-open'))
        this.close({ immediate: true });
    });
    this.on(this.surface.reduced, 'change', () => {
      if (this.visible) this.surface.play(this.opened);
    });
    this.observer = new ResizeObserver(() => this.refresh());
  }
  contextSource(node) {
    const selector = this.options.contextTarget;
    if (!selector) return this.host;
    const source = node?.closest?.(selector);
    return source && this.host.contains(source) ? source : null;
  }
  refreshItems() {
    if (this.options.mode !== 'menu') return;
    for (const [item, restore] of this.restoreItems) {
      if (this.levels.owner(item)) continue;
      restore();
      this.levels.forget(item);
      this.restoreItems.delete(item);
    }
    for (const item of this.levels.scope.querySelectorAll(entries)) {
      if (!this.levels.owner(item)) continue;
      this.levels.register(item);
      if (this.restoreItems.has(item)) continue;
      const attrs = ['role', 'tabindex'].map((name) => [name, item.getAttribute(name)]);
      this.restoreItems.set(item, () => {
        for (const [name, value] of attrs)
          if (value === null) item.removeAttribute(name);
          else item.setAttribute(name, value);
      });
      if (!item.hasAttribute('role')) item.setAttribute('role', 'menuitem');
      item.tabIndex = -1;
    }
  }
  rows(panel = this.levels?.level || this.panel) {
    return Array.from(panel.querySelectorAll(entries)).filter(available);
  }
  key(e) {
    if (!this.opened) return;
    if (['ArrowLeft', 'ArrowRight', 'Escape'].includes(e.key) && this.levels?.key(e)) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      this.close();
      return;
    }
    if (e.key === 'Tab') {
      if (this.options.mode === 'menu') {
        if (this.preview?.focus()) {
          e.preventDefault();
          return;
        }
        this.close({ immediate: true });
        return;
      }
      const stops = Array.from(this.panel.querySelectorAll(fields)).filter(tabStop);
      const first = stops.at(0),
        last = stops.at(-1);
      const focus = activeIn(this.panel);
      if (!stops.length || (e.shiftKey && focus === first) || (!e.shiftKey && focus === last)) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      }
      return;
    }
    if (this.options.mode !== 'menu' || e.ctrlKey || e.metaKey || e.altKey) return;
    const items = this.rows(),
      i = items.indexOf(activeIn(this.panel));
    if (!items.length) return;
    let index = {
      Home: 0,
      End: items.length - 1,
      ArrowDown: (i + 1) % items.length,
      ArrowUp: i <= 0 ? items.length - 1 : i - 1,
    }[e.key];
    if (index === undefined && e.key.length === 1 && e.key !== ' ') {
      this.prefix = (performance.now() - this.typed < 660 ? this.prefix : '') + e.key.toLowerCase();
      this.typed = performance.now();
      index = items.findIndex((item) => item.textContent.trim().toLowerCase().startsWith(this.prefix));
    }
    if (index >= 0) {
      e.preventDefault();
      delete this.layer.dataset.moved;
      focusRow(this.levels.owner(items[index]).panel, items[index]);
    }
  }
  // A form can change its own trigger (e.g. a toolbar scale slider).
  // Hold the input geometry, but still follow viewport and content changes.
  setAnchorHeld(held) {
    if (held) {
      if (!this.opened || this.point || this.preview || this.heldAnchor) return;
      const trigger = this.anchor;
      this.heldAnchor = { rect: trigger.getBoundingClientRect(), unit: scaleOf(trigger) };
    } else if (this.heldAnchor) {
      this.heldAnchor = null;
      this.refresh();
    }
  }
  // Keep intrinsic sizing live so the resize observer also sees changes
  // within a row. Read the layout width, never the morph's scaled bounds.
  fitWidth(limit, panel = this.panel) {
    if (panel.hasAttribute('data-lg-auto-width') || this.options.width === 'auto') {
      panel.style.width = 'max-content';
      const natural = parseFloat(getComputedStyle(panel).width);
      if (natural <= limit) return natural;
    }
    panel.style.width = limit + 'px';
    return limit;
  }
  menuRadius(box, radius, unit, { panel, layer } = this) {
    if (this.options.mode === 'menu') {
      if (this.useCompactRadius && (this.compact || panel.hasAttribute('data-lg-compact')))
        radius = 28 * unit;
      // Match the nominal corner, not the longer continuous CSS shoulder.
      // The highlight behind the rows is a sibling of the scrolling panel.
      const inset = parseFloat(getComputedStyle(panel).paddingLeft);
      layer.style.setProperty('--lg-menu-row-radius', Math.max(0, radius - inset) + 'px');
    }
    return Math.min(box.width / 2, box.height / 2, radius);
  }
  measure(source) {
    const { options, host, anchor, panel } = this,
      view = viewRect();
    const origin = this.source && this.source !== host ? this.source : anchor;
    const unit = this.heldAnchor?.unit ?? scaleOf(origin);
    // Native popovers may be attached outside the trigger's subtree.
    this.layer.style.setProperty('--lg-scale', String(unit));
    const trigger = this.heldAnchor?.rect ?? origin.getBoundingClientRect();
    if (anchor !== host && !this.point && options.align === 'prefer-start') {
      // A separate control immediately after a shared lens (e.g. Close)
      // limits rightward growth on that row, not menus opened at a pointer.
      const next = anchor.nextElementSibling?.getBoundingClientRect();
      if (
        next?.width &&
        next.left >= trigger.right &&
        next.top < trigger.bottom &&
        next.bottom > trigger.top
      )
        view.width = Math.min(view.width, next.left - view.x);
    }
    const limit = Math.max(1, view.width - (this.preview ? 28 : 2 * (options.margin ?? 10)));
    const o = {
      ...options,
      width: options.width === 'auto' ? limit : options.width * (this.defaultWidth ? unit : 1),
      radius: options.radius * (this.defaultRadius ? unit : 1),
    };
    const rect = this.point
      ? { x: this.point.x - 10, y: this.point.y - 10, width: 20, height: 20 }
      : trigger;
    const normal = Math.max(1, Math.min(o.width, limit));
    const compact = this.useCompactWidth ? Math.min(250 * unit, limit) : normal;
    const opening = !this.surface.goal && !this.surface.progress.x;
    if (opening) {
      // Measure the actual pull-down first. On a short screen a regular
      // menu may need to open upward even when compact rows fit below.
      this.pull =
        !this.point &&
        !this.preview &&
        o.mode === 'menu' &&
        o.activation !== 'context' &&
        o.transition !== 'standard' &&
        (o.transition === 'pull-down' || rect.height <= 82 * unit);
      // Keep long labels on the same trajectory with regular row spacing.
      this.compact =
        this.pull &&
        o.side !== 'top' &&
        compact > rect.width &&
        (o.transition === 'pull-down' || rect.width <= rect.height * 2.8);
      this.layer.toggleAttribute('data-pull-down', this.compact);
    }
    panel.style.maxHeight = Math.max(1, view.height - 20) + 'px';
    let w = this.fitWidth(this.compact ? compact : normal);
    // Corner actions share the nominal radius used by the continuous
    // outline. Its longer CSS shoulder is not the button centre.
    if (o.mode === 'popover')
      this.layer.style.setProperty('--lg-panel-radius', Math.min(w / 2, o.radius) + 'px');
    let h = panel.offsetHeight;
    if (this.preview) {
      const { menu, start } = this.preview.measure(view, w, h);
      panel.style.maxHeight = menu.height + 'px';
      menu.radius = this.menuRadius(menu, o.radius, unit);
      menu.reveal = this.reveal;
      menu.view = view;
      this.surface.configure(start, menu, null);
      return;
    }
    let box;
    if (this.callout) {
      box = calloutBounds(rect, w, h, view, o, unit);
      // Keep space for validation messages or commands added while open.
      // A limit equal to the current height would suppress ResizeObserver.
      panel.style.maxHeight = box.maxHeight + 'px';
      if (this.floating) {
        this.surface.configure(rect, box);
        return;
      }
      box.height += box.tip;
      box.view = view;
    } else box = menuBounds(rect, w, h, view, o);
    if (opening && this.compact && (box.up || h <= rect.height)) {
      this.compact = false;
      this.layer.removeAttribute('data-pull-down');
      w = this.fitWidth(normal);
      h = panel.offsetHeight;
      box = menuBounds(rect, w, h, view, o);
    }
    if (this.compact) {
      if (!box.up) {
        box.y = Math.min(Math.max(rect.y, view.y + 10), view.y + view.height - box.height - 10);
        if (o.align !== 'center') {
          const near = box.fromRight ? rect.x + rect.width - w + 6 * unit : rect.x - 6 * unit;
          box.x = Math.min(Math.max(near, view.x + 10), view.x + view.width - box.width - 10);
        }
      }
    }
    if (!this.callout) box.radius = this.menuRadius(box, o.radius, unit);
    const face = source || rect;
    const radius = radiusOf(anchor, face.width, face.height);
    const from = {
      x: face.x,
      y: face.y,
      width: Math.max(1, face.width),
      height: Math.max(1, face.height),
      radius: this.point ? 10 : Math.min(face.height / 2, face.width / 2, radius),
    };
    this.layer.toggleAttribute(
      'data-lg-slide',
      o.mode === 'menu' &&
        o.tracking !== false &&
        o.slideToSelect !== false &&
        o.slideToSelect !== 'trigger' &&
        panel.scrollHeight <= panel.clientHeight + 1 &&
        o.activation !== 'manual'
    );
    // Row density and opening direction do not determine whether a real
    // button hands its glass to the menu. Forms keep their text at 1:1.
    box.pullDown = this.compact || (this.pull && !!this.glass);
    box.reveal = this.reveal || (!box.pullDown && o.transition === 'pull-down');
    box.attached = !!this.glass && !this.point && (box.pullDown || box.reveal);
    this.layer.toggleAttribute('data-lg-pull-optics', box.pullDown && !box.reveal);
    this.surface.configure(from, box, this.point ? null : anchor);
  }
  refresh() {
    if (!this.visible || this.dead || !this.opened) return;
    if (
      !this.host.isConnected ||
      !this.host.getClientRects().length ||
      (this.source && (!this.host.contains(this.source) || !this.source.getClientRects().length))
    ) {
      this.close({ immediate: true, restore: false });
      return;
    }
    this.refreshItems();
    this.measure(this.surface.progress.x < 1 ? this.surface.from : null);
    // A size jump with reduced motion has no subsequent animation-end
    // callback. The scrollport observer may have seen the old frame.
    if (this.layer.dataset.state === 'open') this.scrollLayout();
    this.levels?.layout?.();
  }
  open({
    keyboard = false,
    last = false,
    point = null,
    source: origin = this.host,
    contact = false,
  } = {}) {
    if (this.dead || this.opened || disabled(this.host) || !this.host.isConnected) return;
    const target = this.contextSource(origin);
    if (!target || disabled(target) || !target.isConnected) return;
    // A point and a control have different origins. Finish the old handoff
    // before glassbeforeopen populates the next command list.
    if (this.visible && (target !== this.source || this.point || point))
      this.close({ restore: false, immediate: true });
    this.levels?.finish?.();
    if (!emit(target, 'glassbeforeopen', { panel: this.panel, point, source: target })) return;
    if (!target.isConnected || !this.host.contains(target) || this.dead) return;
    this.source = target;
    if (active && active !== this) active.close({ immediate: true, restore: false });
    active = this;
    this.opened = true;
    const { host, panel, layer, surface } = this;
    if (!this.visible) {
      // A keyboard context command has no pointer coordinates. Anchor it
      // inside the chosen item instead of morphing the entire list away.
      if (!point && !this.preview && this.options.activation === 'context') {
        const r = target.getBoundingClientRect();
        point = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      this.point = point;
      this.preview?.begin(target);
      this.visible = true;
      this.restoreFocus = true;
      if (!point && !this.preview && !this.floating) {
        surface.handoff = handoff(this.anchor, this.glass);
      }
      delete layer.dataset.moved;
      this.savedFocus = activeIn(host);
      const source = point ? null : (this.glass?.root || host).getBoundingClientRect();
      this.glass?.feedback.release();
      panel.hidden = false;
      this.syncTheme();
      if (layer.showPopover) layer.showPopover();
      else layer.style.display = 'block';
      this.refreshItems();
      this.measure(source);
      if (contact && surface.to?.attached) {
        const until = this.glass.feedback.menuLift();
        if (until) surface.lift = { until, face: this.glass.root };
      }
      this.observer.observe(host);
      if (this.anchor !== host) this.observer.observe(this.anchor);
      this.observer.observe(panel);
      this.watching = new AbortController();
      const signal = this.watching.signal;
      const refresh = () => this.refresh();
      window.addEventListener('resize', refresh, { signal });
      window.visualViewport?.addEventListener('resize', refresh, { signal });
      const scroll = (event) => {
        // Opening after a focus scroll can dispatch its pending scroll event
        // after showPopover. A still-visible button remains the anchor.
        if (this.layer.contains(event.target) || !this.opened) return;
        const b = target.getBoundingClientRect(),
          view = viewRect();
        if (
          b.bottom < view.y ||
          b.top > view.y + view.height ||
          b.right < view.x ||
          b.left > view.x + view.width
        ) {
          this.close({ restore: false, immediate: true });
          return;
        }
        if (!this.point || this.preview) this.refresh();
      };
      const root = host.getRootNode();
      for (const target of root === document ? [window] : [window, root])
        target.addEventListener('scroll', scroll, { capture: true, passive: true, signal });
      document.addEventListener(
        'keydown',
        (e) => {
          if (
            e.key === 'Escape' &&
            !e.composedPath().includes(layer) &&
            !layer.contains(activeIn(layer)) &&
            this.opened
          ) {
            e.stopPropagation();
            e.preventDefault();
            this.close();
          }
        },
        { capture: true, signal }
      );
      window.addEventListener('blur', () => this.close({ restore: false, immediate: true }), { signal });
    }
    this.restoreFocus = true;
    host.setAttribute('aria-expanded', 'true');
    panel.inert = false;
    layer.dataset.state = 'opening';
    surface.play(true);
    this.focusPanel(keyboard, last);
  }
  focusPanel(keyboard, last) {
    if (!this.opened) return;
    if (this.surface.frame.style.visibility === 'hidden') {
      cancelAnimationFrame(this.focusing);
      this.focusing = requestAnimationFrame(() => this.focusPanel(keyboard, last));
      return;
    }
    // Visibility is inherited from the frame. Resolve candidates only once
    // it can take focus, including forms replaced during the opening lift.
    const { panel } = this;
    if (this.options.mode !== 'menu') {
      // Explicit targets may use tabindex=-1.
      if (focusFirst(panel, '[autofocus],[data-lg-autofocus]', available)) return;
      if (focusFirst(panel, fields, tabStop)) return;
    } else if (keyboard) {
      const item = this.rows().at(last ? -1 : 0);
      if (item) return focusRow(panel, item);
    }
    panel.focus({ preventScroll: true });
  }
  close({ restore = true, immediate = false } = {}) {
    this.clearTracking?.(immediate);
    if (!this.visible || this.dead) return;
    if (!this.opened && !immediate) return;
    this.heldAnchor = null;
    this.opened = false;
    this.levels?.dismiss?.(immediate);
    this.restoreFocus = restore;
    this.layer.dataset.state = 'closing';
    this.host.setAttribute('aria-expanded', 'false');
    cancelAnimationFrame(this.focusing);
    this.panel.inert = true;
    if (this.preview) {
      this.preview.frame.inert = true;
    } else if (!this.point && this.host.isConnected && !this.floating) {
      const r = this.anchor.getBoundingClientRect();
      if (r.width && r.height)
        this.surface.landAt({
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
          radius: radiusOf(this.anchor, r.width, r.height),
        });
    }
    this.surface.play(false, immediate);
  }
  toggle(opts) {
    if (this.opened) this.close();
    else this.open(opts);
  }
  settled(open) {
    if (open) {
      this.scrollLayout();
      this.levels?.layout?.();
      if (this.layer.dataset.state === 'open') return;
      this.layer.dataset.state = 'open';
      emit(this.host, 'glassopen', { panel: this.panel, source: this.source });
      return;
    }
    if (!this.visible) return;
    this.clearTracking?.(true);
    if (active === this) active = null;
    this.visible = false;
    this.observer.disconnect();
    this.watching?.abort();
    if (this.layer.hidePopover) {
      if (this.layer.matches(':popover-open')) this.layer.hidePopover();
    } else this.layer.style.display = 'none';
    this.layer.dataset.state = 'closed';
    const origin = this.source;
    this.preview?.finish();
    this.source = null;
    this.surface.handoff?.restore();
    this.surface.handoff = null;
    this.panel.hidden = true;
    this.layer.removeAttribute('data-pull-down');
    this.levels?.reset();
    this.panel.inert = false;
    const focus = activeIn(this.host);
    if (
      this.restoreFocus &&
      this.host.isConnected &&
      (!focus || focus === document.body || this.layer.contains(focus))
    ) {
      // The delegated card can be a non-focusable article. If the user
      // opened it from a nested control, return to that exact control.
      const context = this.preview || this.options.contextTarget;
      const target = context
        ? origin?.contains(this.savedFocus)
          ? this.savedFocus
          : origin
        : this.point
          ? this.savedFocus
          : this.host;
      target?.focus?.({ preventScroll: true });
    }
    emit(this.host, 'glassclose', { panel: this.panel, source: origin });
  }
  destroy() {
    if (this.dead) return;
    this.close({ restore: false, immediate: true });
    this.observer.disconnect();
    cancelAnimationFrame(this.focusing);
    const p = this.panel;
    containing.delete(p);
    this.marker.replaceWith(p);
    this.levels?.destroy();
    for (const restore of this.restoreItems.values()) restore();
    this.restoreItems.clear();
    if (this.originalStyle === null) p.removeAttribute('style');
    else p.setAttribute('style', this.originalStyle);
    if (this.preview) {
      previews.delete(this.preview.node);
      this.preview.destroy();
    }
    this.surface.destroy();
    this.layer.remove();
    super.destroy();
  }
}
