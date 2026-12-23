import { buttonMaterial } from './settings.js';
import { Enhancement, element } from './dom.js';
import { glyph, symbols } from './symbols.js';
import { glassFor } from './glass.js';

// Keep the author's actual button or link (including event listeners and forms).
// Dynamic captions may replace all its children, as in button.textContent="…".
export class GlassButton extends Enhancement {
  constructor(host, { styled = true, ...options } = {}) {
    super(host);
    if (styled) this.cls(host, 'lg-button');
    const old = glassFor(host);
    if (old) {
      this.glass = old;
      return;
    }
    // An author-supplied icon or caption always wins.
    const icon = host.dataset.lgIcon;
    if (Object.hasOwn(symbols, icon) && !host.firstElementChild && !host.textContent.trim()) {
      const mark = glyph(symbols[icon]);
      host.append(mark);
      this.undo.push(() => mark.remove());
    }
    this.label = host.querySelector(':scope > [data-glass-content]');
    if (!this.label) {
      this.label = element('span', 'lg-button-label');
      this.label.dataset.glassContent = '';
      this.label.append(...host.childNodes);
      host.append(this.label);
      this.undo.push(() => {
        if (this.label.parentNode === host) this.label.replaceWith(...this.label.childNodes);
      });
    }
    try {
      this.glass = this.ensureGlass(host, { ...buttonMaterial, ...options });
    } catch (error) {
      super.destroy();
      throw error;
    }
    this.light = host.querySelector(':scope > [data-glass-light]');
    this.observer = new MutationObserver(() => this.refresh());
    this.observer.observe(host, { childList: true });
  }
  refresh() {
    if (this.dead) return;
    const { host, glass, label, light } = this;
    if (label) {
      const before = [],
        after = [];
      let found = false;
      for (const node of host.childNodes) {
        if (node === label) {
          found = true;
          continue;
        }
        if (node === glass.root || node === light) continue;
        (found ? after : before).push(node);
      }
      if (!found) {
        label.replaceChildren(...before);
        host.prepend(label);
      } else if (before.length || after.length) {
        label.prepend(...before);
        label.append(...after);
      }
      if (!host.contains(glass.root)) host.append(glass.root);
      if (!host.contains(light)) host.append(light);
    }
    glass.refresh();
  }
  destroy() {
    this.observer?.disconnect();
    super.destroy();
  }
}
