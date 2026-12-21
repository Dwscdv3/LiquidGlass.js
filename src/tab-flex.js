import { clamp } from './optics.js';
import { PressMotion, pullVector } from './motion.js';
import { mountInk, localPosition } from './contact-light.js';
import { radial } from './contact-field.js';

// Outer plate and moving selector have independent dimensions. Moving along
// the rail selects a tab. Only pulling beyond it starts stretching the plate.
export class TabFlex {
  constructor(tabs) {
    this.tabs = tabs;
    this.state = new PressMotion();
    this.pull = [0, 0];
    this.ink = [];
    this.effects = [];
  }
  resize(width, height) {
    this.size = { width, height };
    // In the three-tab recording the rail grows from 790 to 833 pixels.
    this.amount = 0.054 / (0.14 + (0.06 * Math.min(width, height)) / Math.max(width, height));
  }
  move(event) {
    const r = this.tabs.host.getBoundingClientRect();
    this.pull = pullVector(
      event.clientX - clamp(event.clientX, r.left, r.right),
      event.clientY - clamp(event.clientY, r.top, r.bottom),
      r.height
    );
  }
  step(held, dt) {
    if (this.tabs.pointer === undefined) this.pull = [0, 0];
    return this.state.step(held, dt, ...this.pull, this.size);
  }
  get matrix() {
    const { width, height } = this.size;
    const m = this.state.matrix(width, height, this.amount);
    if (!this.tabs.hasSearch) return m;
    // Keep the end cap's travel relative to the height of the adjacent
    // Search circle. A percentage of a very wide rail can engulf its icon.
    const normal = 4.25 * height;
    m[0] -= 0.054 * this.state.pressure.x * Math.max(0, 1 - normal / width);
    const dir = this.tabs.rtl ? -1 : 1;
    const extra = ((m[0] - 1) * width) / 2 + dir * m[4] - 0.027 * normal;
    if (extra > 0) {
      // The contacting side gets stiffer. Leave the opposite edge and
      // the unimpeded motion away from Search alone.
      const softness = 0.02 * height;
      const correction = extra - softness * Math.log1p(extra / softness);
      m[0] -= correction / width;
      m[4] -= (dir * correction) / 2;
    }
    return m;
  }
  clear() {
    for (const { undo } of this.ink) undo();
    this.ink = [];
    this.marked = undefined;
    if (this.color) {
      this.tabs.backdrop.accent(null);
      this.tabs.host.removeAttribute('data-lg-lens-ink');
      this.color = null;
    }
    for (const effect of this.effects) effect.cancel();
    this.effects = [];
    this.last = '';
    if (this.plate) this.plate.style.transform = '';
    this.plate = null;
  }
  paint(level, relative) {
    const tabs = this.tabs;
    if (tabs.motion.matches || (!level && !this.state.all.some((s) => s.x || s.v))) {
      this.clear();
      return [relative, 0];
    }
    const [a, , , d, x, y] = this.matrix;
    const matrix = 'matrix(' + [a, 0, 0, d, x, y].join(',') + ')';
    const plate = tabs.underlay || tabs.plate?.root;
    const n = tabs.buttons.length;
    if (matrix !== this.last || plate !== this.plate) {
      this.plate = plate;
      if (plate) plate.style.transform = matrix;
      this.last = matrix;
      tabs.buttons.forEach((button, i) => {
        const lane = (i + 0.5 - n / 2) * tabs.pitch * (tabs.rtl ? -1 : 1);
        const frame = { transform: 'matrix(' + [a, 0, 0, d, x + (a - 1) * lane, y].join(',') + ')' };
        if (!this.effects[i]) {
          const effect = button.animate([frame, frame], { duration: 1, fill: 'both', composite: 'add' });
          effect.pause();
          this.effects[i] = effect;
        } else this.effects[i].effect.setKeyframes([frame, frame]);
      });
    }
    if (tabs.bar && !this.color && !tabs.contrast.matches) {
      const sample = (el) => {
        const c = el && getComputedStyle(el).color;
        return c?.startsWith('rgb') ? c.match(/[\d.]+/g)?.map(Number) : null;
      };
      const foreground = sample(tabs.buttons.find((_, i) => i !== tabs.marked));
      const selected = sample(tabs.buttons[tabs.marked]);
      if (
        selected &&
        foreground &&
        Math.min(...foreground.slice(0, 3)) > 166 &&
        Math.max(...selected.slice(0, 3)) - Math.min(...selected.slice(0, 3)) > 70
      ) {
        this.color = selected;
        tabs.backdrop.accent(selected);
        tabs.host.toggleAttribute('data-lg-lens-ink', true);
      }
    }
    // Extra light belongs to the actual type and icon silhouette. A white
    // wash on the moving lens would grey out the dark, folded rail edges.
    if (tabs.bar && tabs.media.matches && tabs.peak > 1 && !tabs.contrast.matches) {
      if (!this.ink.length) {
        this.ink = tabs.buttons
          .filter((b) => !b.querySelector('img,canvas,video,input'))
          .flatMap((b) => [b, ...b.querySelectorAll(':scope > span:not([data-lg-glyph])')])
          .map((el) => ({ el, undo: mountInk(el, false, true) }));
      }
      if (this.marked !== tabs.marked) {
        this.marked = tabs.marked;
        for (const { el } of this.ink) el.style.setProperty('--lg-ink-lit', getComputedStyle(el).color);
      }
      const opacity = clamp(
        (Math.pow(1 + (tabs.peak - 1) * level, 0.41667) - 1) / (Math.pow(8, 0.41667) - 1),
        0,
        1
      );
      // Share the travelling lens's centre with the ink. Do not light
      // the remote end of a desktop-width bar while touching the first tab.
      const b = tabs.host.getBoundingClientRect();
      const field = {
        cx: b.left + b.width / 2 + a * relative + x,
        cy: b.top + b.height / 2 + y,
        r: 214,
      };
      const spots = this.ink.map(({ undo }) => undo.plane && localPosition(field, undo.plane));
      this.ink.forEach(({ el }, i) => {
        if (spots[i]) el.style.setProperty('--lg-ink-field', radial(spots[i], opacity, true));
      });
    } else if (this.ink.length) {
      for (const { undo } of this.ink) undo();
      this.ink = [];
      this.marked = undefined;
    }
    return [a * relative + x, y];
  }
}
