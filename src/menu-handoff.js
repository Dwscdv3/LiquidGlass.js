import { materialFade } from './glass.js';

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
  const material = glass && materialFade(glass);
  style.transition = 'none';

  // Keep the author's actual fill below refraction and the glass wash
  // above it. Never sample a faded trigger after ownership has changed.
  let layers;
  function coat(pane, amount) {
    if (!layers) {
      layers = [];
      const add = (source, below) => {
        const style = getComputedStyle(source);
        const { backgroundImage, opacity } = style;
        // The real undercoat can be fully faded when a menu closes.
        // Its base colour is still live if the density changed inside it.
        const backgroundColor =
          (below && style.getPropertyValue('--lg-base-fill')) || style.backgroundColor;
        if (backgroundColor === 'rgba(0, 0, 0, 0)' && backgroundImage === 'none') return;
        const plane = document.createElement('div');
        plane.style.cssText =
          'position:absolute;inset:0;border-radius:inherit;corner-shape:inherit;mask-size:100% 100%';
        // Composite only the temporary paint planes. Baking alpha into
        // their gradients adds a cold shader at the round-to-shoulder handoff.
        Object.assign(plane.style, { backgroundColor, backgroundImage, willChange: 'opacity' });
        if (below) pane.before(plane);
        else pane.after(plane);
        layers.push({ plane, opacity });
      };
      add(glass.root, true);
      add(glass.tint, false);
    }
    for (const { plane, opacity } of layers) {
      plane.style.opacity = amount * opacity;
      if (amount) plane.style.maskImage = pane.style.maskImage;
    }
  }

  // Match the travelling shoulder during lift. On return keep the button
  // on its own device grid: a residual scale of even 1.00001 can move the
  // backdrop by a whole texel just as this lens becomes fully visible.
  let aligned = false;
  function align(frame, from) {
    const overlap = !!(frame?.linger && glass.size && frame.source > 0);
    if (!overlap && !aligned) return;
    let scale = '',
      translate = '';
    if (overlap) {
      const [sx, , , sy, tx, ty] = glass.face || [1, 0, 0, 1, 0, 0];
      const dw = frame.w / from.width,
        dh = frame.h / from.height;
      const x = ((frame.x - from.x + (frame.w - from.width) / 2) * glass.size[0] * sx) / from.width;
      const y = ((frame.y - from.y + (frame.h - from.height) / 2) * glass.size[1] * sy) / from.height;
      scale = dw + ' ' + dh;
      translate = x + (1 - dw) * tx + 'px ' + (y + (1 - dh) * ty) + 'px';
    }
    for (const plane of [glass.root, glass.feedback.light]) {
      plane.style.scale = scale;
      plane.style.translate = translate;
    }
    aligned = overlap;
  }
  function fade(level, projected = false, frame, from) {
    if (!glass) {
      style.opacity = String(level);
      return;
    }
    style.opacity = level ? opacity : '0';
    material(level);
    align(frame, from);
    if (ink) ink.style.opacity = level === 1 ? inkOpacity : projected ? '0' : String(level * strength);
  }
  function clearCoat() {
    for (const { plane } of layers || []) plane.remove();
    layers = null;
  }
  function restore() {
    clearCoat();
    fade(1);
    style.opacity = opacity;
    style.transition = transition;
    if (!hadStyle && !style.length) host.removeAttribute('style');
    if (ink && !hadInkStyle && !ink.style.length) ink.removeAttribute('style');
  }
  return { fade, restore, ink: !!ink, glass, coat, clearCoat };
}
