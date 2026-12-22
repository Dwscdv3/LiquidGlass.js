// Draw the toolbar marks on a square half the diameter of their button.
// The small offset of the chevron balances the weight of its two arms.
export const symbols = {
  done: { d: 'M2.9 13.4 9.5 21.4 21.1 3.4', weight: 2.15 },
  close: { d: 'M3.75 3.75 20.25 20.25M3.75 20.25 20.25 3.75', weight: 2.2 },
  back: { d: 'M14.5 4.6 7 12 14.5 19.4', weight: 2.35 },
  forward: { d: 'M9.5 4.6 17 12 9.5 19.4', weight: 2.35 },
};

export function glyph(shape) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  if (typeof shape === 'string') path.setAttribute('d', shape);
  else {
    svg.classList.add('lg-symbol');
    path.setAttribute('d', shape.d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', shape.weight);
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
  }
  svg.append(path);
  return svg;
}
