import { scaleOf, rimMetrics } from './metrics.js';
import { bindMotion } from './motion.js';
import { makeMaps, clamp, mapDensity, mapLength } from './optics.js';
import { autoLens, makeBackdrop, observeBlur, usesSvgFilter } from './backdrop.js';
import { clearWash, defaults, settings } from './settings.js';
import { gpuShine } from './shine.js';
import { white4x } from './white.js';
import { watchTheme } from './theme.js';
import { applyContour, cssContour, radiusOf } from './contour.js';
import { watchBackdrop } from './adaptation.js';

export { defaults };
const mounted = new WeakMap();
export const glassFor = (host) => mounted.get(host);
let avif;
function avifSupported() {
  if (!avif) {
    const i = new Image();
    i.src = white4x;
    avif = i.decode().then(
      () => true,
      () => false
    );
  }
  return avif;
}
// During a menu handoff the cast follows the source lens. Opacity on its
// ancestor would instead flatten the live backdrop in Chromium.
const cast = (color) =>
  'color-mix(in srgb,' + color + ' calc(100% * var(--lg-material-share,1)),transparent)';
function layer(parent, tag = 'span') {
  const el = document.createElement(tag);
  el.style.cssText =
    'display:block;position:absolute;inset:0;width:100%;height:100%;pointer-events:none;border-radius:inherit;';
  parent.append(el);
  el.style.cornerShape = 'inherit';
  return el;
}

// Fade individual optical planes. A fractional opacity on their common
// parent would make it a new backdrop root and cut off SVG refraction.
export function materialFade(glass) {
  const { root, backdrop, external, tint, rim, glow, feedback } = glass;
  return (level) => {
    const alpha = level === 1 ? '' : String(level);
    root.style.setProperty('--lg-material-share', alpha);
    backdrop.pane.style.opacity = external.style.opacity = alpha;
    if (glass.canvas) glass.canvas.style.opacity = alpha;
    // Preserve authored tint opacity and the independently animated crest.
    const filter = alpha ? 'opacity(' + alpha + ')' : '';
    tint.style.filter = rim.style.filter = glow.style.filter = feedback.light.style.filter = filter;
    if (glass.crest) glass.crest.style.filter = filter;
  };
}

export class LiquidGlass {
  constructor(host, options = {}) {
    if (!(host instanceof HTMLElement) || host.matches('img,input,textarea,select,video,canvas,iframe'))
      throw TypeError('Use an HTML container or a button');
    if (mounted.has(host)) throw Error('This element already has LiquidGlass');
    this.options = settings(defaults, options);
    this.host = host;
    this.undo = [];
    this.hadStyle = host.hasAttribute('style');
    this.events = new AbortController();
    this.state = { lens: 'css', light: 'sdr', hdr: false, reason: '' };
    this.focus = [0.5, 0.5, 0];
    const { signal } = this.events;
    const style = getComputedStyle(host);
    const set = (prop, value) => {
      const old = host.style[prop];
      host.style[prop] = value;
      this.undo.push(() => {
        if (host.style[prop] === value) host.style[prop] = old;
      });
    };
    if (style.position === 'static') set('position', 'relative');
    if (style.display === 'inline') set('display', 'inline-block');
    if (style.zIndex === 'auto') set('zIndex', '0');
    mounted.set(host, this);
    const root = (this.root = layer(host));
    root.setAttribute('aria-hidden', 'true');
    root.dataset.liquidGlass = '';
    root.toggleAttribute('data-glass-interactive', this.options.interactive);
    root.style.zIndex = '-1';
    this.backdrop = makeBackdrop(root);
    this.backdrop.pane.dataset.glassPane = '';
    this.external = layer(root);
    this.external.style.overflow = 'hidden';
    this.tint = layer(root);
    this.tint.dataset.glassTint = '';
    this.rim = layer(root);
    this.rim.dataset.glassRim = '';
    this.rim.style.backgroundColor = 'white';
    this.source = layer(this.rim);
    this.glow = layer(root);

    this.glow.style.opacity = 0;
    this.media = matchMedia('(dynamic-range: high)');
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.media.addEventListener('change', () => this.syncLight(), { signal });
    this.feedback = bindMotion(this, mounted);
    this.syncTheme = watchTheme(
      host,
      () => this.options.theme,
      signal,
      (theme) => {
        this.state.theme = theme;
        if (this.size) this.refresh();
        else this.paintTint();
        this.notify();
      }
    );
    // A fractional offset can change the painted width by a pixel without
    // changing clientWidth. Observe the painted box before any press transform.
    const painted = 'devicePixelContentBoxSize' in ResizeObserverEntry.prototype;
    this.observer = new ResizeObserver((entries) => {
      this.sampling?.record(entries);
      // The blur probe can resize independently of the glass. Only the
      // root's device box may change the SVG sampling extent.
      const box = entries.find((e) => e.target === root);
      // Crossing a blur boundary need not change the raster. On a probe-only
      // notification avoid rerunning adaptation, lighting and press feedback.
      if (!box) {
        if (!this.sampleBlur || !this.size) return;
        const [w, h] = this.size;
        const next = this.sampleDensity(w, h);
        if (
          mapLength(w, next) === mapLength(w, this.vectorScale) &&
          mapLength(h, next) === mapLength(h, this.vectorScale)
        )
          return;
      }
      const device = box?.devicePixelContentBoxSize?.[0];
      if (device) {
        const { inlineSize, blockSize } = device;
        const vertical = getComputedStyle(root).writingMode !== 'horizontal-tb';
        const dpr = devicePixelRatio;
        this.painted = {
          dpr,
          width: (vertical ? blockSize : inlineSize) / dpr,
          height: (vertical ? inlineSize : blockSize) / dpr,
        };
      }
      this.refresh();
    });
    this.observer.observe(root, painted ? { box: 'device-pixel-content-box' } : undefined);
    window.addEventListener('resize', () => this.refresh(), { signal });
    // A failed first raster leaves no instance for the caller to destroy.
    // Release the theme subscription, window listeners and mount as well
    // as the DOM nodes, including when a loading surface is temporary.
    try {
      this.syncAdaptation();
      this.refresh();
      this.syncLight();
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  set(options) {
    if (this.dead) throw Error('Glass has been destroyed');
    const old = this.options;
    this.options = settings(old, options);
    this.root.toggleAttribute('data-glass-interactive', this.options.interactive);
    this.syncTheme();
    this.syncAdaptation();
    if (!this.options.interactive) this.feedback.reset();
    this.refresh();
    if (this.options.light !== old.light) this.syncLight();
    return this;
  }

  notify() {
    const key = JSON.stringify(this.state);
    if (key === this.lastState) return;
    this.lastState = key;
    this.host.dispatchEvent(new CustomEvent('glasschange', { detail: { ...this.state } }));
  }

  syncAdaptation() {
    const { adaptive, variant } = this.options;
    if (adaptive && variant === 'regular') {
      if (this.environment) return;
      const { host } = this;
      const old = host.getAttribute('data-lg-contrast');
      this.restoreTone = () =>
        old === null
          ? host.removeAttribute('data-lg-contrast')
          : host.setAttribute('data-lg-contrast', old);
      this.environment = watchBackdrop(
        host,
        () => this.state.theme,
        ({ tone, busy }) => {
          this.state.appearance = tone;
          this.state.busy = busy;
          host.setAttribute('data-lg-contrast', tone);
          if (this.size && this.dark !== (tone === 'dark')) this.refresh();
          else this.paintTint();
          this.notify();
        }
      );
    } else if (this.environment) {
      this.environment.dispose();
      this.environment = null;
      this.restoreTone();
      this.restoreTone = null;
      delete this.state.appearance;
      delete this.state.busy;
    }
  }

  async syncLight() {
    const token = (this.lightToken = {});
    const active = () => !this.dead && this.lightToken === token;
    const hdr = this.media.matches;
    const css = CSS.supports('color', 'color(rec2100-linear 2 2 2)');
    let light = this.options.light,
      reason = '';
    // CSS.supports(rec2100-linear) can succeed while Chrome composites
    // the result into an SDR surface. Prefer the tested HDR image path.
    if (light === 'auto') light = !hdr ? 'sdr' : 'avif';
    if (light === 'css' && !css) {
      reason = '浏览器不支持 CSS HDR 颜色';
      light = 'sdr';
    }
    if (light === 'avif' && !(await avifSupported())) {
      if (this.options.light === 'auto' && navigator.gpu) light = 'gpu';
      else {
        reason = '无法解码 HDR AVIF';
        light = 'sdr';
      }
    }
    if (!active()) return;
    this.gpu?.dispose();
    this.gpu = null;
    this.canvas?.remove();
    this.canvas = null;
    this.paintRim();
    if (light === 'gpu') {
      const c = document.createElement('canvas');
      try {
        const gpu = await gpuShine(c, () => {
          if (!active()) return;
          gpu.dispose();
          c.remove();
          this.gpu = null;
          this.state = { ...this.state, light: 'sdr', reason: 'WebGPU 设备已断开' };
          this.paintLight();
          this.notify();
        });
        if (!active()) {
          gpu.dispose();
          return;
        }
        c.style.cssText =
          'position:absolute;inset:0;width:100%;height:100%;border-radius:inherit;pointer-events:none;';
        this.root.append(c);
        c.style.cornerShape = 'inherit';
        this.gpu = gpu;
        this.canvas = c;
      } catch (e) {
        if (!active()) return;
        light = 'sdr';
        reason = e.message;
      }
    }
    this.state = { ...this.state, hdr, light, reason };
    this.paintLight();
    if (this.focus[2]) this.feedback.paint();
    this.notify();
  }

  drawGPU() {
    if (!this.gpu || !this.size) return;
    const [x, y, power] = this.focus;
    this.gpu.paint(
      ...this.size,
      this.options.shine,
      x,
      y,
      this.options.peak,
      power,
      this.contour.power,
      this.dark,
      this.rimStyle
    );
  }

  // Keep the ambient rim independent of the light face and contact flash.
  // Explicit HDR lab sources retain their own rim.
  get neutralRim() {
    return this.dark || this.options.light === 'auto' || this.options.light === 'sdr';
  }

  paintRim() {
    // Match the neutral highlight through the optional foreground tint.
    // Primary fills and explicit GPU lighting keep their own top layer.
    const grouped =
      this.maps &&
      this.dark &&
      this.state.lens === 'svg' &&
      !this.gpu &&
      !this.host.hasAttribute('data-primary');
    const tint = this.options.variant === 'regular' ? (this.state.busy ? 166 : 97) / 255 : 0;
    this.backdrop.rim(grouped ? this.maps.mask : null, this.options.shine / (1 - tint));
    this.rim.style.display = grouped || this.gpu ? 'none' : 'block';
  }

  paintLight() {
    const { peak, shine } = this.options;
    const light = this.neutralRim ? 'sdr' : this.state.light;
    const lift =
      this.state.theme === 'light' &&
      !this.dark &&
      this.options.light === 'auto' &&
      peak > 1 &&
      shine > 0 &&
      this.state.hdr &&
      this.state.light === 'avif' &&
      !this.host.hasAttribute('data-primary');
    if (lift && !this.faceLight) {
      // 7.7% of the 4x AVIF measures +15% above CSS white in Chromium.
      // Keep it in the tint so joined controls and menu handoffs hide or
      // fade it exactly once, below the neutral rim, the lamp and the ink.
      const face = (this.faceLight = layer(this.tint));
      face.dataset.glassFaceLight = '';
      face.style.background = 'url("' + white4x + '") center/cover';
      face.style.opacity = 'var(--lg-hdr-face-opacity, 0.077)';
    } else if (!lift && this.faceLight) {
      this.faceLight.remove();
      this.faceLight = null;
    }
    this.paintRim();
    this.rim.style.opacity = Math.min(1, shine);
    this.source.style.background =
      light === 'css'
        ? 'color(rec2100-linear ' + [peak, peak, peak].join(' ') + ')'
        : light === 'avif'
          ? 'url("' + white4x + '") center/cover'
          : 'white';
    this.source.style.opacity = light === 'avif' ? (peak - 1) / 3 : 1;
    this.drawGPU();
  }

  paintTint() {
    const dark = (this.state.appearance ?? this.state.theme) === 'dark';
    const regular = this.options.variant === 'regular';
    const busy = regular && this.state.busy;
    const soft = !dark && this.state.theme === 'light' && !busy;
    const undercoat = this.state.lens === 'css' ? '#36363675' : 'transparent';
    this.paintRim();
    // The neutral crest already supplies the top reflection. Adding a
    // second white inset to light glass also amplified the contact peak.
    this.tint.style.backgroundImage = dark
      ? 'none'
      : this.neutralRim
        ? clearWash
        : 'linear-gradient(125deg,#fff3,#ffffff09 48%,#ffffff20)';
    this.tint.style.backgroundColor = dark
      ? regular
        ? busy
          ? '#161616a6'
          : '#19191961'
        : undercoat
      : regular
        ? busy
          ? '#f9faff97'
          : '#ffffff51'
        : 'transparent';
    this.tint.style.boxShadow = soft
      ? 'inset 0 -1px 1.5px rgb(24 27 43/.018)'
      : dark
        ? 'none'
        : this.neutralRim
          ? 'inset 0 -1px 2px #1214311a,inset 0 0 1px 1px #1214310e'
          : 'inset 0 1px 2px #fff5,inset 0 -1px 3px #12143126,inset 0 0 10px #ffffff30,inset 0 0 1px 1px #1214311a';
    // A tight second shadow beside the dark rim reads as a bevel, especially
    // between adjacent header buttons. Keep the broad cast tied to the lens.
    if (dark && !busy && this.host.matches('.lg-sheet-header .lg-button[data-lg-icon]')) {
      this.root.style.boxShadow = '0 8px 40px -4px ' + cast('rgb(0 0 0/.28)');
      return;
    }
    this.root.style.boxShadow = soft
      ? '0 6px 21px ' +
        cast(this.host.matches('.lg-tabs, .lg-tab-plate') ? 'rgb(10 15 33/.09)' : 'rgb(10 15 33/.10)')
      : busy
        ? dark
          ? `0 9px 26px -5px ${cast('#000a')},0 2px 6px ${cast('#0004')}`
          : `0 9px 28px -6px ${cast('#11193868')},0 2px 7px ${cast('#0c14312b')}`
        : dark
          ? `0 9px 28px -7px ${cast('#0008')},0 2px 5px ${cast('#0002')}`
          : `0 9px 28px -7px ${cast('#0c0e2f47')},0 2px 5px ${cast('#0c0e2f14')}`;
  }

  sampleDensity(w, h) {
    const max = mapDensity(w, h, devicePixelRatio, this.neutralRim);
    if (!this.sampleBlur || this.minimumDensity >= max) return max;
    return Math.min(max, Math.max(this.minimumDensity, this.sampling.limit()));
  }

  refresh() {
    if (this.dead) return;
    this.environment?.refresh();
    const { lens, refraction, bezel, blur, saturation } = this.options;
    const active = lens === 'auto' ? autoLens() : lens;
    this.dark = (this.state.appearance ?? this.state.theme) === 'dark';
    // Park the probe at a constant width while the SVG lens is inactive.
    // Restoring its expression picks up any CSS changes made in the meantime.
    const sampleBlur = usesSvgFilter(active, refraction, this.dark) ? blur : 0;
    if (this.sampleBlur !== sampleBlur) {
      this.sampleBlur = sampleBlur;
      if (this.sampling) this.sampling.set(sampleBlur);
      else if (sampleBlur) this.sampling = observeBlur(this.backdrop.pane, this.observer, sampleBlur);
    }
    const w = this.root.clientWidth,
      h = this.root.clientHeight;
    if (!w || !h) return;
    // Preserve sharp lenses and small controls. Keep at least 80² texels
    // and ten samples across the bevel. Read the probe before style writes.
    const width = clamp(bezel, 1, Math.min(w, h) / 2);
    this.minimumDensity = Math.max(10 / width, Math.sqrt(6400 / (w * h)));
    const vectorScale = this.sampleDensity(w, h);
    const scale = scaleOf(this.host);
    this.contour = cssContour(w, h, radiusOf(this.host, w, h), this.options.cornerSmoothing);
    const { span: r, power } = this.contour;
    applyContour(this.root, this.contour);
    applyContour(this.feedback.light, this.contour);
    this.size = [w, h, r];
    const key = [w, h, r, width, power, devicePixelRatio, this.neutralRim, scale, vectorScale].join('/');
    if (this.mapKey !== key) {
      const rimStyle = rimMetrics(scale);
      this.maps = makeMaps(w, h, r, width, devicePixelRatio, false, power, false, {
        neutralRim: this.neutralRim,
        vectorScale,
        ...rimStyle,
      });
      // Only installed maps can satisfy a later blur probe or refresh.
      this.rimStyle = rimStyle;
      this.vectorScale = vectorScale;
      this.mapKey = key;
      this.rim.style.maskImage = 'url("' + this.maps.mask + '")';
      this.rim.style.maskSize = '100% 100%';
    }
    this.state.lens = active;
    // Size both the filter's sampling plane and its feImages to the same
    // raster. Keep hit testing, refraction strength and the face in CSS px.
    const pixels = this.painted;
    const snap =
      this.state.lens === 'svg' &&
      pixels?.dpr === devicePixelRatio &&
      Math.abs(pixels.width - w) <= 0.5 + 1 / pixels.dpr &&
      Math.abs(pixels.height - h) <= 0.5 + 1 / pixels.dpr;
    const pane = this.backdrop.pane.style;
    pane.width = snap ? pixels.width + 'px' : '';
    pane.height = snap ? pixels.height + 'px' : '';
    this.backdrop(
      this.state.lens,
      this.maps.vector,
      refraction,
      this.state.lens === 'external' ? 0 : blur,
      this.state.lens === 'external' ? 1 : saturation,
      snap ? pixels.width : w,
      snap ? pixels.height : h,
      this.dark
    );
    this.paintTint();
    this.paintLight();
    if (this.focus[2]) this.feedback.paint();
    this.notify();
  }

  destroy() {
    if (this.dead) return;
    this.dead = true;
    this.observer.disconnect();
    this.events.abort();
    this.environment?.dispose();
    this.restoreTone?.();
    this.feedback.dispose();
    this.gpu?.dispose();
    this.root.remove();
    this.undo.forEach((fn) => fn());
    if (!this.hadStyle && !this.host.style.length && this.host.hasAttribute('style'))
      this.host.removeAttribute('style');
    mounted.delete(this.host);
  }
}
