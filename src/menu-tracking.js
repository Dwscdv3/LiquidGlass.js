import { disabled } from './dom.js';
import { menuContact } from './menu-contact.js';

// A pull-down menu is usable both with two taps and in a single contact.
// Pointer capture stays with the source, so use the painted position to pick
// the row. In particular, a touch pointer never retargets itself to a row.
export function trackMenu(menu, selector) {
  const { host, panel, options } = menu;
  const context = options.activation === 'context';
  const buttonOnly = options.slideToSelect === 'trigger';
  let contact, swallow, highlight;
  let feedback = (menu.contact = menuContact(menu));
  if (!context) menu.attr(host, 'data-lg-menu-track', '');
  function mark(row) {
    if (row !== highlight) {
      highlight?.removeAttribute('data-lg-tracked');
      if (row) row.dataset.lgTracked = '';
      highlight = row;
    }
    if (!contact) return;
    const next = (contact.over || menu).contact;
    if (feedback !== next) {
      feedback.clear();
      feedback = next;
    }
    // Crossing a seam moves the selection, not the two lenses. Applying
    // the trigger's pull again to the child would offset its first row.
    const paired =
      options.submenu === 'cascade' && (menu.levels.stack.length || menu.levels.bound.has(row));
    feedback.update(row, contact.x, contact.y, false, paired ? null : contact.origin, contact.slide);
  }
  function clear(immediate = false) {
    if (!contact) {
      if (immediate) feedback.clear(true);
      return;
    }
    const current = contact;
    contact = null;
    menu.levels.cancel?.();
    current.tracking.abort();
    clearTimeout(current.timer);
    cancelAnimationFrame(current.raf);
    mark(null);
    feedback.clear(immediate);
    feedback = menu.contact;
    // An early move cancels only the pending menu. Releasing the
    // browser's implicit touch capture here would also stop the button's pull.
    if (current.capture?.hasPointerCapture(current.id))
      current.capture.releasePointerCapture(current.id);
  }
  function underFinger() {
    const { x, y } = contact;
    const owner = panel.getRootNode();
    const hit = owner.elementFromPoint?.(x, y) ?? document.elementFromPoint(x, y);
    const row = hit?.closest(selector);
    contact.over = menu.levels.owner(hit);
    return row && contact.over?.panel.contains(row) && !disabled(row) ? row : null;
  }
  function pick() {
    if (!contact || !menu.opened || (!contact.direct && !contact.moved)) return;
    // Disabling slide selection still allows a second deliberate press.
    // Only the original row can light up, for exactly as long as its click
    // would be accepted by release(). A hold on the opener never qualifies.
    if (!contact.slide) {
      const row = contact.direct && !contact.moved && contact.row;
      mark(row && underFinger() === row ? row : null);
      return;
    }
    const row = underFinger();
    menu.levels.hover?.(row, contact.over);
    mark(row);
    // The browser owns vertical scrolling on a live touch. A pan sends
    // pointercancel, while a lateral pull can still deform the menu.
    if (contact.nativeScroll) return;
    const port = contact.over?.panel || panel;
    const rect = port.getBoundingClientRect();
    const { x, y } = contact;
    const dy = y < rect.top + 25 ? -1 : y > rect.bottom - 25 ? 1 : 0;
    const previous = port.scrollTop;
    if (dy && x > rect.left && x < rect.right && y > rect.top - 28 && y < rect.bottom + 28)
      port.scrollTop += dy * 6;
    if (previous !== port.scrollTop || menu.layer.dataset.state === 'opening')
      contact.raf = requestAnimationFrame(pick);
  }
  function reveal() {
    if (!contact || !host.isConnected || disabled(host)) {
      clear();
      return;
    }
    const { id, startX: x, startY: y } = contact;
    menu.open(
      context ? { source: contact.source, point: contact.button ? null : { x, y } } : { contact: true }
    );
    if (!menu.opened || !contact) {
      clear();
      return;
    }
    contact.open = true;
    // A little drift before the long press should not count as a selection.
    contact.startX = contact.x;
    contact.startY = contact.y;
    swallow = id;
    if (!host.hasPointerCapture(id)) {
      try {
        host.setPointerCapture(id);
        contact.capture = host;
      } catch {
        /* Browser released during a cancellation. */
      }
    }
    pick();
  }
  function update(e) {
    contact.origin.samples = e.getCoalescedEvents?.();
    contact.x = e.clientX;
    contact.y = e.clientY;
    if (
      Math.hypot(contact.x - contact.startX, contact.y - contact.startY) >
      (contact.open && !contact.direct ? 2 : 9)
    )
      contact.moved = true;
  }
  function disengage() {
    // The first excursion wins. A long drag, or returning to the source
    // before releasing a captured touch, must never turn into a tap.
    if (!context || contact.button) swallow = contact.id;
    clear();
  }
  function move(e) {
    if (e.pointerId !== contact?.id) return;
    update(e);
    if (!contact.open && contact.moved) return disengage();
    if (contact.open) {
      // Keep receiving releases even beyond an embedded document. Leave a
      // normal tap on its original target so links keep native activation.
      if (contact.direct && contact.moved && !contact.capture && e.pointerType === 'mouse') {
        const frame = contact.over?.surface.frame || menu.surface.frame;
        try {
          frame.setPointerCapture(contact.id);
          contact.capture = frame;
        } catch {
          // A cancelled pointer may already be gone.
        }
      }
      cancelAnimationFrame(contact.raf);
      pick();
    }
  }
  function release(e) {
    if (e.pointerId !== contact?.id) return;
    update(e);
    if (!contact.open && contact.moved) return disengage();
    const direct = contact.direct;
    const select = contact.slide && contact.open && menu.opened && contact.moved;
    if (direct && !select) {
      // A captured touch can still click its starting row over a divider.
      if (underFinger() !== contact.row || (!contact.slide && contact.moved)) swallow = e.pointerId;
      clear();
      return;
    }
    if (direct) swallow = e.pointerId;
    const row = select ? underFinger() : null;
    clear();
    // Leaving the glass cancels the selection, not the menu. Only a
    // fresh down on the outside layer dismisses it without a command.
    if (row) row.click();
  }
  function cancel(e) {
    if (!contact || (e.pointerId !== undefined && e.pointerId !== contact.id)) return;
    clear();
  }
  menu.on(host, 'pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || contact) return;
    swallow = undefined;
    if (menu.opened || disabled(host) || e.defaultPrevented) return;
    if (e.target.closest('input,textarea,select,[contenteditable=true]')) return;
    const source = menu.contextSource(e.target);
    if (!source || disabled(source)) return;
    const button = !context || !!(options.holdTarget && source.matches(options.holdTarget));
    if (!button && e.pointerType !== 'touch') return;
    const delay = options.holdDelay ?? (button ? 185 : 510);
    const tracking = new AbortController();
    contact = {
      source,
      button,
      // Re-evaluate on every press. Never promote an existing long press
      // to a selection gesture after the user has already moved.
      slide: options.slideToSelect !== false && (!buttonOnly || button),
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      origin: { x: e.clientX, y: e.clientY },
      tracking,
      timer: setTimeout(reveal, delay),
    };
    listenForEnd(tracking);
  });
  function listenForEnd(tracking) {
    const listen = { capture: true, passive: true, signal: tracking.signal };
    window.addEventListener('pointermove', move, listen);
    window.addEventListener('pointerup', release, listen);
    window.addEventListener('pointercancel', cancel, listen);
    window.addEventListener('blur', cancel, { signal: tracking.signal });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) cancel({});
      },
      listen
    );
  }
  // The glass also covers the content insets, row dividers and corners.
  // These can start a pull without becoming commands themselves.
  menu.on(menu.layer, 'pointerdown', (e) => {
    if (
      !e.isPrimary ||
      e.button !== 0 ||
      e.defaultPrevented ||
      !menu.opened ||
      contact ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey ||
      e.metaKey
    )
      return;
    if (e.target.closest('input,textarea,select,[contenteditable=true]')) return;
    const row = e.target.closest(selector);
    const over = menu.levels.owner(e.target) || (menu.surface.frame.contains(e.target) && menu);
    if (!over || (row && !over.panel.contains(row))) return;
    const tracking = new AbortController();
    contact = {
      direct: true,
      over,
      nativeScroll: e.pointerType === 'touch' && over.panel.scrollHeight > over.panel.clientHeight + 1,
      row,
      open: true,
      slide: options.slideToSelect !== false && !buttonOnly && !(row && disabled(row)),
      id: e.pointerId,
      tracking,
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      origin: { x: e.clientX, y: e.clientY },
    };
    listenForEnd(tracking);
    pick();
  });
  // A touch compatibility click can land on a newly visible preview, not
  // just on its trigger. Clear the guard on the very next independent down.
  const suppressClick = (e) => {
    if (swallow !== undefined && e.detail && (!e.pointerId || e.pointerId === swallow)) {
      swallow = undefined;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };
  menu.on(host, 'click', suppressClick, { capture: true });
  menu.on(menu.layer, 'click', suppressClick, { capture: true });
  menu.on(
    menu.layer,
    'pointerdown',
    () => {
      swallow = undefined;
    },
    { capture: true }
  );
  menu.on(
    host,
    'contextmenu',
    (e) => {
      if (e.pointerType === 'touch' && contact) {
        e.preventDefault();
        if (!context || contact.open) e.stopImmediatePropagation();
        else {
          clearTimeout(contact.timer);
          reveal();
          e.stopImmediatePropagation();
        }
      }
    },
    { capture: true }
  );
  return clear;
}
