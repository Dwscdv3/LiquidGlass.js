import { silhouette } from './menu-symbol.js';

// Applying background-clip:text to each layer of a multiply stack gives
// partially covered pixels several white undercoats. Use ONE coverage
// mask after blending all light sources. Keep actual text in the DOM.
// Transparent padding keeps all white HDR undercoats strictly inside
// a single clip, even at fractional translations and tight side bearings.
const pad = 3;
const recent = new WeakMap();
const px = (n) => Math.round(n * 1000) / 1000 + 'px';
const url = (src) => 'url("' + src + '")';
function boxSize(css, rect, axis, near, far) {
  let length = parseFloat(css[axis]);
  if (!length) return rect[axis];
  if (css.boxSizing !== 'border-box') {
    for (const side of [near, far])
      length += parseFloat(css['padding' + side]) + parseFloat(css['border' + side + 'Width']);
  }
  return length;
}
function maskBox(label) {
  const b = label.getBoundingClientRect();
  const css = getComputedStyle(label);
  if (!b.width || !b.height || css.display === 'inline') return;
  const width = boxSize(css, b, 'width', 'Left', 'Right');
  const height = boxSize(css, b, 'height', 'Top', 'Bottom');
  if (!width || !height || width > 1800 || height > 420) return;
  const sx = width / b.width,
    sy = height / b.height;
  return {
    width,
    height,
    css,
    sx,
    sy,
    b,
    local: (r) => ({
      x: (r.x - b.x) * sx,
      y: (r.y - b.y) * sy,
      width: r.width * sx,
      height: r.height * sy,
    }),
  };
}

// Common menu markup pairs an SVG with a span in another grid column.
// Measure the span with its own font, in the row's coordinates. Do not
// replace a subtree that could have its own paint, layout or interaction.
function textOwner(label) {
  const others = Array.from(label.children).filter((n) => n.localName !== 'svg');
  if (!others.length) return label;
  const child = others[0];
  if (
    others.length !== 1 ||
    !child.matches('span,strong,b,small,i,em') ||
    child.matches('[aria-hidden=true],[hidden],[tabindex],[contenteditable],[role]') ||
    child.childElementCount ||
    Array.from(label.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue.trim())
  )
    return null;
  return child;
}
function textMask(label, box, nested) {
  const { width, height, local } = box;
  const css = nested ? getComputedStyle(label) : box.css;
  if (
    nested &&
    (css.visibility !== 'visible' ||
      css.opacity !== '1' ||
      css.color !== box.css.color ||
      css.transform !== 'none' ||
      css.filter !== 'none' ||
      css.mixBlendMode !== 'normal' ||
      css.maskImage !== 'none' ||
      css.scale !== 'none' ||
      css.rotate !== 'none' ||
      css.clipPath !== 'none')
  )
    return;
  if (css.webkitTextFillColor && css.webkitTextFillColor !== css.color) return;
  if (
    css.writingMode !== 'horizontal-tb' ||
    css.textTransform !== 'none' ||
    css.textShadow !== 'none' ||
    css.textDecorationLine !== 'none' ||
    (css.textOverflow === 'ellipsis' && label.scrollWidth > label.clientWidth + 1) ||
    !document.fonts
  )
    return;
  const nodes = Array.from(label.childNodes).filter(
    (n) => n.nodeType === Node.TEXT_NODE && n.nodeValue.trim()
  );
  if (nodes.length !== 1) return;
  const node = nodes[0];
  const raw = node.nodeValue;
  const text = css.whiteSpaceCollapse === 'preserve' ? raw : raw.trim().replace(/[ \t\n\r\f]+/g, ' ');
  if (
    !text ||
    text.length > 160 ||
    text.includes('\n') ||
    /[\p{Extended_Pictographic}\uFE0F]/u.test(text)
  )
    return;
  // A valid tabular-nums run returns an empty CSS font shorthand on
  // Chromium. Canvas doesn't expose tabular figures, so place short number
  // runs in the exact cells laid out by the browser.
  const tabular = css.fontVariantNumeric === 'tabular-nums';
  const digits = tabular && raw === text && /^[\d\p{P}\p{Sc}\p{Sm} ]{1,32}$/u.test(text);
  const font =
    css.font || (tabular ? [css.fontStyle, css.fontWeight, css.fontSize, css.fontFamily].join(' ') : '');
  if (!font) return;
  // FontFaceSet.check also reports unloaded fallback families, even when
  // the active face is ready. Only defer for a pending face in this stack.
  if (document.fonts.status === 'loading') {
    const family = css.fontFamily.toLowerCase();
    for (const face of document.fonts) {
      if (
        face.status === 'loading' &&
        family.includes(face.family.toLowerCase().replace(/^['"]|['"]$/g, ''))
      )
        return;
    }
  }
  const range = new Range();
  range.selectNodeContents(node);
  const rect = local(range.getBoundingClientRect());
  // Stick to the native run for wrapped, clipped, decorated and rich text.
  if (
    !rect.width ||
    !rect.height ||
    rect.height > parseFloat(css.fontSize) * 1.8 ||
    rect.width > width + 2 ||
    rect.x < -2
  )
    return;
  const scale = Math.min(4, Math.sqrt(1000000 / (width * height)));
  const key = [
    text,
    font,
    css.fontVariantNumeric,
    css.letterSpacing,
    css.wordSpacing,
    css.direction,
    width,
    height,
    ...[rect.x, rect.y, rect.width, rect.height].map((n) => Math.round(n * 8)),
  ].join('|');
  const previous = recent.get(label);
  if (previous?.key === key) return previous.image;
  const c = document.createElement('canvas');
  c.width = Math.ceil((width + 2 * pad) * scale);
  c.height = Math.ceil((height + 2 * pad) * scale);
  // The mask is read back once immediately, never presented as a canvas.
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  ctx.scale(c.width / (width + 2 * pad), c.height / (height + 2 * pad));
  ctx.translate(pad, pad);
  ctx.direction = css.direction;
  ctx.font = font;
  ctx.fontKerning = css.fontKerning;
  if (css.letterSpacing !== 'normal') ctx.letterSpacing = css.letterSpacing;
  if (css.wordSpacing !== 'normal') ctx.wordSpacing = css.wordSpacing;
  ctx.textAlign = 'center';
  const m = ctx.measureText(text);
  const baseline = rect.y + (rect.height + m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2;
  if (digits) {
    let start = 0;
    for (const glyph of text) {
      range.setStart(node, start);
      start += glyph.length;
      range.setEnd(node, start);
      const cell = local(range.getBoundingClientRect());
      ctx.fillText(glyph, cell.x + cell.width / 2, baseline);
    }
  } else {
    if (Math.abs(m.width - rect.width) > Math.max(2, rect.width * 0.045)) return;
    ctx.fillText(text, rect.x + rect.width / 2, baseline);
  }
  const image = url(c.toDataURL());
  recent.set(label, { key, image });
  return image;
}

function iconMask(svg, box) {
  const vector = silhouette(svg);
  if (!vector) return;
  const css = getComputedStyle(svg);
  if (css.visibility === 'hidden' || css.display === 'none' || css.opacity !== '1') return;
  // A single mask can safely represent only a single foreground colour.
  // Preserve the browser's own paint for badges, gradients, cut-outs and
  // explicitly coloured icons, including styles inherited through a group.
  const parts = svg.querySelectorAll('*');
  const copies = vector.querySelectorAll('*');
  for (let i = 0; i < parts.length; i++) {
    const node = parts[i];
    if (node.localName === 'g') continue;
    const paint = getComputedStyle(node);
    for (const key of ['stroke', 'fill']) {
      const color = paint[key];
      if (
        color !== 'none' &&
        !(key === 'fill' && node.localName === 'line') &&
        (color !== box.css.color || paint[key + 'Opacity'] !== '1')
      )
        return;
      copies[i].setAttribute(key, color === 'none' ? 'none' : 'black');
    }
    if (paint.filter !== 'none' || paint.clipPath !== 'none' || paint.maskImage !== 'none') return;
    if (paint.stroke !== 'none') {
      copies[i].style.strokeWidth = paint.strokeWidth;
      copies[i].style.strokeLinecap = paint.strokeLinecap;
      copies[i].style.strokeLinejoin = paint.strokeLinejoin;
    }
    copies[i].style.fillRule = paint.fillRule;
  }
  const r = box.local(svg.getBoundingClientRect());
  if (!r.width || !r.height) return;
  vector.setAttribute('width', String(r.width));
  vector.setAttribute('height', String(r.height));
  vector.setAttribute('fill', css.fill === 'none' ? 'none' : 'black');
  vector.setAttribute('stroke', css.stroke === 'none' ? 'none' : 'black');
  vector.style.strokeWidth = css.strokeWidth;
  const xml = new XMLSerializer().serializeToString(vector);
  return {
    image: url('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml)),
    size: px(r.width) + ' ' + px(r.height),
    position: px(r.x + pad) + ' ' + px(r.y + pad),
  };
}

// Opacity and transforms on the original label (including menu handoff)
// affect this layer too. It never participates in layout, clicks or a11y.
export function inkPlane(label, keep) {
  const box = maskBox(label);
  if (!box) return;
  const owner = textOwner(label);
  const text = owner && textMask(owner, box, owner !== label);
  const svg = label.querySelector(':scope > svg');
  const symbol = svg && iconMask(svg, box);
  if (!text && !symbol) return;
  const plane = document.createElement('span');
  plane.setAttribute('aria-hidden', 'true');
  plane.dataset.lgGlyph = '';
  const css = plane.style;
  css.cssText =
    'position:absolute;display:block;box-sizing:border-box;pointer-events:none;margin:0;padding:0;border:0;mask-repeat:no-repeat;';
  css.width = px(box.width + 2 * pad);
  css.height = px(box.height + 2 * pad);
  css.left = px(-pad - parseFloat(box.css.borderLeftWidth));
  css.top = px(-pad - parseFloat(box.css.borderTopWidth));
  const masks = [text && { image: text, size: '100% 100%', position: '0 0' }, symbol].filter(Boolean);
  css.maskImage = masks.map((m) => m.image).join(',');
  css.maskPosition = masks.map((m) => m.position).join(',');
  css.maskSize = masks.map((m) => m.size).join(',');
  if (!css.maskImage) return;
  if (box.css.position === 'static') {
    keep('position');
    label.style.position = 'relative';
  }
  if (text) {
    keep('-webkit-text-fill-color', owner);
    owner.style.webkitTextFillColor = 'transparent';
  }
  if (symbol) {
    keep('opacity', svg);
    svg.style.opacity = '0';
  }
  label.append(plane);
  return plane;
}
