import { clamp } from './optics.js';
import { Spring, contactPull } from './motion.js';
import { disabled, element } from './dom.js';
import { PanelLight } from './panel-light.js';

// Move between row centres. A separator may retain the last selection
// visually, but it never owns a command or a resting position.
export function menuContact(menu) {
  const { surface: s, panel, layer } = menu;
  const pill = element('span', 'lg-menu-capsule');
  pill.setAttribute('aria-hidden', 'true');
  s.viewport.prepend(pill);
  const light = new PanelLight(s.viewport, menu.events.signal, s.reduced, menu.options, () =>
    menu.rows(panel)
  );
  const x = new Spring(),
    y = new Spring(),
    slide = new Spring();

  let active = false,
    tx = 0,
    ty = 0,
    frame = 0,
    last = 0;
  let previous,
    top,
    showing = false,
    scrubbing = false;
  function paintSelection() {
    if (showing) pill.style.transform = 'translateY(' + (slide.x + top) + 'px)';
  }
  function render() {
    paintSelection();
    if (x.x || y.x || s.drag) {
      s.drag = x.x || y.x ? { x: x.x, y: y.x, recorded: scrubbing } : null;
      if (menu.visible) s.draw();
    }
  }
  function tick(t) {
    frame = 0;
    const dt = clamp((t - last) * 0.001, 0, 0.065);
    last = t;
    x.step(tx, dt, active ? 39 : 17, active ? 0.92 : 0.68);
    y.step(ty, dt, active ? 39 : 17, active ? 0.92 : 0.68);
    slide.step(0, dt, 48, 0.92);
    render();
    // A newly queued rAF can have an earlier timestamp than the event.
    // Keep the next tick even when this first integration step had dt=0.
    if (!x.settled(tx) || !y.settled(ty) || !slide.settled(0)) frame = menu.clock.frame(tick);
  }
  function wake() {
    if (s.reduced.matches) {
      x.reset(0);
      y.reset(0);
      slide.reset();
      render();
    } else if (!frame) {
      last = menu.clock.now();
      frame = menu.clock.frame(tick);
    }
  }
  function clear(immediate = false) {
    active = false;
    if (scrubbing) pill.style.removeProperty('--lg-pill-fill');
    scrubbing = false;
    light.release(immediate);
    previous = null;
    showing = false;
    top = undefined;
    slide.reset();
    tx = ty = 0;
    layer.removeAttribute('data-lg-pressing');
    pill.style.opacity = '0';
    if (immediate) {
      cancelAnimationFrame(frame);
      frame = 0;
      x.reset();
      y.reset();
      render();
    } else wake();
  }
  function update(
    row,
    px,
    py,
    recorded = false,
    origin,
    slideToSelect = menu.options.slideToSelect !== false
  ) {
    if (scrubbing && !recorded) pill.style.removeProperty('--lg-pill-fill');
    scrubbing = recorded;
    if (!recorded) {
      if (!active) light.press(px, py, origin);
      else light.move(px, py, origin?.samples);
    }
    if (!active) {
      active = true;
      layer.dataset.lgPressing = '';
    }
    const rect = panel.getBoundingClientRect();
    const pos = s.frame.getBoundingClientRect();
    tx = ty = 0;
    if (!recorded && origin && !s.reduced.matches) {
      [tx, ty] = contactPull(origin, px, py, s.destination);
    } else if (
      recorded &&
      menu.compact &&
      !menu.preview &&
      panel.scrollHeight <= panel.clientHeight + 1
    ) {
      // A seek in the reference recording supplies a position, not a pointerdown.
      const box = s.destination;
      const dx = px - clamp(px, box.x + 6, box.x + box.width - 6);
      const dy = py - clamp(py, box.y + 6, box.y + box.height - 6);
      tx = Math.tanh(dx / 71);
      ty = Math.tanh(dy / 71);
    }
    wake();
    const lastRow = previous;
    if (row) previous = row;
    const item = row || previous;
    const within = px >= rect.left && px <= rect.right && py >= rect.top && py <= rect.bottom;
    const hit = panel.getRootNode().elementFromPoint?.(px, py);
    // The separator's touch tolerance extends into the adjacent rows.
    // Never keep a previous selection over a disabled command.
    const blocked = !row && hit?.closest(':disabled,[aria-disabled=true],[inert]');
    const divider =
      slideToSelect &&
      !blocked &&
      (hit?.closest('hr,[role="separator"]') ||
        (!row &&
          Array.from(panel.querySelectorAll('hr,[role="separator"]')).find((el) => {
            const b = el.getBoundingClientRect();
            return b.width && Math.abs(py - b.y) < 12 * (s.unit || 1);
          })));
    if (
      !within ||
      !item ||
      !panel.contains(item) ||
      disabled(item) ||
      (!row && !(divider && panel.contains(divider)))
    ) {
      showing = false;
      slide.reset();
      pill.style.opacity = '0';
      return;
    }
    const r = item.getBoundingClientRect();
    const height = Math.min(r.height, rect.height);
    const inset = Math.max(0, Math.min((r.width - height) / 2, r.left - rect.left));
    let anchor = r.top;
    if (recorded) {
      // A seek can land part-way through the recorded change of rows.
      const start = rect.top + inset,
        end = Math.max(start, rect.bottom - inset - height);
      const centre = py - height * 0.5;
      const f = row ? clamp(1 - Math.abs(centre - r.top) / Math.max(1, height * 0.5), 0, 1) : 0;
      anchor = clamp(centre + (r.top - centre) * f * f * 0.94, start, end);
    }
    const next = (anchor - pos.top - pos.height / 2) / s.scaleY;
    if (!showing || s.reduced.matches || recorded) slide.reset();
    else if (item !== lastRow) slide.x += top - next;
    top = next;
    showing = true;
    pill.style.top = '50%';
    pill.style.left = 'calc(50% + ' + (r.left - pos.left - pos.width / 2) / s.scaleX + 'px)';
    pill.style.width = r.width / s.scaleX + 'px';
    pill.style.height = height / s.scaleY + 'px';
    paintSelection();
    pill.style.opacity = '1';
  }
  menu.on(s.reduced, 'change', wake);
  menu.events.signal.addEventListener(
    'abort',
    () => {
      cancelAnimationFrame(frame);
      light.clear();
    },
    { once: true }
  );
  function pose(row, px, py, level, burst, spot) {
    // Seeking directly into a gap has no preceding pointer event.
    previous = row ?? menu.rows()[0];
    update(row, px, py, true);
    cancelAnimationFrame(frame);
    frame = 0;
    x.reset(tx);
    y.reset(ty);
    // Only the recording contains a measured dimming curve. Live input
    // gets the pressed fill immediately, independently of the spotlight.
    const fill = clamp(level, 0, 1) * (0.211 - 0.146 * clamp(burst, 0, 1));
    pill.style.setProperty('--lg-pill-fill', fill.toFixed(4));
    render();
    light.pose(
      spot?.x ?? px,
      spot?.y ?? py,
      spot?.spread ?? 1 - burst,
      spot?.release ?? 0,
      spot?.level ?? level
    );
  }
  return { clear, update, pose, render };
}
