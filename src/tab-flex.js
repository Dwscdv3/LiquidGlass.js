import { clamp } from './optics.js';
import { deformation, PressMotion, pullVector } from './motion.js';
import { mountInk } from './contact-light.js';
import { lightPosition, radial } from './contact-field.js';
import { selectorScale } from './droplet-optics.js';
import { disabled } from './dom.js';

// This capsule is clipped exactly once by the text and icon coverage.
// It moves through the source ink before refraction, without recolouring
// a bright photo, the track or a neighbouring label outside its boundary.
function colorInk(button, tabs, hdr) {
  const undo = mountInk(button, false, true, hdr);
  const plane = undo.plane;
  if (!plane) return { undo };
  const coat = document.createElement('span');
  const spot = document.createElement('span');
  coat.dataset.lgGlyph = spot.dataset.lgGlyph = '';
  coat.style.cssText = 'position:absolute;inset:0;background:currentColor;pointer-events:none';
  spot.style.cssText = 'position:absolute;left:50%;top:50%;pointer-events:none';
  spot.style.width = tabs.w + 'px';
  spot.style.height = tabs.h + 'px';
  if (hdr) {
    plane.style.setProperty('--lg-ink-lit', 'white');
    coat.style.mixBlendMode = 'multiply';
  } else plane.style.backgroundImage = 'none';
  coat.append(spot);
  plane.append(coat);
  return { undo, coat, spot };
}

// Outer plate and moving selector have independent dimensions. Moving along
// the rail selects a tab. A vertical drag or an end pull also flexes the plate.
export class TabFlex {
  constructor(tabs) {
    this.tabs = tabs;
    this.state = new PressMotion();
    this.pull = [0, 0];
    this.ink = [];
    this.effects = [];
  }
  resize(width, height) {
    if (this.ink.length) this.clearInk();
    this.size = { width, height };
    // In the three-tab recording the rail grows from 790 to 833 pixels.
    this.amount = 0.054 / (0.14 + (0.06 * Math.min(width, height)) / Math.max(width, height));
  }
  move(event) {
    const r = this.tabs.host.getBoundingClientRect();
    // While sliding between slots only the vertical part of the drag
    // pulls the rail. A stationary off-centre press leaves it level.
    const dy = event.clientY - this.tabs.startY;
    this.pull = pullVector(
      event.clientX - clamp(event.clientX, r.left, r.right),
      dy - clamp(dy, -3, 3),
      r.height
    );
  }
  step(held, dt) {
    if (this.tabs.pointer === undefined) this.pull = [0, 0];
    return this.state.step(held, dt, ...this.pull, this.size);
  }
  get matrix() {
    const { width, height } = this.size;
    return this.fitSearch(this.state.matrix(width, height, this.amount), this.state.pressure.x);
  }
  // Keep the centres of the outer arcs together at full lift, including
  // on a wide rail whose end travels less to avoid the Search accessory.
  heldWidth(height, span) {
    const { width: w, height: h } = this.size;
    const [a, , , d] = this.fitSearch(deformation(1, 0, 0, w, h, this.amount), 1);
    this.heldHeight = d * h;
    return height + Math.max(0, a * (w - span) - this.heldHeight);
  }
  fitSearch(m, pressure) {
    const { width, height } = this.size;
    if (!this.tabs.hasSearch) return m;
    // Keep the end cap's travel relative to the height of the adjacent
    // Search circle. A percentage of a very wide rail can engulf its icon.
    const normal = 4.25 * height;
    m[0] -= 0.054 * pressure * Math.max(0, 1 - normal / width);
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
  clearInk() {
    for (const { undo } of this.ink) undo();
    this.ink = [];
    this.inkIndex = undefined;
    this.tabs.host.removeAttribute('data-lg-lens-ink');
  }
  clear() {
    this.clearInk();
    for (const { animation } of this.effects) animation.cancel();
    this.effects = [];
    if (this.last) this.tabs.host.style.removeProperty('--lg-rail-transform');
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
    const [a, , , d, x, y] = tabs.segment ? [1, 0, 0, 1, 0, 0] : this.matrix;
    this.scaleY = d;
    const matrix = 'matrix(' + [a, 0, 0, d, x, y].join(',') + ')';
    const plate = tabs.underlay || tabs.plate?.root;
    const n = tabs.buttons.length;
    if (!tabs.segment && (matrix !== this.last || plate !== this.plate)) {
      this.plate = plate;
      if (plate) plate.style.transform = matrix;
      // The host remains the unmoving hit target. Its CSS backing and
      // contact field must follow exactly the same matrix as the glass.
      tabs.host.style.setProperty('--lg-rail-transform', matrix);
      this.last = matrix;
    }
    // The browser rasterises real type and SVG at the optical scale.
    tabs.buttons.forEach((button, i) => {
      const lane = (i + 0.5 - n / 2) * tabs.pitch * (tabs.rtl ? -1 : 1);
      const scale = selectorScale(a * (lane - relative), tabs.w, level, tabs.segment);
      const sx = a * scale,
        sy = d * scale;
      const tx = x + (a - 1) * lane;
      const transform = 'matrix(' + [sx, 0, 0, sy, tx, y].join(',') + ')';
      const current = this.effects[i];
      const laneX = a * lane + x;
      if (current?.transform === transform) {
        current.laneX = laneX;
        return;
      }
      const frame = { transform };
      if (current) {
        current.animation.effect.setKeyframes([frame, frame]);
        Object.assign(current, { transform, laneX, sx, sy });
      } else {
        const animation = button.animate([frame, frame], {
          duration: 1,
          fill: 'both',
          composite: 'add',
        });
        animation.pause();
        this.effects[i] = { animation, transform, laneX, sx, sy };
      }
    });
    return [a * relative + x, y];
  }
  syncInkColors() {
    // Use the page's actual selection rule, including per-item overrides.
    // Read the cascade only when the marked item changes, never per frame.
    const { host, buttons, marked } = this.tabs;
    const active = buttons[marked];
    const idle = buttons.find((b) => b !== active && !disabled(b));
    const selected = getComputedStyle(active).color;
    const normal = getComputedStyle(idle || host).color;
    this.ink.forEach(({ coat, spot }, index) => {
      if (!spot) return;
      coat.style.backgroundColor = index === marked ? normal : 'currentColor';
      spot.style.backgroundColor = selected;
    });
    this.inkIndex = marked;
  }
  paintInk(level, sx, sy, offset, dy) {
    const tabs = this.tabs;
    if ((!level && tabs.pointer === undefined) || tabs.contrast.matches || tabs.motion.matches) {
      if (this.ink.length) this.clearInk();
      return;
    }
    const hdr = !tabs.segment && tabs.media.matches && tabs.peak > 1;
    if (this.ink.length && this.hdr !== hdr) this.clearInk();
    if (!this.ink.length) {
      this.hdr = hdr;
      tabs.host.setAttribute('data-lg-lens-ink', '');
      this.ink = tabs.buttons.map((button) => colorInk(button, tabs, hdr));
      if (document.fonts?.status === 'loading') {
        // The gesture may outlive the font swap. Only refresh this grip,
        // never recreate ink after release, resize or destroy.
        const initial = this.ink;
        document.fonts.ready.then(() => {
          if (this.ink !== initial || tabs.dead) return;
          this.clearInk();
          tabs.paint();
        });
      }
    }
    if (this.inkIndex !== tabs.marked) this.syncInkColors();
    const gain = hdr
      ? clamp((Math.pow(1 + (tabs.peak - 1) * level, 1 / 2.4) - 1) / (Math.pow(8, 1 / 2.4) - 1), 0, 1)
      : 0;
    // The lens and the labels already have matrices in the same space.
    // Undo the label transform rather than synchronously laying out the
    // whole page on every pointer move. Folded bars also translate in CSS.
    const folding = tabs.bar && parseFloat(tabs.lens.style.translate);
    this.ink.forEach(({ undo, spot }, i) => {
      const plane = undo.plane;
      if (!plane) return;
      const label = this.effects[i];
      const ax = label?.sx ?? 1,
        ay = label?.sy ?? 1;
      const lane = (i + 0.5 - tabs.buttons.length / 2) * (tabs.rtl ? -1 : 1);
      let x = offset - (label?.laneX ?? lane * tabs.pitch);
      let y = dy;
      if (folding) {
        const [tx, ty] = tabs.buttons[i].style.translate.split(' ').map(parseFloat);
        x += folding - tx + lane * (tabs.pitch - tabs.slot);
        y -= ty || 0;
      }
      spot.style.transform =
        'translate(-50%, -50%) translate(' +
        x / ax +
        'px,' +
        y / ay +
        'px) scale(' +
        sx / ax +
        ',' +
        sy / ay +
        ')';
      spot.style.borderRadius = tabs.lens.style.borderRadius;
      if (tabs.segment) spot.style.opacity = clamp(1.5 * level, 0, 1);
      if (hdr) {
        const cx = parseFloat(plane.style.width) / 2 + x / ax;
        const cy = parseFloat(plane.style.height) / 2 + y / ay;
        plane.style.setProperty(
          '--lg-ink-field',
          radial(lightPosition(214, cx, cy, ax, ay), gain, true)
        );
      }
    });
  }
}
