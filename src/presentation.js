import { overlayScrollbar } from './scrollbar.js';
import { headerEdge } from './edge.js';
import { Enhancement, emit, reduceMotion, activeIn } from './dom.js';
import { watchTheme } from './theme.js';
import { PanelOptics, SheetGesture, sheetScroll } from './panel.js';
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
      edge,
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
    this.attr(dialog, 'data-kind', kind);
    this.attr(dialog, 'data-detent', detent);
    this.attr(dialog, 'data-state', dialog.open ? 'open' : 'closed');
    this.cls(dialog, 'lg-overlay');
    this.motion = reduceMotion();
    this.on(this.motion, 'change', () => {
      if (this.motion.matches) {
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
      this.scrollport = this.sheet.content;
    } else if (
      kind === 'panel' &&
      dialog.querySelector(':scope > .lg-sheet-header, :scope > form > .lg-sheet-header')
    ) {
      this.scrollport = sheetScroll(this);
    }
    this.syncTheme = watchTheme(
      dialog,
      () =>
        theme === 'inherit'
          ? this.origin?.closest?.('[data-lg-theme]')?.dataset.lgTheme || 'inherit'
          : theme,
      this.events.signal,
      (value) => {
        dialog.dataset.theme = value;
        // A panel may open from a different theme subtree. Scope its nested
        // controls to the resolved theme without pinning the dialog itself.
        if (this.scrollport) this.scrollport.dataset.lgTheme = value;
        if (dialog.open) this.optics?.refresh();
        else if (!this.opened) this.sheet?.prepareWhenIdle();
      }
    );
    this.optics = new PanelOptics(this, { highlightRadius, dragHighlightRadius });
    const port = this.scrollport ?? dialog;
    const heading = this.scrollport?.querySelector('.lg-sheet-header');
    this.edge = headerEdge(this, heading, port, edge);
    overlayScrollbar(this, port, dialog, () => {
      const radius = parseFloat(getComputedStyle(dialog).borderTopRightRadius) || 0;
      if (port === dialog) return [radius, radius];
      return [
        Math.max(radius, port.offsetTop, this.edge ? heading.offsetTop + heading.offsetHeight : 0),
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
    // Set the fixed detent before native focus/layout. Content-sized
    // action sheets can only measure their height once visible.
    if (this.kind === 'sheet') this.sheet.reset();
    if (!d.open) {
      if (this.scrollport) this.scrollport.scrollTop = 0;
      if (this.modal) d.showModal();
      else d.show();
    }
    d.dataset.state = 'open';
    if (this.kind !== 'sheet') this.sheet?.reset();
    this.optics.refresh();
    const sheet = !!this.grip;
    if (!this.motion.matches) {
      if (this.transition === 'zoom' && source?.isConnected && this.zoom(true)) {
        emit(d, 'glassopen', { source });
        return;
      }
      if (this.alert) animateAlert(this, true, pose);
      else if (sheet) {
        // Travel about 85% in the first quarter, then ease into the
        // detent. Reversals continue from the current translation.
        this.animation = this.clock.animate(
          d,
          [{ translate: pose?.translate ?? belowScreen(d) }, { translate: '0 0' }],
          { duration: 800, easing: 'cubic-bezier(.14,.92,.18,1)' }
        );
      } else
        this.animation = this.clock.animate(
          d,
          [
            { scale: 1.095, opacity: 0, filter: 'blur(6px)' },
            { scale: 0.99, opacity: 1, filter: 'blur(0)', offset: 0.76 },
            { scale: 1 },
          ],
          { duration: 210, easing: 'cubic-bezier(.22,.75,.18,1)' }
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
    this.animation = this.clock.animate(host, opening ? [start, end] : [end, start], {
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
      this.animation = this.clock.animate(
        d,
        this.grip
          ? [{ translate: pose?.translate ?? from }, { translate: belowScreen(d) }]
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
