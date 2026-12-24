import { bindControlLight } from './control-light.js';
import { GlassButton } from './button.js';
import { GlassGroup } from './group.js';
import { GlassSidebar } from './sidebar.js';
import { GlassToolbar } from './toolbar.js';
import { GlassTabs } from './tabs.js';
import { GlassTabBar } from './tab-bar.js';
import { GlassScroll, GlassScrollEdge } from './edge.js';
import { GlassPhotoViewer } from './photos.js';
import { GlassMenu } from './menu.js';
import {
  GlassSlider,
  GlassSwitch,
  GlassStepper,
  GlassSegment,
  GlassPicker,
  GlassSearch,
} from './controls.js';
import { GlassDialog } from './presentation.js';
import { GlassPanel } from './panel.js';
import { GlassWheel, GlassList } from './selection.js';
import { LiquidGlass } from './glass.js';
import { GlassCalendar } from './calendar.js';
import { GlassCaret } from './caret.js';
import { GlassColorWell } from './color-well.js';
import { GlassNavigation, GlassEditMenu, GlassCollapse } from './navigation.js';

const registry = new WeakMap();
export const controlFor = (host) => {
  const widget = registry.get(host);
  return widget?.dead ? undefined : widget;
};
const constructors = {
  glass: LiquidGlass,
  button: GlassButton,
  group: GlassGroup,
  toolbar: GlassToolbar,
  sidebar: GlassSidebar,
  tabs: GlassTabs,
  tabbar: GlassTabBar,
  scroll: GlassScroll,
  edge: GlassScrollEdge,
  photos: GlassPhotoViewer,
  switch: GlassSwitch,
  slider: GlassSlider,
  stepper: GlassStepper,
  segment: GlassSegment,
  picker: GlassPicker,
  search: GlassSearch,
  caret: GlassCaret,
  wheel: GlassWheel,
  list: GlassList,
  date: GlassCalendar,
  color: GlassColorWell,
  navigation: GlassNavigation,
  edit: GlassEditMenu,
  collapse: GlassCollapse,
};
function behavior(el, options) {
  const type = el.dataset.lg;
  if (
    type === 'group' &&
    (el.hasAttribute('data-lg-connect') || el.querySelector('[data-lg],[data-liquid-glass]'))
  )
    return GlassGroup.connect(el, { contactOnly: true, ...options });
  if (Object.hasOwn(constructors, type)) return new constructors[type](el, options);
  if (type === 'tokens') return new GlassSearch(el, { tokens: true, ...options });
  if (type === 'panel' && !(el instanceof HTMLDialogElement)) return new GlassPanel(el, options);
  if (['sheet', 'alert', 'actions', 'confirmation', 'activity', 'window', 'panel'].includes(type))
    return new GlassDialog(el, { kind: type, ...options });
  if (['context', 'menu', 'popover'].includes(type)) {
    const id = el.dataset.lgTarget || el.getAttribute('aria-controls');
    const panel = el.getRootNode().getElementById(id);
    if (!panel) throw TypeError('Missing menu target: ' + id);
    const previewId = el.dataset.lgPreview;
    const preview = previewId ? el.getRootNode().getElementById(previewId) : undefined;
    if (previewId && !preview) throw TypeError('Missing preview: ' + previewId);
    return new GlassMenu(el, panel, {
      preview,
      activation: type === 'context' ? 'context' : 'click',
      mode: type === 'popover' ? 'popover' : 'menu',
      ...options,
    });
  }
  throw TypeError('Unknown component: ' + type);
}

// No automatic page-wide scan. Only enhance explicitly marked, authored HTML.
// A second pass can add dynamically inserted content without double mounting.
export function enhance(root = document, options = {}) {
  const instances = new Map();
  const openers = new Map();
  const suspended = new WeakSet();
  const contacts = new AbortController();
  let observer,
    dead = false;
  const owns = (container, el) => container === el || container.contains(el);
  function release(el, widget) {
    if (registry.get(el) === widget) registry.delete(el);
    instances.delete(el);
    widget.destroy();
  }
  function detach(el) {
    el.removeEventListener('click', openers.get(el));
    openers.delete(el);
  }
  function unmount(container = root) {
    // Snapshot membership before destroying wrappers that move native nodes.
    const everything = container === root;
    const remove = Array.from(instances).filter(([el]) => everything || owns(container, el));
    for (const el of openers.keys())
      if (everything || owns(container, el)) {
        suspended.add(el);
        detach(el);
      }
    for (const [el, widget] of remove.reverse()) {
      suspended.add(el);
      release(el, widget);
    }
  }
  function destroy() {
    if (dead) return;
    dead = true;
    observer?.disconnect();
    contacts.abort();
    unmount();
  }
  function scan(container = root, automatic = false) {
    if (dead) return;
    const selector = '[data-lg],[data-lg-open]';
    const nodes = Array.from(container.querySelectorAll(selector));
    if (container.matches?.(selector)) nodes.unshift(container);
    const added = [],
      attached = [];
    try {
      for (const el of nodes) {
        // Unwrapping an input during explicit unmount fires a childList
        // mutation. Reattach it only after the next explicit scan.
        if (automatic && suspended.has(el)) continue;
        suspended.delete(el);
        const existing = controlFor(el);
        // A panel can move between equal-size slots without resizing. Its
        // anchored sibling must move too, without remounting its controls.
        if (existing instanceof GlassPanel) existing.refresh();
        if (el.hasAttribute('data-lg') && !existing) {
          const type = el.dataset.lg;
          const params = { ...options[type], ...options.byId?.[el.id] };
          const widget = behavior(el, params);
          instances.set(el, widget);
          registry.set(el, widget);
          added.push([el, widget]);
        }
        if (el.dataset.lgOpen && !openers.has(el)) {
          const open = (e) => {
            const panel = el.getRootNode().getElementById(el.dataset.lgOpen);
            const target = controlFor(panel);
            if (!target?.show || e.defaultPrevented) return;
            e.preventDefault();
            target.show(el);
          };
          el.addEventListener('click', open);
          openers.set(el, open);
          attached.push(el);
        }
      }
    } catch (error) {
      for (const el of attached) detach(el);
      for (const [el, widget] of added.reverse()) release(el, widget);
      throw error;
    }
  }
  function refresh() {
    for (const [el, widget] of instances) if (controlFor(el) === widget) widget.refresh?.();
  }
  scan();
  // Native form templates are also used in short-lived rows. Leave menu
  // and dialog actions to their containing light, and skip independent
  // glass controls, whose own contact drives the mask and foreground.
  bindControlLight(root, contacts.signal, (el) => {
    const item = el.closest('.lg-action,.lg-text,.lg-select,[data-lg-open],[data-lg-sidebar-toggle]');
    if (
      !item ||
      !owns(root, item) ||
      item.closest('.lg-control,.lg-tabs,.lg-segment,.lg-button,.lg-menu-layer')
    )
      return;
    if (item.matches('button') && item.closest('.lg-overlay')) return;
    return item;
  });
  // Opt-in and confined to the requested root. Reparenting within it keeps
  // the original instance. The default remains a single explicit pass.
  if (options.observe) {
    observer = new MutationObserver((changes) => {
      if (dead) return;
      const added = new Set();
      let removed = false;
      for (const change of changes) {
        for (const node of change.addedNodes) if (node.nodeType === 1) added.add(node);
        if (!removed)
          for (const node of change.removedNodes)
            if (node.nodeType === 1) {
              removed = true;
              break;
            }
      }
      if (removed) {
        for (const el of openers.keys()) if (!owns(root, el)) detach(el);
        for (const [el, widget] of Array.from(instances).reverse())
          if (!owns(root, el)) release(el, widget);
      }
      for (const el of added) {
        if (!owns(root, el) || added.has(el.parentNode)) continue;
        try {
          scan(el, true);
        } catch (error) {
          el.dispatchEvent(new CustomEvent('glasserror', { bubbles: true, detail: { error } }));
        }
      }
    });
    observer.observe(root, { childList: true, subtree: true });
  }
  return { scan, destroy, unmount, get: controlFor, refresh };
}
