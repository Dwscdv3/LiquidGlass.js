import { overlayScrollbar } from './scrollbar.js';
import { bindControlLight } from './control-light.js';
import { Enhancement, action, element, emit, reduceMotion, restoreAttr, activeIn } from './dom.js';
import { clamp } from './optics.js';
import { watchTheme } from './theme.js';
import { PanelOptics, SheetGesture } from './panel.js';
import { animateAlert, interruptDialog } from './dialog-motion.js';

const openDialogs = new Set();
const belowScreen = (dialog) =>
  '0 calc(100% + ' + (48 + (parseFloat(getComputedStyle(dialog).marginBottom) || 0)) + 'px)';
export class GlassDialog extends Enhancement {
  constructor(
    dialog,
    {
      kind = 'sheet',
      theme = 'inherit',
      dismissible = true,
      modal = true,
      detent = kind === 'sheet' ? 'large' : 'medium',
      transition = 'slide',
      highlightRadius,
      dragHighlightRadius,
    } = {}
  ) {
    super(dialog);
    if (!(dialog instanceof HTMLDialogElement)) throw TypeError('Expected a native dialog');
    if (!['medium', 'large'].includes(detent)) throw RangeError('Unknown sheet height');
    this.kind = kind;
    this.alert = kind === 'alert' || kind === 'confirmation';
    this.modal = modal;
    this.dismissible = dismissible;
    this.transition = transition;
    this.attr(dialog, 'data-theme', theme);
    this.origin = dialog;
    this.syncTheme = watchTheme(
      dialog,
      () =>
        theme === 'inherit'
          ? this.origin?.closest?.('[data-lg-theme]')?.dataset.lgTheme || 'inherit'
          : theme,
      this.events.signal,
      (value) => {
        dialog.dataset.theme = value;
        this.optics?.refresh();
      }
    );
    this.attr(dialog, 'data-kind', kind);
    this.attr(dialog, 'data-detent', detent);
    this.attr(dialog, 'data-state', dialog.open ? 'open' : 'closed');
    this.cls(dialog, 'lg-overlay');
    this.motion = reduceMotion();
    this.on(this.motion, 'change', () => {
      if (this.alert && this.motion.matches) {
        this.veil?.finish();
        this.animation?.finish();
      }
    });
    this.on(dialog, 'cancel', (e) => {
      e.preventDefault();
      if (dismissible) this.close('cancel');
    });
    this.on(dialog, 'close', () => {
      if (!dialog.open) this.done();
    });
    // A drag from inside the glass can produce a click on the common
    // ancestor (dialog) when released over its backdrop.
    let backdropPress;
    const outside = (e) => {
      const b = dialog.getBoundingClientRect();
      return e.clientX < b.left || e.clientY < b.top || e.clientX > b.right || e.clientY > b.bottom;
    };
    this.on(
      dialog,
      'pointerdown',
      (e) => {
        if (e.isPrimary)
          backdropPress =
            dismissible && e.button === 0 && e.target === dialog && outside(e) ? e.pointerId : undefined;
      },
      { capture: true }
    );
    this.on(dialog, 'pointercancel', (e) => {
      if (e.pointerId === backdropPress) backdropPress = undefined;
    });
    this.on(dialog, 'click', (e) => {
      const dismiss = backdropPress !== undefined && (!e.pointerId || backdropPress === e.pointerId);
      backdropPress = undefined;
      const close = e.target.closest('[data-lg-dismiss]');
      if (close) {
        this.close(close.dataset.lgDismiss);
        return;
      }
      if (dismiss && e.target === dialog && outside(e)) this.close('cancel');
    });
    this.on(dialog, 'submit', (e) => {
      if (e.defaultPrevented || e.target.method !== 'dialog') return;
      e.preventDefault();
      this.close(e.submitter?.value || '');
    });
    if (['sheet', 'activity', 'actions'].includes(kind)) {
      this.sheet = new SheetGesture(this);
      this.grip = this.sheet.grip;
    }
    this.optics = new PanelOptics(this, { highlightRadius, dragHighlightRadius });
    const port = this.sheet?.content ?? dialog;
    overlayScrollbar(this, port, dialog, () => {
      const radius = parseFloat(getComputedStyle(dialog).borderTopRightRadius) || 0;
      if (port === dialog) return [radius, radius];
      return [
        Math.max(radius, port.offsetTop),
        Math.max(radius, dialog.clientHeight - port.offsetTop - port.offsetHeight),
      ];
    });
    if (dialog.open) {
      this.opened = true;
      openDialogs.add(this);
      this.sheet?.reset();
      this.optics.refresh();
    }
  }
  detent(value) {
    if (!['medium', 'large'].includes(value)) throw RangeError('Unknown sheet height');
    const change = this.host.dataset.detent !== value;
    this.host.dataset.detent = value;
    this.sheet?.snap();
    if (change) emit(this.host, 'glassdetent', { value });
  }
  show(source = activeIn(this.host)) {
    const d = this.host;
    if (this.dead || this.opened) return;
    if (!emit(d, 'glassbeforeopen', { source })) return;
    this.opened = true;
    this.source = source;
    this.origin = source;
    this.syncTheme();
    openDialogs.add(this);
    const pose = interruptDialog(this);
    if (!d.open) {
      if (this.sheet) this.sheet.content.scrollTop = 0;
      if (this.modal) d.showModal();
      else d.show();
    }
    d.dataset.state = 'open';
    this.sheet?.reset();
    this.optics.refresh();
    const sheet = !!this.grip;
    if (!this.motion.matches) {
      if (this.transition === 'zoom' && source?.isConnected && this.zoom(true)) {
        emit(d, 'glassopen', { source });
        return;
      }
      if (this.alert) animateAlert(this, true, pose);
      else
        this.animation = d.animate(
          sheet
            ? [
                { translate: belowScreen(d) },
                { translate: '0 -1.4%', offset: 0.8 },
                { translate: '0 0' },
              ]
            : [
                { scale: 1.095, opacity: 0, filter: 'blur(6px)' },
                { scale: 0.99, opacity: 1, filter: 'blur(0)', offset: 0.76 },
                { scale: 1 },
              ],
          { duration: sheet ? 360 : 210, easing: 'cubic-bezier(.22,.75,.18,1)' }
        );
    }
    emit(d, 'glassopen', { source });
  }
  zoom(opening) {
    const host = this.host,
      source = this.source;
    if (!source?.isConnected) return false;
    const from = source.getBoundingClientRect(),
      to = host.getBoundingClientRect();
    if (
      !from.width ||
      !from.height ||
      !to.width ||
      !to.height ||
      from.width > to.width ||
      from.height > to.height
    )
      return false;
    const dx = from.x + from.width / 2 - to.x - to.width / 2,
      dy = from.y + from.height / 2 - to.y - to.height / 2;
    const start = {
      translate: dx + 'px ' + dy + 'px',
      clipPath:
        'inset(' +
        (to.height - from.height) / 2 +
        'px ' +
        (to.width - from.width) / 2 +
        'px round ' +
        from.height / 2 +
        'px)',
      opacity: 0.48,
    };
    const end = { translate: '0 0', clipPath: 'inset(0px 0px round 34px)', opacity: 1 };
    this.animation = host.animate(opening ? [start, end] : [end, start], {
      duration: opening ? 375 : 285,
      fill: opening ? 'none' : 'forwards',
      easing: opening ? 'cubic-bezier(.16,.83,.24,1)' : 'cubic-bezier(.42,.04,.23,1)',
    });
    return true;
  }
  close(value = '', immediate = false, from = '0 0') {
    const d = this.host;
    if (!d.open || (!this.opened && !immediate && d.dataset.state === 'closing')) return;
    if (!immediate && !emit(d, 'glassbeforeclose', { value })) return;
    this.opened = false;
    this.optics.contact.release();
    this.sheet?.stop();
    const pose = interruptDialog(this);
    d.dataset.state = 'closing';
    const finish = () => {
      if (d.open) d.close(String(value));
      this.done();
    };
    if (immediate || this.motion.matches) {
      finish();
      return;
    }
    if (this.transition === 'zoom' && from === '0 0' && this.zoom(false)) {
      this.animation.onfinish = finish;
      return;
    }
    if (this.alert) animateAlert(this, false, pose);
    else
      this.animation = d.animate(
        this.grip
          ? [{ translate: from }, { translate: belowScreen(d) }]
          : [
              { scale: 1, opacity: 1 },
              { scale: 0.91, opacity: 0 },
            ],
        { duration: this.grip ? 230 : 145, easing: 'cubic-bezier(.42,0,.9,.45)', fill: 'forwards' }
      );
    this.animation.onfinish = finish;
  }
  done() {
    if (!openDialogs.delete(this)) return;
    this.optics.contact.reset();
    this.sheet?.stop();
    interruptDialog(this);
    this.opened = false;
    this.host.dataset.state = 'closed';
    if (this.source?.isConnected) this.source.focus?.({ preventScroll: true });
    emit(this.host, 'glassclose', { value: this.host.returnValue });
  }
  destroy() {
    if (this.dead) return;
    if (this.host.open) this.close('cancel', true);
    interruptDialog(this);
    super.destroy();
  }
}

// Keyboard and touch paging for a group of real, scroll-snap pages.
export class GlassPages extends Enhancement {
  constructor(host, { selected = 0 } = {}) {
    super(host);
    this.pages = Array.from(host.children);
    if (!this.pages.length) throw TypeError('Pages require at least one child');
    this.initialInert = this.pages.map((p) => p.inert);
    this.cls(host, 'lg-scroll-pages');
    this.ctrl = element('div', 'lg-page-control');
    this.ctrl.setAttribute('role', 'group');
    this.ctrl.setAttribute('aria-label', '页码');
    host.after(this.ctrl);
    bindControlLight(this.ctrl, this.events.signal);
    this.undo.push(() => this.ctrl.remove());
    this.pages.forEach((page, i) => {
      this.undo.push(restoreAttr(page, 'inert'));
      const b = action('');
      b.setAttribute('aria-label', '第 ' + (i + 1) + ' 页');
      this.on(b, 'click', () => this.select(i));
      this.ctrl.append(b);
    });
    this.on(this.ctrl, 'keydown', (e) => {
      const dx = getComputedStyle(host).direction === 'rtl' ? -1 : 1;
      const index = {
        ArrowLeft: this.selected - dx,
        ArrowRight: this.selected + dx,
        Home: 0,
        End: this.pages.length - 1,
      }[e.key];
      if (index === undefined) return;
      e.preventDefault();
      this.select(index);
      this.ctrl.children[this.selected]?.focus();
    });
    this.on(host, 'scrollend', () => {
      if (host.clientWidth) this.mark(Math.round(Math.abs(host.scrollLeft) / host.clientWidth));
    });
    this.select(selected, true);
    this.observer = new ResizeObserver(() => this.select(this.selected, true));
    this.observer.observe(host);
  }
  mark(n) {
    const index = clamp(n, 0, this.pages.length - 1);
    const changed = this.selected !== index;
    this.selected = index;
    Array.from(this.ctrl.children).forEach((b, i) => {
      b.setAttribute('aria-pressed', String(i === index));
      b.tabIndex = i === index ? 0 : -1;
    });
    this.pages.forEach((p, i) => {
      p.inert = i !== index || this.initialInert[i];
    });
    if (changed) emit(this.host, 'glasspage', { index });
  }
  select(n, immediate = false) {
    this.mark(n);
    const direction = getComputedStyle(this.host).direction === 'rtl' ? -1 : 1;
    this.host.scrollTo({
      left: this.selected * this.host.clientWidth * direction,
      behavior: immediate || reduceMotion().matches ? 'instant' : 'smooth',
    });
  }
  destroy() {
    this.observer.disconnect();
    super.destroy();
  }
}

export class GlassRefresh extends Enhancement {
  constructor(host, load) {
    super(host);
    this.load = load;
    const label = (this.indicator = element('div', 'lg-refresh'));
    label.setAttribute('role', 'status');
    host.prepend(label);
    this.undo.push(() => label.remove());
    const start = (y) => {
      if (!this.busy && host.scrollTop <= 0) this.y = y;
    };
    const move = (y, event) => {
      if (this.y === undefined) return;
      const delta = y - this.y;
      if (delta < 0) {
        this.y = undefined;
        this.reset();
        return;
      }
      if (event.cancelable) event.preventDefault();
      this.distance = 80 * Math.tanh(delta / 120);
      label.style.height = this.distance + 'px';
      label.textContent = this.distance > 48 ? '松开刷新' : '下拉刷新';
    };
    const end = () => {
      if (this.y === undefined) return;
      this.y = undefined;
      if (this.distance > 48) this.run();
      else this.reset();
    };
    const cancel = () => {
      this.y = undefined;
      if (!this.busy) this.reset();
    };
    this.on(
      host,
      'touchstart',
      (e) => {
        if (e.touches.length === 1) start(e.touches[0].clientY);
        else cancel();
      },
      { passive: true }
    );
    this.on(
      host,
      'touchmove',
      (e) => {
        if (e.touches.length === 1) move(e.touches[0].clientY, e);
      },
      { passive: false }
    );
    this.on(host, 'touchend', end);
    this.on(host, 'touchcancel', cancel);
    this.on(host, 'pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button === 0 && !e.target.closest('button,input,a'))
        start(e.clientY);
    });
    this.on(window, 'pointermove', (e) => {
      if (e.pointerType === 'mouse' && this.y !== undefined) move(e.clientY, e);
    });
    this.on(window, 'pointerup', (e) => {
      if (e.pointerType === 'mouse') end();
    });
    this.on(window, 'blur', cancel);
  }
  reset() {
    this.distance = 0;
    this.indicator.style.height = '0px';
    this.indicator.textContent = '';
  }
  async run() {
    if (this.dead || this.busy) return;
    this.busy = true;
    this.indicator.textContent = '正在刷新…';
    this.indicator.style.height = '42px';
    try {
      await this.load(this.events.signal);
      if (!this.dead) emit(this.host, 'glassrefresh', {});
    } catch (error) {
      if (!this.dead) emit(this.host, 'glasserror', { error });
    } finally {
      this.busy = false;
      this.reset();
    }
  }
}

export class GlassNotice extends Enhancement {
  constructor(host) {
    super(host);
    this.attr(host, 'role', 'status');
    this.cls(host, 'lg-banner');
    bindControlLight(host, this.events.signal);
    this.attr(host, 'hidden', '');
    this.on(host, 'click', (e) => {
      if (e.target.closest('[data-lg-dismiss]')) this.hide();
    });
  }
  show(message, delay = 3500) {
    if (this.dead) return;
    const text = this.host.querySelector('[data-lg-message]') || this.host;
    if (message !== undefined) text.textContent = message;
    this.host.hidden = false;
    clearTimeout(this.timer);
    if (delay > 0) this.timer = setTimeout(() => this.hide(), delay);
  }
  hide() {
    clearTimeout(this.timer);
    this.host.hidden = true;
  }
  destroy() {
    clearTimeout(this.timer);
    super.destroy();
  }
}
