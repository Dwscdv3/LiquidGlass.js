import { PanelLight } from './panel-light.js';
import { scaleOf, controlDiameter } from './metrics.js';

// Controls with a moving thumb have a stationary optical surface as well.
// Keep the release on that surface, independent of the thumb's lift, native
// input events and pointer capture. Reuse the menu's clock and radial profile.
const current = new WeakMap();
const handled = new WeakSet();
export function bindControlLight(root, signal, target = root, peak) {
  function start(event) {
    const key = event.type === 'keydown' ? event.key : null;
    if (key ? event.repeat || ![' ', 'Enter'].includes(key) : !event.isPrimary || event.button !== 0)
      return;
    if (
      handled.has(event) ||
      event.target.closest(':disabled,[aria-disabled=true],[inert],[data-glass-ignore]')
    )
      return;
    const node = typeof target === 'function' ? target(event.target) : target;
    if (
      !node ||
      node.matches(':disabled,[aria-disabled=true]') ||
      node.querySelector(':scope > [data-glass-interactive]')
    )
      return;
    if (
      key &&
      event.target.matches(
        'textarea,[contenteditable],input:not([type=checkbox],[type=range],[type=button])'
      )
    )
      return;
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    handled.add(event);
    current.get(node)?.abort();
    const contact = new AbortController();
    current.set(node, contact);
    const end = () => contact.abort();
    const lifetime = AbortSignal.any([signal, contact.signal]);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const diameter = controlDiameter(scaleOf(node));
    const lamp = new PanelLight(node, lifetime, reduced, {
      highlightRadius: 1.5 * diameter,
      dragHighlightRadius: 3 * diameter,
      glass: { peak },
    });
    const ownStyle = !node.hasAttribute('style');
    lamp.control = true;
    lamp.onEnd = end;
    lifetime.addEventListener(
      'abort',
      () => {
        current.delete(node);
        // Flush the pending CSSOM edit before removing the attribute.
        // Otherwise Chromium can materialize style="" on the next DOM read.
        if (ownStyle && !node.style.length && node.hasAttribute('style')) node.removeAttribute('style');
      },
      { once: true }
    );
    const point = (x, y) => [
      Math.max(rect.left, Math.min(rect.right, x)),
      Math.max(rect.top, Math.min(rect.bottom, y)),
    ];
    const [x, y] = key
      ? [rect.left + rect.width / 2, rect.top + rect.height / 2]
      : point(event.clientX, event.clientY);
    lamp.press(x, y);
    const listen = { signal: lifetime, capture: true, passive: true };
    const release = (e) => {
      if (!lamp.held || (key ? e.key !== key : e.pointerId !== event.pointerId)) return;
      lamp.release(e.type !== 'pointerup' && e.type !== 'keyup');
    };
    if (key) {
      window.addEventListener('keyup', release, listen);
      event.target.addEventListener('blur', end, listen);
    } else {
      window.addEventListener(
        'pointermove',
        (e) => {
          if (lamp.held && e.pointerId === event.pointerId)
            lamp.move(...point(e.clientX, e.clientY), e.getCoalescedEvents?.());
        },
        listen
      );
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
        window.addEventListener(type, release, listen);
    }
    window.addEventListener('blur', end, { signal: lifetime });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) end();
      },
      listen
    );
  }
  for (const type of ['pointerdown', 'keydown'])
    root.addEventListener(type, start, { signal, passive: true });
}
