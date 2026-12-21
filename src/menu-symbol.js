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
export function projectSymbol(host, el) {
  el.replaceChildren();
  if (!host) return false;
  const label = host.querySelector(':scope > [data-glass-content]') || host;
  const icon = label.querySelector(':scope > svg:not([aria-hidden][width="0"])');
  const text = label.textContent.trim();
  const style = getComputedStyle(icon || label);
  el.style.color = style.color;
  if (icon && !text) {
    const svg = silhouette(icon);
    if (!svg) return false;
    svg.style.width = style.width;
    svg.style.height = style.height;
    svg.style.fill = style.fill === 'none' ? 'none' : 'currentColor';
    svg.style.stroke = style.stroke === 'none' ? 'none' : 'currentColor';
    svg.style.strokeWidth = style.strokeWidth;
    el.append(svg);
    return true;
  }
  if (text && !icon && [...text].length < 12) {
    el.textContent = text;
    el.style.font = style.font;
    el.style.letterSpacing = style.letterSpacing;
    return true;
  }
  return false;
}
// A fractional opacity on the trigger makes it a backdrop root. In HDR
// Chromium its descendant SVG lens can stay empty even after opacity is
// restored. Keep the sampling path intact and dissolve the planes separately.
export function handoff(host, glass) {
  const { style } = host;
  const { opacity, transition } = style;
  const hadStyle = host.hasAttribute('style');
  const ink = glass && host.querySelector(':scope > [data-glass-content]');
  const hadInkStyle = ink?.hasAttribute('style');
  const inkOpacity = ink?.style.opacity;
  const strength = ink ? Number(getComputedStyle(ink).opacity) : 1;
  const lens = glass?.backdrop.pane;
  const overlays = glass
    ? [
        glass.rim,
        glass.glow,
        glass.feedback.light,
        glass.root.querySelector('[data-glass-crest]'),
      ].filter(Boolean)
    : [];
  style.transition = 'none';
  function fade(level, projected = false) {
    if (!glass) {
      style.opacity = String(level);
      return;
    }
    style.opacity = level ? opacity : '0';
    const alpha = level === 1 ? '' : String(level);
    lens.style.opacity = glass.tint.style.opacity = glass.external.style.opacity = alpha;
    if (glass.canvas) glass.canvas.style.opacity = alpha;
    if (ink) ink.style.opacity = level === 1 ? inkOpacity : projected ? '0' : String(level * strength);
    // The light and crest already have independent, animated opacity.
    for (const plane of overlays) plane.style.filter = alpha ? 'opacity(' + alpha + ')' : '';
  }
  function restore() {
    fade(1);
    style.opacity = opacity;
    style.transition = transition;
    if (!hadStyle && !style.length) host.removeAttribute('style');
    if (ink && !hadInkStyle && !ink.style.length) ink.removeAttribute('style');
  }
  return { fade, restore, ink: !!ink };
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
  el.style.left = from.x + from.width / 2 + f.iconX - f.x + 'px';
  el.style.top = from.y + from.height / 2 + f.iconY - f.y + 'px';
  const z = 0.88 + 0.12 * f.iconLight;
  el.style.transform = 'translate(-50%,-50%) scale(' + z + ')';
  el.style.filter = f.iconLight < 0.9 ? 'blur(' + (1 - f.iconLight) * 0.8 + 'px)' : 'none';
}
