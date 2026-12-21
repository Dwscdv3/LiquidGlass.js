// Only regular glass adapts. The browser never exposes a backdrop texture
// to JS. Infer the local appearance from real DOM layers, explicit hints,
// or a small same-origin image the author has opted into sampling.
const luma = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const images = new WeakMap();
const probes = new Set();
const pending = new Set();
let frame, events, observer;

function imageLuma(node, style, x, y) {
  const img = node instanceof HTMLImageElement;
  if (!img && !(node instanceof HTMLCanvasElement)) return;
  const w = img ? node.naturalWidth : node.width,
    h = img ? node.naturalHeight : node.height;
  if (!w || !h || (img && !node.complete)) return;
  const src = img ? node.currentSrc : '';
  if (src && !src.startsWith('data:') && new URL(src, location.href).origin !== location.origin) return;
  const key = [src, w, h, node.dataset.lgSample].join('|');
  let record = images.get(node);
  if (!record || record.key !== key) {
    record = { key };
    images.set(node, record);
    try {
      const small = document.createElement('canvas');
      small.width = small.height = 16;
      const ctx = small.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(node, 0, 0, 16, 16);
      const data = ctx.getImageData(0, 0, 16, 16).data;
      const values = new Float32Array(256);
      for (let i = 0; i < values.length; i++) {
        const p = 4 * i;
        values[i] = data[p + 3] >= 192 ? luma(data[p], data[p + 1], data[p + 2]) : -1;
      }
      record.values = values;
    } catch {
      /* A tainted or detached canvas falls back to its CSS backdrop. */
    }
  }
  if (!record.values) return;
  const rect = node.getBoundingClientRect();
  let dw = rect.width,
    dh = rect.height;
  if (style.objectFit === 'cover' || style.objectFit === 'contain') {
    const scale = (style.objectFit === 'cover' ? Math.max : Math.min)(dw / w, dh / h);
    dw = w * scale;
    dh = h * scale;
  }
  const [px, py] = style.objectPosition
    .split(' ')
    .map((v) => (v.endsWith('%') ? parseFloat(v) / 100 : 0.5));
  const ix = Math.floor((16 * (x - rect.x - (rect.width - dw) * px)) / dw);
  const iy = Math.floor((16 * (y - rect.y - (rect.height - dh) * py)) / dh);
  if (ix >= 0 && ix < 16 && iy >= 0 && iy < 16) {
    const value = record.values[iy * 16 + ix];
    if (value >= 0) return value;
  }
}

function sampleAt(root, exclude, x, y, styles) {
  let sum = 0,
    weight = 0,
    busy = false;
  for (const el of root.elementsFromPoint(x, y)) {
    if (
      exclude.contains(el) ||
      el.closest('[data-liquid-glass],[data-glass-light],[data-glass-group],.lg-menu-layer')
    )
      continue;
    const tone = el.dataset?.lgTone;
    if (tone === 'dark' || tone === 'light') {
      return { luminance: sum + (1 - weight) * (tone === 'dark' ? 0.16 : 0.88), busy };
    }
    let style = styles.get(el);
    if (!style) {
      style = getComputedStyle(el);
      styles.set(el, style);
    }
    if (style.visibility !== 'visible' || +style.opacity === 0) continue;
    if (el.hasAttribute('data-lg-sample')) {
      const value = imageLuma(el, style, x, y);
      if (value !== undefined) return { luminance: sum + (1 - weight) * value, busy: true };
    }
    // The fallback for opaque media is a stronger wash, without reading or
    // copying third-party pixels or suggesting a false light/dark match.
    if (el.matches('img,canvas,video,iframe') || style.backgroundImage !== 'none') return { busy: true };
    if (
      el.hasAttribute('data-lg-busy') ||
      el.matches('p,li,h1,h2,h3,h4,pre,code,figcaption') ||
      (el.firstChild?.nodeType === 3 && el.firstChild.nodeValue.trim())
    )
      busy = true;
    const color = style.backgroundColor;
    if (!color.startsWith('rgb')) continue;
    const [r, g, b, alpha = 1] = color.match(/[\d.]+/g).map(Number);
    const part = (1 - weight) * alpha * +style.opacity;
    sum += part * luma(r, g, b);
    weight += part;
    if (weight > 0.96) break;
  }
  return { luminance: weight > 0.68 ? sum / weight : undefined, busy };
}

export function chooseAppearance(samples, base, previous, compact) {
  const values = samples.map((s) => s.luminance).filter(Number.isFinite);
  let tone = base;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (compact && values.length >= Math.ceil(samples.length * 0.6)) {
    // Hysteresis prevents a mid-gray band from flashing between variants.
    tone = mean < 0.4 ? 'dark' : mean > 0.61 ? 'light' : previous || base;
  }
  const mixed = values.length > 1 && Math.max(...values) - Math.min(...values) > 0.42;
  const opposite = !compact && (tone === 'light' ? mean < 0.47 : mean > 0.58);
  const busy =
    mixed || opposite || samples.filter((s) => s.busy).length >= Math.ceil(samples.length * 0.4);
  return { tone, busy };
}

function read(probe, styles) {
  const { host } = probe;
  const rect = host.getBoundingClientRect();
  if (
    !rect.width ||
    !rect.height ||
    rect.bottom < 0 ||
    rect.right < 0 ||
    rect.x > innerWidth ||
    rect.y > innerHeight
  )
    return;
  const root = host.getRootNode();
  if (!root.elementsFromPoint) return;
  const ignore = host.closest('.lg-tab-bar') || host;
  const points = [
    [0.5, 0.5],
    [0.18, 0.5],
    [0.82, 0.5],
    [0.36, 0.28],
    [0.64, 0.72],
  ];
  const samples = points.map(([u, v]) =>
    sampleAt(root, ignore, rect.x + u * rect.width, rect.y + v * rect.height, styles)
  );
  return chooseAppearance(
    samples,
    probe.base(),
    probe.tone,
    Math.min(rect.width, rect.height) <= 96 || rect.width * rect.height <= 14400
  );
}

function flush() {
  frame = 0;
  const styles = new Map();
  const batch = Array.from(pending);
  pending.clear();
  // Finish all hit tests before writing styles, including other controls.
  const result = batch.map((probe) => read(probe, styles));
  result.forEach((value, i) => {
    const probe = batch[i];
    if (!value || !probes.has(probe) || (probe.tone === value.tone && probe.busy === value.busy)) return;
    Object.assign(probe, value);
    probe.paint(value);
  });
}
function queue(probe) {
  pending.add(probe);
  frame ||= requestAnimationFrame(flush);
}
function refreshAll() {
  for (const probe of probes) queue(probe);
}

export function watchBackdrop(host, base, paint) {
  const probe = { host, base, paint };
  if (!probes.size) {
    events = new AbortController();
    const opts = { capture: true, passive: true, signal: events.signal };
    window.addEventListener('scroll', refreshAll, opts);
    window.addEventListener('resize', refreshAll, opts);
    window.addEventListener(
      'load',
      (e) => {
        if (e.target?.hasAttribute?.('data-lg-sample')) refreshAll();
      },
      opts
    );
    observer = new MutationObserver(refreshAll);
    observer.observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-lg-tone', 'data-lg-busy', 'data-lg-sample'],
    });
  }
  probes.add(probe);
  queue(probe);
  return {
    refresh() {
      if (probes.has(probe)) queue(probe);
    },
    dispose() {
      pending.delete(probe);
      probes.delete(probe);
      if (!probes.size) {
        events.abort();
        observer.disconnect();
        cancelAnimationFrame(frame);
        frame = 0;
      }
    },
  };
}
