import { Enhancement, activeIn, disabled, element, emit, restoreAttr, uid } from './dom.js';
import { MenuLevels } from './menu-levels.js';
import { MorphSurface } from './morph.js';
import { menuContact } from './menu-contact.js';
import { scaleOf } from './metrics.js';
import { clamp } from './optics.js';
import { overlayScrollbar } from './scrollbar.js';

// Anchor at the end of the highlighted row, not outside the glass rim.
// Keep the first entry level with it unless the viewport intervenes.
export function cascadeBounds(row, width, height, first, view, rtl, margin = 10) {
  const l = view.x + margin,
    t = view.y + margin;
  const r = view.x + view.width - margin,
    b = view.y + view.height - margin;
  const left = row.left - l,
    right = r - row.right;
  const fromRight = rtl ? left >= width || left >= right : right < width && left > right;
  const x = fromRight ? row.left - width : row.right;
  return {
    x: clamp(x, l, r - width),
    y: clamp(row.top + row.height / 2 - first, t, b - height),
    width,
    height,
    fromRight,
    view,
  };
}

// A child borrows the root's input session and top layer. A second native
// popover would intercept releases and light-dismiss its own parent.
class Branch extends Enhancement {
  constructor(menu, parent, item, group) {
    super(item);
    this.menu = menu;
    this.options = menu.options;
    this.parent = parent;
    this.item = item;
    this.panel = this.group = group;
    this.marker = document.createComment('submenu');
    group.before(this.marker);
    this.layer = element('div', 'lg-menu-layer');
    this.layer.dataset.lgCascade = '';
    this.layer.dataset.state = 'open';
    menu.layer.append(this.layer);
    this.cls(group, 'lg-menu');
    this.attr(group, 'data-lg-auto-width', '');
    if (menu.compact || parent.panel.hasAttribute('data-lg-compact'))
      this.attr(group, 'data-lg-compact', '');
    this.attr(group, 'role', 'menu');
    this.attr(group, 'tabindex', '-1');
    if (!group.hasAttribute('aria-label') && !group.hasAttribute('aria-labelledby')) {
      if (!item.id) this.attr(item, 'id', uid('opener'));
      this.attr(group, 'aria-labelledby', item.id);
    }
    this.undo.push(restoreAttr(group, 'style'));
    this.surface = new MorphSurface(this.layer, group, this.options);
    this.scrollLayout = overlayScrollbar(this, group, this.surface.viewport, () => {
      const inset = Math.ceil(this.surface.to?.radius ?? 0);
      return [inset, inset];
    });
    if (this.options.tracking !== false) this.contact = menuContact(this);
    this.visible = true;
    item.setAttribute('aria-expanded', 'true');
    group.hidden = false;
    group.scrollTop = 0;
    this.layout();
    this.on(parent.panel, 'scroll', () => menu.levels.layout(), { passive: true });
    this.resize = new ResizeObserver(() => menu.levels.layout());
    this.resize.observe(group);
    // WWDC25/208, Mail at 11:40. The second lens fades and grows
    // slightly about the first row. The parent does not morph or move.
    if (!this.surface.reduced.matches) {
      this.layer.dataset.state = 'opening';
      this.transition(true, () => {
        this.effects = null;
        this.layer.dataset.state = 'open';
      });
    }
  }
  rows() {
    return this.menu.rows(this.panel);
  }
  layout() {
    const { menu, panel, layer, surface } = this;
    const { view } = menu.surface.destination;
    const margin = menu.options.margin ?? 10;
    layer.dataset.theme = menu.layer.dataset.theme;
    const row = this.item.getBoundingClientRect();
    const rtl = this.item.matches(':dir(rtl)');
    const room = Math.max(view.x + view.width - row.right, row.left - view.x) - margin;
    panel.style.maxHeight = Math.max(1, view.height - 2 * margin) + 'px';
    const width = menu.fitWidth(Math.max(1, room), panel);
    const first = panel.querySelector('[role^=menuitem]:not([hidden])');
    const center = first ? first.offsetTop + first.offsetHeight / 2 : panel.offsetHeight / 2;
    const box = cascadeBounds(row, width, panel.offsetHeight, center, view, rtl, margin);
    const unit = scaleOf(layer);
    box.radius = menu.menuRadius(box, menu.options.radius * (menu.defaultRadius ? unit : 1), unit, this);
    layer.style.transformOrigin =
      (box.fromRight ? box.x + box.width : box.x) + 'px ' + (box.y + center) + 'px';
    surface.configure(box, box, null);
    surface.play(true, true);
    this.scrollLayout();
  }
  // Fading a shared ancestor cuts off Chromium's backdrop samples, even
  // on the last frame of the fade. Scale the assembly, but dissolve each
  // painted surface separately. Snapshot an interrupted opening before
  // cancelling its effects so an early return starts from the same pose.
  transition(open, done) {
    const { surface, layer } = this;
    const tracks = [
      [layer, 'scale', open ? 0.9 : 0.94],
      [surface.back.pane, 'opacity', 0],
      [surface.frost, 'opacity', 0],
      [surface.shine, 'opacity', 0],
      [surface.viewport, 'opacity', 0],
      [surface.frame, 'boxShadow', 'none'],
      [surface.base, 'boxShadow', 'none'],
    ];
    const frames = tracks.map(([target, key, value]) => {
      const off = { [key]: value };
      if (open) return [off, {}];
      return [this.effects ? { [key]: getComputedStyle(target)[key] } : {}, off];
    });
    this.cancelTransition();
    const timing = {
      duration: (open ? 240 : 105) / surface.speed,
      easing: open ? 'cubic-bezier(.18,.8,.26,1)' : 'ease-out',
      fill: open ? 'none' : 'forwards',
    };
    this.effects = tracks.map(([target], i) => this.clock.animate(target, frames[i], timing));
    this.effects[0].onfinish = done;
  }
  cancelTransition() {
    if (!this.effects) return;
    this.effects[0].onfinish = null;
    for (const effect of this.effects) effect.cancel();
    this.effects = null;
  }
  fade(done) {
    this.layer.dataset.state = 'closing';
    this.layer.inert = true;
    this.transition(false, done);
  }
  destroy() {
    if (this.dead) return;
    this.visible = false;
    this.cancelTransition();
    this.resize.disconnect();
    this.panel.hidden = true;
    this.marker.replaceWith(this.panel);
    this.surface.destroy();
    this.layer.remove();
    // Flush Blink's lazy CSSOM serialization before restoring the authored
    // attribute. Otherwise a fast keyboard return can leave style="".
    this.panel.getAttribute('style');
    super.destroy();
  }
}

export class CascadingMenus extends MenuLevels {
  constructor(menu, entries) {
    super(menu);
    this.scope = menu.layer;
    menu.on(this.scope, 'pointermove', (e) => {
      if (e.pointerType === 'mouse' && !e.buttons && (e.movementX || e.movementY))
        this.hover(e.target.closest(entries), this.owner(e.target));
    });
    menu.on(this.scope, 'pointerdown', () => this.cancel());
    menu.on(this.scope, 'keydown', () => this.cancel(), { capture: true });
  }
  owner(node) {
    return (
      super.owner(node) ||
      this.stack.find((branch) => branch.panel.contains(node)) ||
      (this.outgoing?.panel.contains(node) ? this.outgoing : null)
    );
  }
  cancel() {
    clearTimeout(this.timer);
    this.pending = null;
  }
  hover(item, parent) {
    if (item && this.pending === item) return;
    this.cancel();
    if (!item || !parent || disabled(item) || !this.menu.opened) return;
    const index = this.stack.indexOf(parent) + 1;
    const child = this.stack[index];
    if (child?.item === item || (!child && !this.bound.has(item))) return;
    // Give diagonal movement across a neighbouring row time to enter the
    // child. Receiving a point on either sheet cancels the pending switch.
    this.pending = item;
    this.timer = setTimeout(
      () => {
        this.pending = null;
        if (!this.menu.opened || this.owner(item) !== parent || disabled(item)) return;
        if (this.bound.has(item)) this.forward(item, false);
        else this.trim(index, true);
      },
      child ? 240 : 160
    );
  }
  forward(item, keyboard) {
    this.cancel();
    const group = this.bound.get(item)?.group;
    const parent = this.owner(item);
    if (!parent || !group || disabled(item)) return false;
    const index = this.stack.indexOf(parent) + 1;
    if (this.stack[index]?.item !== item) {
      this.trim(index);
      if (
        !emit(item, 'glassbeforesubmenu', { item, panel: group }) ||
        !this.menu.opened ||
        !parent.panel.contains(group)
      )
        return false;
      this.menu.refreshItems();
      this.stack.push(new Branch(this.menu, parent, item, group));
    } else this.trim(index + 1);
    this.menu.prefix = '';
    this.menu.typed = -Infinity;
    ((keyboard && this.menu.rows()[0]) || group).focus({ preventScroll: true });
    return true;
  }
  layout() {
    if (!this.menu.opened) return;
    for (const branch of this.stack) {
      const row = branch.item.getBoundingClientRect();
      const rect = branch.parent.panel.getBoundingClientRect();
      if (disabled(branch.item) || !row.width || row.bottom <= rect.top || row.top >= rect.bottom)
        return this.trim(this.stack.indexOf(branch));
      branch.layout();
    }
  }
  finish() {
    this.outgoing?.destroy();
    this.outgoing = null;
  }
  trim(index, animate = false) {
    this.cancel();
    // Complete a previous return before borrowing the same DOM again.
    this.finish();
    while (this.stack.length > index) {
      const branch = this.stack.pop();
      branch.item.setAttribute('aria-expanded', 'false');
      if (this.menu.opened && branch.panel.contains(activeIn(branch.panel)))
        branch.item.focus({ preventScroll: true });
      if (animate && this.stack.length === index && !branch.surface.reduced.matches) {
        this.outgoing = branch;
        branch.fade(() => {
          if (this.outgoing === branch) this.finish();
        });
      } else branch.destroy();
    }
  }
  back() {
    if (!this.stack.length) return false;
    const { item } = this.stack.at(-1);
    this.trim(this.stack.length - 1, true);
    item.focus({ preventScroll: true });
    return true;
  }
  dismiss(immediate) {
    this.trim(0, !immediate);
  }
  reset() {
    this.trim(0);
    super.reset();
  }
}
