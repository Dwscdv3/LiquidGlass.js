import { clearWash } from './settings.js';
import { rimMetrics } from './metrics.js';
import { autoLens, makeBackdrop } from './backdrop.js';
import { clamp } from './optics.js';
import { watchTheme } from './theme.js';
import { paintFusion, fusionField, fusionContour, join } from './fusion.js';

export function fusionImages(
  width,
  height,
  shapes,
  spacing,
  bezel,
  smoothing,
  dark = false,
  moving = false,
  unit = 1
) {
  // Keep small dark lenses on the same device grid as a single button.
  // Even a 3x -> 2x change desaturates the narrow rim at hand-off.
  const scale = Math.min(
    devicePixelRatio,
    dark ? 3 : 1.5,
    Math.sqrt((moving && !dark ? 38400 : 80000) / (width * height)),
    2048 / width,
    2048 / height
  );
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width * scale));
  c.height = Math.max(1, Math.round(height * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const create = () => ctx.createImageData(c.width, c.height);
  const coverage = create(),
    reflection = create(),
    displacement = create();
  paintFusion(
    coverage.data,
    reflection.data,
    displacement.data,
    c.width,
    c.height,
    width,
    height,
    scale,
    shapes,
    spacing,
    bezel,
    smoothing,
    true, // use the measured neutral crest in both themes
    moving,
    rimMetrics(unit)
  );
  function url(image) {
    ctx.putImageData(image, 0, 0);
    return c.toDataURL();
  }
  return { coverage: url(coverage), mask: url(reflection), vector: url(displacement) };
}

// Keep the crest inside the backdrop filter for both fused controls and
// toolbars. Light glass and non-SVG fallbacks use the same mask on white.
export function fusionRim(back, foreground, lens, dark, mask) {
  const shared = dark && lens === 'svg';
  back.rim(shared ? mask : null, 1);
  foreground.style.background = 'white';
  foreground.style.display = shared ? 'none' : 'block';
  if (!shared) foreground.style.maskImage = 'url("' + mask + '")';
}

// Layout and the existing-control adapter share a single compositor, HDR
// source and theme subscription. Each run has an independent geometry cache.
export class GroupBase {
  constructor(
    host,
    {
      spacing = 20,
      refraction = 20,
      bezel = 14,
      blur = 2,
      peak = 2.4,
      saturation = 1.16,
      theme = 'inherit',
      cornerSmoothing = 0.55,
    } = {}
  ) {
    this.host = host;
    for (const n of [spacing, refraction, bezel, blur, saturation, peak, cornerSmoothing])
      if (!Number.isFinite(n)) throw TypeError('Invalid group parameter');
    this.smoothing = CSS.supports('corner-shape', 'superellipse(1.5)')
      ? clamp(cornerSmoothing, 0, 1)
      : 0;
    this.spacing = clamp(spacing, 0, 80);
    this.bezelWidth = clamp(bezel, 1, 80);
    this.refraction = clamp(refraction, 0, 96);
    this.blur = clamp(blur, 0, 64);
    this.peak = clamp(peak, 1, 4);
    this.saturation = clamp(saturation, 0, 4);
    const ctrl = (this.events = new AbortController()),
      { signal } = ctrl;
    this.undo = [];
    const authoredStyle = host.hasAttribute('style');
    this.undo.push(() => {
      if (!authoredStyle && !host.style.length && host.hasAttribute('style'))
        host.removeAttribute('style');
    });
    const set = (el, k, v) => {
      const prior = el.style[k];
      el.style[k] = v;
      this.undo.push(() => {
        if (el.style[k] === v) el.style[k] = prior;
      });
    };
    if (getComputedStyle(host).position === 'static') set(host, 'position', 'relative');
    if (getComputedStyle(host).zIndex === 'auto') set(host, 'zIndex', '0');
    this.media = matchMedia('(dynamic-range: high)');
    this.media.addEventListener('change', () => this.refresh(), { signal });
    watchTheme(host, theme, signal, (value) => {
      this.dark = value === 'dark';
      if (this.root) this.refresh();
    });
  }
  teardown() {
    this.dead = true;
    this.events.abort();
    this.observer.disconnect();
    this.children.disconnect();
    this.root.remove();
    this.undo.reverse().forEach((fn) => fn());
  }
}

export class FusionSurface {
  constructor(host, linked = false) {
    this.maps = new Map();
    this.cachedSize = 0;
    const layer = (parent) => {
      const e = document.createElement('span');
      e.style.cssText =
        'position:absolute;inset:0;display:block;pointer-events:none;mask-size:100% 100%';
      e.setAttribute('aria-hidden', 'true');
      parent.append(e);
      return e;
    };
    const root = (this.root = layer(host));
    if (linked) root.dataset.glassFusion = '';
    else root.dataset.glassGroup = '';
    root.style.zIndex = '-1';
    // Match a standalone control. The shared tint must sit beneath
    // the reflection, otherwise joining darkens even the untouched rim.
    if (linked) this.fill = layer(root);
    this.backdrop = makeBackdrop(root);
    this.backdrop.pane.style.maskSize = '100% 100%';
    // Paint the ambient shadow *after* sampling the page. Subtract the
    // whole fused silhouette, including the bridge, from the blurred cast.
    this.outside = layer(root);
    // Let the painted blur extend past the group without adding a wider
    // element to (and potentially scrolling) an ordinary page.
    this.outside.style.maskClip = 'no-clip, border-box';
    this.outside.style.maskSize = 'calc(100% + 64px) calc(100% + 64px), 100% 100%';
    this.outside.style.maskRepeat = 'no-repeat';
    this.outside.style.maskPosition = 'center';
    this.outside.style.maskComposite = 'exclude';
    const shadow = layer(this.outside);
    shadow.style.filter = 'blur(11px)';
    shadow.style.transform = 'translateY(6px)';
    this.shadow = layer(shadow);
    this.rim = layer(root);
    this.linked = linked;
  }
  render(w, h, shapes, unit, group, moving = false) {
    this.width = w;
    this.height = h;
    const { dark, spacing, refraction, blur, smoothing, bezelWidth } = group;
    if (this.dark !== dark) {
      this.dark = dark;
      this.shadow.style.background = dark ? 'rgba(0,0,0,.34)' : 'rgba(16,19,33,.0792)';
      const fill = dark ? (autoLens() === 'svg' ? 'transparent' : '#36363675') : clearWash;
      if (this.fill) this.fill.style.background = 'var(--lg-fusion-fill,' + fill + ')';
      else this.backdrop.pane.style.background = fill;
    }
    const key = JSON.stringify([w, h, unit, devicePixelRatio, this.dark, spacing, moving, shapes]);
    if (this.key === key) return;
    this.key = key;
    let maps = this.maps.get(key);
    if (maps) this.maps.delete(key);
    else {
      maps = fusionImages(w, h, shapes, spacing, bezelWidth, smoothing, this.dark, moving, unit);
      maps.cost = maps.coverage.length + maps.mask.length + maps.vector.length;
      this.cachedSize += maps.cost;
    }
    this.maps.set(key, maps);
    while (this.maps.size > 32 || this.cachedSize > 2000000) {
      const [oldest, entry] = this.maps.entries().next().value;
      this.cachedSize -= entry.cost;
      this.maps.delete(oldest);
    }
    const { coverage, mask, vector } = maps;
    const lens = autoLens();
    this.backdrop(lens, vector, refraction, blur, group.saturation, w, h, this.dark, coverage);
    this.shadow.style.maskImage = this.backdrop.pane.style.maskImage = 'url("' + coverage + '")';
    if (this.fill) this.fill.style.maskImage = this.shadow.style.maskImage;
    this.outside.style.maskImage = 'linear-gradient(#000 0 0),url("' + coverage + '")';
    fusionRim(this.backdrop, this.rim, lens, this.dark, mask);
  }
  fade(level) {
    const alpha = level === 1 ? '' : String(level);
    this.backdrop.pane.style.opacity = this.rim.style.opacity = this.outside.style.opacity = alpha;
    if (this.fill) this.fill.style.opacity = alpha;
  }
  // Match the shared coverage in a member's own (pre-transform) space.
  // The luminance channel gates just the specular line at the neck.
  clipCrest(crest, { x, y, w, h, matrix }) {
    if (!crest || crest.style.display === 'none') return;
    const [sx, , , sy, tx, ty] = matrix ?? [1, 0, 0, 1, 0, 0];
    const left = x + ((1 - sx) * w) / 2 + tx;
    const top = y + ((1 - sy) * h) / 2 + ty;
    const style = crest.style;
    style.maskImage = 'var(--lg-crest),' + this.shadow.style.maskImage;
    style.maskSize = '100% 100%, ' + this.width / sx + 'px ' + this.height / sy + 'px';
    style.maskPosition = '0 0, ' + -left / sx + 'px ' + -top / sy + 'px';
    style.maskMode = 'alpha, luminance';
    style.maskComposite = 'intersect';
  }
  destroy() {
    this.maps.clear();
    this.root.remove();
  }
}

// A shared neck has no command. Stretch its nearest lobe without
// manufacturing a click or changing any neighbouring hit rectangle.
export function hitLobe(shapes, x, y, group) {
  let combined,
    nearest = -Infinity,
    target;
  for (const [item, shape] of shapes) {
    const f = fusionField(fusionContour(shape, group.smoothing), x, y);
    combined = combined ? join(combined, f, group.spacing) : f;
    if (f.d > nearest) {
      nearest = f.d;
      target = item;
    }
  }
  if (combined?.d >= 0) return target;
}
