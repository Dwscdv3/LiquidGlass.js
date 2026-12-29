import { restoreAttr, activeIn } from './dom.js';

// A subpage is a sibling of its opener. Keep all authored nodes in place so
// native form owners and delegated handlers remain valid across transitions.
export class MenuLevels {
  constructor(menu) {
    this.menu = menu;
    this.scope = menu.panel;
    this.stack = [];
    this.bound = new Map();
  }
  owner(node) {
    return this.menu.panel.contains(node) ? this.menu : null;
  }
  register(item) {
    if (!item.hasAttribute('data-lg-submenu') || this.bound.has(item)) return;
    const group = Array.from(item.parentElement.children).find(
      (el) => el.id && el.id === item.dataset.lgSubmenu
    );
    if (!group || group === item || !group.hidden) return;
    const attrs = ['aria-haspopup', 'aria-controls', 'aria-expanded'].map((name) =>
      restoreAttr(item, name)
    );
    attrs.push(restoreAttr(group, 'role'), restoreAttr(group, 'data-lg-subpage'));
    item.setAttribute('aria-haspopup', 'menu');
    item.setAttribute('aria-expanded', 'false');
    item.setAttribute('aria-controls', group.id);
    group.setAttribute('role', 'group');
    if (this.menu.options.submenu !== 'cascade') group.dataset.lgSubpage = '';
    this.bound.set(item, { group, restore: () => attrs.forEach((fn) => fn()) });
  }
  forget(item) {
    this.bound.get(item)?.restore();
    this.bound.delete(item);
  }
  get level() {
    return this.stack.at(-1)?.group ?? this.menu.panel;
  }
  forward(item, keyboard) {
    const next = this.bound.get(item)?.group;
    if (!next || next.parentElement !== this.level) return false;
    const parent = this.level;
    const visible = Array.from(parent.children).filter((node) => !node.hidden);
    const scroll = this.menu.panel.scrollTop;
    this.stack.push({ item, group: next, visible, scroll });
    for (const el of visible) el.hidden = true;
    item.setAttribute('aria-expanded', 'true');
    next.hidden = false;
    this.show(1, 0, keyboard ? this.menu.rows()[0] : null);
    return true;
  }
  back(animate = true) {
    if (!this.stack.length) return false;
    const { item, visible, group, scroll } = this.stack.pop();
    group.hidden = true;
    item.setAttribute('aria-expanded', 'false');
    for (const node of visible) node.hidden = false;
    if (animate) this.show(-1, scroll, item);
    return true;
  }
  show(direction, scroll, target) {
    const { menu } = this;
    menu.prefix = '';
    menu.typed = -Infinity;
    menu.refresh();
    menu.panel.scrollTop = scroll;
    (target ?? menu.panel).focus({ preventScroll: true });
    this.animate?.cancel();
    if (menu.surface.reduced.matches) return;
    const rtl = getComputedStyle(menu.panel).direction === 'rtl';
    this.animate = menu.clock.animate(
      menu.panel,
      [
        { translate: (rtl ? -1 : 1) * direction * 23 + 'px', opacity: 0.05, filter: 'blur(4px)' },
        { translate: '0px', opacity: 1, filter: 'blur(0px)' },
      ],
      { duration: 210 / menu.surface.speed, easing: 'cubic-bezier(.16,.82,.24,1)' }
    );
  }
  key(e) {
    if (!this.stack.length && e.key === 'Escape') return false;
    const rtl = getComputedStyle(this.menu.panel).direction === 'rtl';
    const previous = rtl ? 'ArrowRight' : 'ArrowLeft',
      next = rtl ? 'ArrowLeft' : 'ArrowRight';
    if (e.key === previous || e.key === 'Escape') return this.back();
    return e.key === next && this.forward(activeIn(this.menu.panel), true);
  }
  reset() {
    this.animate?.cancel();
    while (this.stack.length) this.back(false);
    this.menu.panel.scrollTop = 0;
  }
  destroy() {
    this.reset();
    for (const item of this.bound.keys()) this.forget(item);
  }
}
