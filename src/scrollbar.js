import { element } from './dom.js';
import { clamp } from './optics.js';

// The DOM scrollport retains wheel, touch, keyboard, selection and focus.
// Only the indicator sits in the optical frame. It must not reserve a
// gutter or be counted as a menu row, and must stay clear of both corners.
export function overlayScrollbar(owner, port, frame, insets) {
  const bar = element('span', 'lg-scrollbar');
  const thumb = element('span', 'lg-scroll-thumb');
  bar.setAttribute('aria-hidden', 'true');
  bar.dataset.glassIgnore = '';
  bar.append(thumb);
  const forced = matchMedia('(forced-colors: active)');
  const self = port === frame;
  let drag,
    travel = 0,
    limit = 0,
    length = 0;
  owner.attr(port, 'data-lg-scroll-overlay', '');

  const release = (e) => {
    if (!drag || (e?.pointerId !== undefined && e.pointerId !== drag.id)) return;
    bar.removeAttribute('data-drag');
    drag = null;
  };
  const hide = () => {
    release();
    bar.remove();
  };
  function position(y) {
    if (self) bar.style.translate = '0 ' + y + 'px';
    thumb.style.translate = '0 ' + travel * clamp(y / limit, 0, 1) + 'px';
  }
  function move() {
    if (!bar.isConnected) return;
    // A sticky toolbar's transform can change scrollHeight by a few
    // pixels without resizing its layout box. Follow the live offset.
    limit = Math.max(1, port.scrollHeight - port.clientHeight);
    position(port.scrollTop);
  }
  function layout() {
    const height = frame.clientHeight;
    // A closed sheet has no measurable overflow. Keep its last rail until
    // the next visible measurement instead of toggling :has() and therefore
    // touch-action on the entire form every time it opens. A captured drag
    // must still release its target, and forced colors use native bars.
    if (!height && owner.kind === 'sheet' && !frame.open && !drag && !forced.matches) return;
    if (!height || forced.matches) {
      hide();
      return;
    }
    // A previously translated absolute child must not keep an empty
    // scroll range alive after the last row is removed.
    if (self && bar.isConnected) {
      bar.style.translate = '';
      bar.style.height = '0px';
    }
    const total = port.scrollHeight;
    const visible = self ? height : port.clientHeight;
    limit = total - visible;
    if (limit <= 1) {
      hide();
      return;
    }
    // Mounting the rail changes :has() and touch-action on the scrollport.
    // Use the same measurements for placement to avoid a forced reflow.
    const y = port.scrollTop;
    const [head, foot] = insets();
    const top = clamp(head, 0, height * 0.4);
    const usable = height - top - clamp(foot, 0, height * 0.4);
    length = Math.min(usable, Math.max(24, (usable * visible) / total));
    travel = usable - length;
    // A popover may keep a page-level z-index when mounted. Match its
    // local stack and paint the later sibling last, without restyling it.
    if (!self) bar.style.zIndex = String(Math.max(4, Number(getComputedStyle(port).zIndex) || 0));
    bar.style.top = top + 'px';
    bar.style.height = usable + 'px';
    thumb.style.height = length + 'px';
    position(y);
    if (bar.parentNode !== frame) frame.append(bar);
  }

  owner.on(bar, 'pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || drag || !travel) return;
    e.preventDefault();
    e.stopPropagation();
    const box = bar.getBoundingClientRect();
    const scale = bar.offsetHeight / box.height;
    const grab = (e.clientY - box.y) * scale;
    const offset = (travel * port.scrollTop) / limit;
    if (grab < offset || grab > offset + length)
      port.scrollTop = limit * clamp((grab - length / 2) / travel, 0, 1);
    drag = { id: e.pointerId, y: e.clientY, scroll: port.scrollTop, scale };
    bar.setPointerCapture(e.pointerId);
    bar.setAttribute('data-drag', '');
    move();
  });
  owner.on(bar, 'pointermove', (e) => {
    if (e.pointerId !== drag?.id || !travel) return;
    port.scrollTop = drag.scroll + ((e.clientY - drag.y) * drag.scale * limit) / travel;
    move();
  });
  owner.on(window, 'blur', release);
  for (const type of ['pointerup', 'lostpointercapture', 'pointercancel']) owner.on(bar, type, release);
  // A wheel above a sibling track would otherwise reach the page behind it.
  if (!self)
    owner.on(
      bar,
      'wheel',
      (e) => {
        if (e.ctrlKey || !e.deltaY) return;
        e.preventDefault();
        port.scrollTop +=
          e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? port.clientHeight : 1);
      },
      { passive: false }
    );
  owner.on(port, 'scroll', move, { passive: true });
  owner.on(forced, 'change', layout);

  const resize = new ResizeObserver(layout);
  const observe = () => {
    resize.disconnect();
    resize.observe(port);
    for (const item of port.children) if (item !== bar) resize.observe(item);
  };
  const contents = new MutationObserver((records) => {
    if (records.some((r) => [...r.addedNodes, ...r.removedNodes].some((el) => el !== bar))) observe();
  });
  observe();
  contents.observe(port, { childList: true });
  owner.undo.push(() => {
    resize.disconnect();
    contents.disconnect();
    bar.remove();
  });
  return layout;
}
