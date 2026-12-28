// The symbol returns while the rest of the menu is still travelling.
// Project only ink. Never duplicate a control, an id, a URL reference
// or an event handler in the top layer.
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

function textInk(type, text) {
  const ink = document.createElement('span');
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
  return ink;
}

function iconInk(icon, style) {
  const svg = silhouette(icon);
  if (!svg) return null;
  svg.style.width = style.width;
  svg.style.height = style.height;
  svg.style.fill = style.fill === 'none' ? 'none' : 'currentColor';
  svg.style.stroke = style.stroke === 'none' ? 'none' : 'currentColor';
  svg.style.strokeWidth = style.strokeWidth;
  return svg;
}

function place(el, node, rect, origin) {
  node.style.position = 'absolute';
  node.style.left = rect.x - origin.x + 'px';
  node.style.top = rect.y - origin.y + 'px';
  node.style.width = rect.width + 'px';
  node.style.height = rect.height + 'px';
  el.append(node);
}

// The whole lens returns, not just the button that opened the menu.
// Read each visible icon in viewport space: padding, order and scale can
// change while the menu is open. Never flatten a mixed toolbar into text.
function projectTools(origin, el, label) {
  if (label.textContent.trim()) return false;
  const parts = document.createDocumentFragment();
  for (const button of label.children) {
    if (button.hidden) continue;
    const box = button.getBoundingClientRect();
    const type = getComputedStyle(button);
    if (!box.width || !box.height || type.visibility !== 'visible' || type.opacity === '0') continue;
    const icon = button.firstElementChild;
    if (!button.matches('button[data-lg-icon]') || !icon?.matches('svg:only-child')) return false;
    const rect = icon.getBoundingClientRect();
    const style = getComputedStyle(icon);
    if (!rect.width || !rect.height || style.visibility !== 'visible' || style.opacity === '0') continue;
    const svg = iconInk(icon, style);
    if (!svg) return false;
    if (button.matches('[aria-pressed="true"]')) {
      const bg = getComputedStyle(button, '::before');
      const mark = document.createElement('span');
      // The pseudo-element reports local CSS lengths, unlike its scaled
      // button and SVG. Restore the same transform on both axes.
      const sx = box.width / parseFloat(type.width);
      const sy = box.height / parseFloat(type.height);
      mark.style.backgroundColor = bg.backgroundColor;
      mark.style.borderRadius = bg.borderRadius;
      mark.style.opacity = type.opacity * bg.opacity;
      place(
        parts,
        mark,
        {
          x: box.x + parseFloat(bg.left) * sx,
          y: box.y + parseFloat(bg.top) * sy,
          width: parseFloat(bg.width) * sx,
          height: parseFloat(bg.height) * sy,
        },
        origin
      );
    }
    svg.style.color = style.color;
    svg.style.opacity = type.opacity * style.opacity;
    place(parts, svg, rect, origin);
  }
  if (!parts.childElementCount) return false;
  el.append(parts);
  return true;
}

// An avatar makes the caption asymmetric. Respect the actual layout,
// including ellipsis and an accessible-only name on compact toolbars.
function projectAvatar(origin, el, label, img) {
  if (!img.complete || !img.naturalWidth || !img.naturalHeight) return false;
  const box = img.getBoundingClientRect();
  const style = getComputedStyle(img);
  if (!box.width || !box.height || style.visibility !== 'visible') return false;
  // Paint the already decoded frame once, never read the pixels or
  // fetch the image again. Keep the aspect ratio for object-fit: cover.
  const avatar = document.createElement('canvas');
  const edge = Math.min(512, Math.max(box.width, box.height) * devicePixelRatio * 2);
  const ratio = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight));
  avatar.width = Math.max(1, Math.round(img.naturalWidth * ratio));
  avatar.height = Math.max(1, Math.round(img.naturalHeight * ratio));
  const ctx = avatar.getContext('2d');
  if (!ctx) return false;
  ctx.drawImage(img, 0, 0, avatar.width, avatar.height);
  for (const key of ['objectFit', 'objectPosition', 'borderRadius', 'backgroundColor', 'opacity'])
    avatar.style[key] = style[key];
  place(el, avatar, box, origin);
  for (const part of label.childNodes) {
    if (part === img || !(part instanceof HTMLElement || part instanceof Text)) continue;
    const text = part.textContent.trim();
    if (!text) continue;
    let rect;
    if (part instanceof Text) {
      const range = document.createRange();
      range.selectNode(part);
      rect = range.getBoundingClientRect();
    } else rect = part.getBoundingClientRect();
    const type = getComputedStyle(part instanceof Text ? label : part);
    if (!rect.width || !rect.height || type.visibility !== 'visible') continue;
    if (part.clientWidth === 1 && part.clientHeight === 1) continue;
    const ink = textInk(type, text);
    // A press can leave a fractional scale on the label. Truncating a
    // fitting caption to that measured width would hide its last glyph.
    if (part.scrollWidth > part.clientWidth) {
      ink.style.overflow = 'hidden';
      ink.style.textOverflow = type.textOverflow;
    }
    ink.style.color = type.color;
    place(el, ink, rect, origin);
  }
  return true;
}

export function projectSymbol(host, el, landing) {
  el.replaceChildren();
  if (!host) return false;
  el.style.translate = scrollPhase(host);
  const label = host.querySelector(':scope > [data-glass-content]') || host;
  if (host.matches('.lg-tool[data-glass-control]') && label.querySelector(':scope > button'))
    return !!landing && projectTools(landing, el, label);
  const avatar = label.querySelector(':scope > img.lg-avatar:not([hidden])');
  if (avatar) return !!landing && projectAvatar(landing, el, label, avatar);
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
    svg = iconInk(icon, style);
    if (!svg) return false;
    if (!text) {
      el.append(svg);
      return true;
    }
  }
  const picker = host.matches('.lg-picker > .lg-picker-button');
  if (text && (picker || [...text].length < 12)) {
    const type = getComputedStyle(label);
    const ink = textInk(type, text);
    if (picker) ink.className = 'lg-return-picker';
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
export function drawSymbol(el, f, from, projected, opening) {
  if (!f.iconLight || !f.surface) {
    el.style.display = 'none';
    // Release the transient bitmap on landing or a reversal back to open.
    if ((opening || !f.surface) && el.firstElementChild?.localName === 'canvas') el.replaceChildren();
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
