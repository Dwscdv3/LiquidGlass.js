import { headerEdge } from './edge.js';
import { overlayScrollbar } from './scrollbar.js';
import { Enhancement, element, emit, restoreAttr, action, activeIn } from './dom.js';
import { GlassMenu } from './menu.js';
import { GlassCaret } from './caret.js';
export { GlassNavigation } from './nav-stack.js';

// Collapse a bar when scrolling away and expand it on the next upward gesture.
export class GlassCollapse extends Enhancement {
  constructor(host, { bar = host.querySelector('[data-lg-bar]'), distance = 22, edge } = {}) {
    super(host);
    if (!bar) throw TypeError('Expected [data-lg-bar]');
    this.bar = bar;
    this.edge = headerEdge(this, bar, host, edge);
    this.cls(host, 'lg-collapsing');
    overlayScrollbar(this, host, host, () => {
      const style = getComputedStyle(host);
      return [
        Math.max(
          6,
          parseFloat(style.scrollPaddingTop) || 0,
          parseFloat(style.borderTopRightRadius) || 0
        ),
        Math.max(
          6,
          parseFloat(style.scrollPaddingBottom) || 0,
          parseFloat(style.borderBottomRightRadius) || 0
        ),
      ];
    });
    this.undo.push(restoreAttr(bar, 'data-compact'));
    let previous = host.scrollTop,
      travel = 0;
    this.on(
      host,
      'scroll',
      () => {
        const now = Math.max(0, host.scrollTop),
          diff = now - previous;
        previous = now;
        if (travel * diff < 0) travel = 0;
        travel += diff;
        if (now <= 12 || travel <= -distance) {
          this.set(false);
          travel = 0;
        } else if (travel >= distance && !bar.contains(activeIn(bar))) {
          this.set(true);
          travel = 0;
        }
      },
      { passive: true }
    );
    this.on(bar, 'focusin', () => this.set(false));
    this.on(bar, 'click', () => this.set(false));
  }
  set(compact) {
    if (this.bar.hasAttribute('data-compact') === compact) return;
    this.bar.toggleAttribute('data-compact', compact);
    emit(this.host, 'glasscollapse', { compact });
  }
}

// A selection menu based on the author's native textarea/text input. Text
// never leaves the browser unless the user explicitly chooses Copy.
export class GlassEditMenu extends Enhancement {
  constructor(input, { caret = input.hasAttribute('data-lg-caret'), ...options } = {}) {
    super(input);
    if (!input.matches('textarea,input[type=text],input[type=search]'))
      throw TypeError('Select a plain text field');
    const panel = (this.panel = element('div', 'lg-edit'));
    panel.hidden = true;
    this.host.after(panel);
    this.undo.push(() => panel.remove());
    const copy = action('复制'),
      select = action('全选'),
      remove = action('删除');
    for (const [item, value] of [
      [copy, 'copy'],
      [select, 'all'],
      [remove, 'delete'],
    ]) {
      item.dataset.value = value;
      panel.append(item);
    }
    this.menu = new GlassMenu(
      input,
      panel,
      {
        ...options,
        glass: false,
        activation: 'manual',
        side: 'top',
        align: 'center',
        onSelect: ({ value }) => {
          const { start, end } = this;
          if (value === 'all') this.after = [0, input.value.length];
          else if (value === 'copy' && navigator.clipboard?.writeText) {
            navigator.clipboard
              .writeText(input.value.slice(start, end))
              .then(() => {
                if (!this.dead) emit(input, 'glasscopy', { length: end - start });
              })
              .catch((error) => emit(input, 'glasserror', { error }));
          } else if (value === 'delete' && !input.readOnly) {
            const event = new InputEvent('beforeinput', {
              inputType: 'deleteContentBackward',
              bubbles: true,
              cancelable: true,
            });
            if (input.dispatchEvent(event)) {
              input.setRangeText('', start, end, 'start');
              this.after = [start, start];
              input.dispatchEvent(
                new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' })
              );
            }
          }
        },
      },
      { width: 236, radius: 24 }
    );
    if (caret) {
      this.caret = new GlassCaret(input);
      this.undo.push(() => this.caret.destroy());
    }
    this.on(input, 'glassbeforeopen', () => {
      this.start = input.selectionStart;
      this.end = input.selectionEnd;
      copy.disabled = !navigator.clipboard?.writeText || this.start === this.end;
      remove.disabled = input.readOnly || this.start === this.end;
      this.after = [this.start, this.end];
    });
    this.on(input, 'glassclose', () => {
      if (this.dead || !input.isConnected) return;
      const focus = activeIn(input);
      if (!focus || focus === document.body || focus === input) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(...this.after);
      }
    });
    this.on(input, 'contextmenu', (e) => {
      if (e.shiftKey) return;
      e.preventDefault();
      this.show(e.clientX, e.clientY);
    });
    this.on(input, 'pointerup', (e) => {
      if (e.button === 0 && input.selectionStart !== input.selectionEnd) this.show(e.clientX, e.clientY);
    });
    this.on(input, 'keydown', (e) => {
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault();
        this.show();
      }
    });
  }
  show(x, y) {
    const r = this.host.getBoundingClientRect();
    this.menu.open({ point: { x: x ?? r.left + r.width / 2, y: (y ?? r.top + 12) - 18 } });
  }
  destroy() {
    this.menu.destroy();
    super.destroy();
  }
}
