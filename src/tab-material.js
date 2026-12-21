// In a tab bar the contact patch is only a few pixels wide. Keep the two
// full backdrop filters alive and join just their facing caps. The two
// concave arcs touch both circles tangentially. No extra specular stroke
// crosses the join. Coordinates below run from the rail toward Search.
export function tabNeck(width, unit, [sx, , , sy, tx, ty], rtl = false) {
  const dir = rtl ? -1 : 1;
  const a = 32 * unit * sy,
    b = 32 * unit;
  const left = (width * (1 + sx)) / 2 + tx * dir - a;
  const right = width + 8 * unit + b;
  const span = Math.hypot(right - left, ty);
  const radius = 1.42 * unit;
  if (span >= a + b + 2 * radius || span <= Math.abs(a - b)) return null;
  const along = (span ** 2 + (a - b) * (a + b + 2 * radius)) / (2 * span);
  const rise = Math.sqrt(Math.max(0, (a + radius) ** 2 - along ** 2));
  const half = rise - radius;
  if (half <= 0) return null;
  const x0 = (along * a) / (a + radius),
    y0 = (rise * a) / (a + radius);
  const x1 = span - ((span - along) * b) / (b + radius),
    y1 = (rise * b) / (b + radius);
  const pad = 2.5 * unit,
    w = x1 - x0 + 2 * pad;
  const h = Math.max(y0, y1);
  const origin = x0 - pad,
    cos = (right - left) / span,
    sin = -ty / span;
  const arc = `A${radius} ${radius} 0 0 0 `;
  return {
    half,
    w,
    h,
    matrix: [
      dir * cos,
      sin,
      -dir * sin,
      cos,
      rtl ? width - left - origin * cos : left + origin * cos,
      ty + origin * sin,
    ],
    path: `M0 ${h - y0} H${pad} ${arc}${w - pad} ${h - y1} H${w} V${h + y1} H${w - pad} ${arc}${pad} ${h + y0} H0 Z`,
  };
}

export class TabMaterial {
  constructor(bar, glass) {
    this.bar = bar;
    this.glass = glass;
    if (bar.field) {
      const neck = document.createElement('span');
      neck.className = 'lg-tab-neck';
      neck.setAttribute('aria-hidden', 'true');
      neck.hidden = true;
      bar.rail.append(neck);
      this.neck = neck;
      bar.undo.push(() => neck.remove());
    }
  }
  clear() {
    if (this.neck) this.neck.hidden = true;
    this.bar.plate.style.removeProperty('--lg-rail-light');
    this.bar.plate.style.removeProperty('--lg-rail-x');
    this.pose = null;
  }
  paint(center, level) {
    const { tabs, unit, railWidth, plate } = this.bar;
    if (
      !level ||
      tabs.contrast.matches ||
      tabs.motion.matches ||
      !unit ||
      this.bar.fold.x > 0.008 ||
      this.bar.searchLevel.x > 0.008
    ) {
      if (this.pose) this.clear();
      return;
    }
    const m = tabs.flex.matrix;
    const key = [...m, level, railWidth, unit, this.bar.rtl, this.glass.dark].join('/');
    // Store the light on the material, beneath both the labels and the
    // moving lens. Its radius is independent of the page and rail widths.
    const local = (center - railWidth / 2 - m[4]) / m[0] + railWidth / 2;
    plate.style.setProperty('--lg-rail-x', local + 'px');
    plate.style.setProperty('--lg-rail-light', String(level * (this.glass.dark ? 1 : 1.65)));
    if (this.pose === key) return;
    this.pose = key;
    const n = this.neck;
    if (!n) return;
    const shape = tabNeck(railWidth, unit, m, this.bar.rtl);
    n.hidden = !shape;
    if (!shape) return;
    n.style.width = shape.w + 'px';
    n.style.height = 2 * shape.h + 'px';
    n.style.marginTop = -shape.h + 'px';
    n.style.transform = 'matrix(' + shape.matrix.join(',') + ')';
    n.style.clipPath = 'path("' + shape.path + '")';
    n.dataset.tone = this.glass.dark ? 'dark' : 'light';
  }
}
