import { clockFor } from './timeline.js';
import { glassFor, LiquidGlass } from './glass.js';

let id = 0;
export function uid(name) {
  let value;
  do {
    value = 'lg-' + name + '-' + ++id;
  } while (document.getElementById(value));
  return value;
}
export function element(tag, cls, content) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (content !== undefined) el.textContent = content;
  return el;
}
// Keep the editable node, its selection, tokens and buttons together.
// The outer hit box does not move when this inner flex row stretches.
export function searchContent(shell, ...nodes) {
  shell.dataset.glassControl = '';
  const row = element('span', 'lg-search-content');
  row.dataset.glassContent = '';
  row.append(...nodes);
  shell.append(row);
  return row;
}
export function action(label, cls = '') {
  const node = element('button', cls, label);
  node.type = 'button';
  return node;
}
export function updateInput(input) {
  for (const type of ['input', 'change']) input.dispatchEvent(new Event(type, { bubbles: true }));
}
export function emit(host, type, detail) {
  return host.dispatchEvent(new CustomEvent(type, { bubbles: true, cancelable: true, detail }));
}
export function restoreAttr(el, name) {
  const old = el.getAttribute(name);
  return () => {
    if (old === null) el.removeAttribute(name);
    else el.setAttribute(name, old);
  };
}
export function disabled(node) {
  return node.matches(':disabled,[aria-disabled=true]') || !!node.closest('[inert]');
}
export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)');
// document.activeElement is the custom element when focus is in its shadow.
export const activeIn = (node) => node.getRootNode().activeElement ?? null;

// Enhancements borrow their HTML. Restore the initial attributes and authored
// nodes, abort events, and only destroy the glass surfaces this owner created.
export class Enhancement {
  constructor(host) {
    if (!(host instanceof HTMLElement)) throw TypeError('An HTMLElement is required');
    this.host = host;
    this.clock = clockFor(host);
    this.events = new AbortController();
    this.undo = [];
    this.dead = false;
  }
  on(el, name, callback, options = {}) {
    el.addEventListener(name, callback, { ...options, signal: this.events.signal });
  }
  attr(el, name, value) {
    this.undo.push(restoreAttr(el, name));
    if (value !== null) el.setAttribute(name, String(value));
    else el.removeAttribute(name);
  }
  cls(el, name) {
    if (!el.classList.contains(name)) this.undo.push(addClass(el, name));
  }
  ensureGlass(el, options = {}) {
    const existing = glassFor(el);
    if (existing) return existing;
    const g = new LiquidGlass(el, options);
    this.undo.push(() => g.destroy());
    return g;
  }
  destroy() {
    if (this.dead) return;
    this.dead = true;
    this.events.abort();
    for (const undo of this.undo.reverse()) undo();
    this.undo.length = 0;
  }
}

export function addClass(el, name) {
  const hadClass = el.hasAttribute('class');
  el.classList.add(name);
  return () => {
    el.classList.remove(name);
    if (!hadClass && !el.classList.length) el.removeAttribute('class');
  };
}
