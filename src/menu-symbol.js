// The symbol returns while the rest of the menu is still travelling.
// Project only text or simple local vector geometry. Never duplicate a
// control, an id, a URL reference or an event handler in the top layer.
const primitives = new Set([
  'svg',
  'g',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'path',
  'rect',
]);
const geometry = new Set(
  'viewBox width height x y x1 y1 x2 y2 r rx ry cx cy d points stroke-width stroke-linecap stroke-linejoin fill-rule opacity transform'.split(
    ' '
  )
);
export function silhouette(source) {
  if (!primitives.has(source.localName)) return null;
  const result = document.createElementNS('http://www.w3.org/2000/svg', source.localName);
  for (const a of source.attributes) {
    if (geometry.has(a.name)) result.setAttribute(a.name, a.value);
    if (a.name === 'fill' || a.name === 'stroke')
      result.setAttribute(a.name, a.value === 'none' ? 'none' : 'currentColor');
  }
  for (const child of source.children) {
    const part = silhouette(child);
    if (!part) return null;
    result.append(part);
  }
  return result;
}
// The top layer is viewport-relative. Chromium scrolls the document in
// whole device pixels even when DOMRect reports a fractional device offset.
// Reuse that raster origin so the last frame doesn't move the glyph a pixel.
function scrollPhase(host) {
  const dpr = devicePixelRatio;
  if (Number.isInteger(dpr)) return '';
  const phase = (n) => n - Math.round(n * dpr) / dpr;
  let x = 0,
    y = 0;
  for (let node = host; node; node = node.parentElement || node.getRootNode().host) {
    if (node !== host) {
      x += phase(node.scrollLeft);
      y += phase(node.scrollTop);
    }
    if (getComputedStyle(node).position === 'fixed') break;
  }
  return x || y ? x + 'px ' + y + 'px' : '';
}

export function projectSymbol(host, el) {
  el.replaceChildren();
  if (!host) return false;
  el.style.translate = scrollPhase(host);
  const label = host.querySelector(':scope > [data-glass-content]') || host;
  const icon = label.querySelector(':scope > svg:not([aria-hidden][width="0"])');
  const text = label.textContent.trim();
  const style = getComputedStyle(icon || label);
  el.style.color = style.color;
  if (label.classList.contains('lg-color-disc')) {
    const chip = label.querySelector(':scope > .lg-color-chip');
    if (!chip) return false;
    const color = getComputedStyle(chip, '::before');
    const disc = document.createElement('span');
    disc.className = 'lg-color-disc';
    disc.style.width = style.width;
    disc.style.height = style.height;
    const swatch = document.createElement('span');
    swatch.className = 'lg-color-chip';
    swatch.style.setProperty('--lg-swatch', color.backgroundColor);
    swatch.style.setProperty('--lg-alpha', color.opacity);
    disc.append(swatch);
    el.append(disc);
    return true;
  }
  let svg;
  if (icon) {
    svg = silhouette(icon);
    if (!svg) return false;
    svg.style.width = style.width;
    svg.style.height = style.height;
    svg.style.fill = style.fill === 'none' ? 'none' : 'currentColor';
    svg.style.stroke = style.stroke === 'none' ? 'none' : 'currentColor';
    svg.style.strokeWidth = style.strokeWidth;
    if (!text) {
      el.append(svg);
      return true;
    }
  }
  const picker = host.matches('.lg-picker > .lg-picker-button');
  if (text && (picker || [...text].length < 12)) {
    const ink = document.createElement('span');
    const type = getComputedStyle(label);
    if (picker) ink.className = 'lg-return-picker';
    ink.textContent = text;
    for (const key of [
      'fontFamily',
      'fontSize',
      'fontWeight',
      'fontStyle',
      'lineHeight',
      'letterSpacing',
      'wordSpacing',
      'direction',
      'textRendering',
      'textShadow',
      'fontSynthesis',
      'fontVariant',
      'fontKerning',
      'fontVariationSettings',
      'fontFeatureSettings',
    ])
      ink.style[key] = type[key];
    if (svg) {
      // Preserve a simple text + disclosure icon in either order. Never
      // bring the original subtree or event listeners into the projection.
      ink.style.display = 'inline-flex';
      ink.style.alignItems = 'center';
      ink.style.gap = type.columnGap;
      if (label.firstChild === icon) ink.prepend(svg);
      else ink.append(svg);
    }
    el.append(ink);
    return true;
  }
  return false;
}
export function drawSymbol(el, f, from, projected) {
  if (!f.iconLight || !f.surface) {
    el.style.display = 'none';
    return;
  }
  // A single copy remains visible through the final frame. Blending two
  // partially transparent white symbols here creates a one-frame dark dip.
  el.style.display = 'grid';
  el.style.opacity = f.iconLight * (projected ? 1 : f.surface);
  // Lay out the label inside the original button box. Translating by
  // half a glyph run rasterizes its baseline on another pixel at 1x.
  el.style.left = from.x + f.iconX + 'px';
  el.style.top = from.y + f.iconY + 'px';
  el.style.width = from.width + 'px';
  el.style.height = from.height + 'px';
  const z = 0.88 + 0.12 * f.iconLight;
  el.style.transform = z === 1 ? 'none' : 'scale(' + z + ')';
  el.style.filter = f.iconLight < 0.9 ? 'blur(' + (1 - f.iconLight) * 0.8 + 'px)' : 'none';
}
