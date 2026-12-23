import { Enhancement, activeIn, element, reduceMotion, uid } from './dom.js';
import { bindClear, refreshClear } from './clear-button.js';

// OpaqueRange uses the editor's shaping, bidi layout, wrapping and scroll
// offset. It stays live until disconnected. Never mirror the user's text.
function bounds(field, from, to = from) {
  const range = field.createValueRange(from, to);
  try {
    return range.getBoundingClientRect();
  } finally {
    range.disconnect();
  }
}

// Blink returns a zero rectangle for an empty editor, and can return the
// end of the preceding text run for a blank line. Start at the last real
// line, preserving any soft wraps before it, then count hard breaks.
function blank(field, box, css, text, index) {
  let prev = index;
  while (prev && text[prev - 1] === '\n') prev--;
  const base = prev ? bounds(field, prev) : null;
  if (css.textIndent !== '0px' || (base && !base.height)) return;
  const size = parseFloat(css.fontSize);
  const line = parseFloat(css.lineHeight) || size * 1.2;
  const left = field.clientLeft + parseFloat(css.paddingLeft);
  const right = field.clientLeft + field.clientWidth - parseFloat(css.paddingRight);
  const top = field.clientTop + parseFloat(css.paddingTop);
  const bottom = field.clientTop + field.clientHeight - parseFloat(css.paddingBottom);
  const align = css.textAlign;
  const rtl = css.direction === 'rtl';
  const end = align === 'right' || (rtl ? align === 'start' : align === 'end');
  const x = align === 'center' ? (left + right) / 2 : end ? right : left;
  const h = field.offsetHeight;
  let y = (top + bottom) / 2;
  if (field.localName === 'textarea') {
    y = base ? ((base.y + base.height / 2 - box.y) / box.height) * h : top + line / 2 - field.scrollTop;
    y += (index - prev) * line;
  }
  return {
    x: x / field.offsetWidth,
    y: y / h,
    height: base ? base.height / box.height : Math.min(size * 1.3, line) / h,
  };
}

// Percentages inside a CSS anchor follow the field through the press matrix
// and through ancestor scrolling without reading the layout every frame.
function position(field, index) {
  if (index === null || index !== field.selectionEnd || !field.matches(':read-write')) return;
  const box = field.getBoundingClientRect();
  const css = getComputedStyle(field);
  if (
    !box.width ||
    !box.height ||
    css.writingMode !== 'horizontal-tb' ||
    css.anchorName !== (field.dataset.lgClearAnchor || '--lg-editor')
  )
    return;
  const multiline = field.localName === 'textarea';
  const text = field.value;
  if (
    !text ||
    (multiline && (!index || text[index - 1] === '\n') && (!text[index] || text[index] === '\n'))
  ) {
    return blank(field, box, css, text, index);
  }
  const rect = bounds(field, index);
  if (!rect.height) return;
  // At a soft wrap, one UTF-16 offset can denote two visual positions.
  // The browser alone knows which line the user clicked.
  if (multiline && index && index < text.length && text[index] !== '\n') {
    const next = bounds(field, index, index + 1);
    if (next.height && Math.abs(next.y - rect.y) > rect.height / 2) return;
  }
  return {
    x: (rect.x - box.x) / box.width,
    y: (rect.y + rect.height / 2 - box.y) / box.height,
    height: rect.height / box.height,
  };
}

export class GlassCaret extends Enhancement {
  constructor(field, { clear = field.hasAttribute('data-lg-clear') } = {}) {
    super(field);
    if (!field.matches('input,textarea')) throw TypeError('Expected an input or textarea');
    if (!CSS.supports('width: anchor-size(width)')) return;
    if (
      clear &&
      field.matches('input:is([type=text],[type=search],:not([type]),[type=tel],[type=url])') &&
      !field.closest('.lg-search-content') &&
      CSS.supports('anchor-name: attr(data-lg-clear-anchor type(<custom-ident>))')
    ) {
      // Non-focused fields also expose a clear button. Reusing one anchor
      // would attach every button (and the caret) to the last field in scope.
      const anchor = '--' + uid('editor');
      this.attr(field, 'data-lg-clear-anchor', anchor);
      this.clear = bindClear(this, field);
      this.clear.classList.add('lg-clear-field');
      this.clear.style.positionAnchor = anchor;
    }
    if (!field.createValueRange) return;
    this.on(field, 'focus', () => this.start());
    this.on(field, 'blur', () => this.stop());
    this.on(field, 'compositionstart', () => {
      this.composing = true;
      this.hide();
    });
    this.on(field, 'compositionend', () => {
      this.composing = false;
      this.refresh();
    });
    this.on(field, 'input', () => {
      this.typed = true;
      this.refresh();
    });
    this.on(field, 'selectionchange', () => this.refresh());
    this.on(field, 'scroll', () => {
      this.slide?.cancel();
      this.refresh();
    });
    this.on(field, 'pointerdown', () => {
      if (this.layer) {
        this.tap = true;
        this.refresh();
      }
    });
    if (field.form) this.on(field.form, 'reset', () => this.refresh());
    this.undo.push(() => this.stop());
    if (activeIn(field) === field) this.start();
  }
  start() {
    const field = this.host;
    if (
      this.layer ||
      !field.matches('textarea,input:is([type=search],[type=text],:not([type]),[type=url],[type=tel])')
    )
      return;
    const layer = (this.layer = element('span', 'lg-caret-layer'));
    if (this.clear) layer.style.positionAnchor = this.clear.style.positionAnchor;
    layer.setAttribute('aria-hidden', 'true');
    layer.hidden = true;
    this.bar = element('span', 'lg-caret');
    layer.append(this.bar);
    field.after(layer);
    this.observer = new ResizeObserver(() => this.refresh());
    this.observer.observe(field);
    this.fonts = () => this.refresh();
    field.ownerDocument.fonts.addEventListener('loadingdone', this.fonts);
    this.refresh();
  }
  stop() {
    if (!this.layer) return;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.observer.disconnect();
    this.host.ownerDocument.fonts.removeEventListener('loadingdone', this.fonts);
    this.layer.remove();
    this.layer = this.bar = this.last = this.slide = null;
    this.composing = this.tap = this.typed = false;
  }
  hide() {
    this.slide?.cancel();
    if (this.layer) this.layer.hidden = true;
    this.last = null;
  }
  refresh() {
    if (this.clear && !this.dead) refreshClear(this.clear, this.host);
    if (!this.layer || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const { tap, typed } = this;
      this.tap = this.typed = false;
      const field = this.host;
      if (this.composing || activeIn(field) !== field || field.type === 'password') return this.hide();
      const index = field.selectionStart;
      let pos;
      try {
        pos = position(field, index);
      } catch {
        // An unsupported input type or unavailable range must leave a native caret.
      }
      if (!pos || pos.x < -0.005 || pos.x > 1.005 || pos.y < 0 || pos.y > 1) return this.hide();
      const bar = this.bar;
      const old = this.last;
      if (old && (typed || tap || old.index !== index)) {
        this.slide?.cancel();
        const blink = bar.getAnimations().find((a) => a.animationName === 'lg-caret-blink');
        if (blink) blink.currentTime = 0;
      }
      // Only a tap in the same row should glide. Keystrokes, IME commits,
      // selection changes and scrolling must stay locked to the text.
      if (
        tap &&
        !typed &&
        old &&
        Math.abs(pos.y - old.y) < 0.01 &&
        old.x !== pos.x &&
        !reduceMotion().matches
      ) {
        const dx = (old.x - pos.x) * field.offsetWidth;
        this.slide = bar.animate([{ transform: 'translateX(' + dx + 'px)' }, { transform: 'none' }], {
          duration: 110,
          easing: 'cubic-bezier(.2,.8,.3,1)',
        });
      }
      bar.style.left = Math.max(0, Math.min(1, pos.x)) * 100 + '%';
      bar.style.top = pos.y * 100 + '%';
      bar.style.height = pos.height * 100 + '%';
      this.layer.hidden = false;
      this.last = { x: pos.x, y: pos.y, index };
    });
  }
}
