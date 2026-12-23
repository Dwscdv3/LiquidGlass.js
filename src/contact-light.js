import { radial, lightPosition } from './contact-field.js';
import { clamp } from './optics.js';
import { inkPlane } from './ink.js';
import { trajectory } from './trajectory.js';
import { white8x, white16x } from './white.js';

// The duration of the bright phase and its decay are separate from the
// mechanical release. Values follow the brightest 250 glyph samples.
const accentEnvelope = trajectory([
  [0, 0],
  [16, 0.075],
  [50, 0.64],
  [83, 0.93],
  [116, 1],
  [738, 1],
  [795, 0.891],
  [857, 0.664],
  [945, 0.452],
  [1020, 0.358],
  [1130, 0.297],
  [1270, 0.265],
  [1450, 0.26],
]);
// The material and the extended-range ink have different light curves.
// Fitted to the two strips clear of lettering in the landscape recording.
// Columns: ms, composited opacity, sigma / face width before deformation.
const material = trajectory([
  [0, 0, 0.244],
  [17, 0.121, 0.244],
  [50, 0.477, 0.243],
  [83, 0.595, 0.241],
  [116, 0.621, 0.238],
  [167, 0.625, 0.236],
  [738, 0.625, 0.236],
  [835, 0.597, 0.291],
  [937, 0.453, 0.383],
  [1003, 0.393, 0.426],
  [1053, 0.366, 0.461],
  [1103, 0.347, 0.478],
  [1170, 0.333, 0.49],
  [1303, 0.324, 0.5],
  [1450, 0.32, 0.5],
]);
// Approximate a Gaussian in linear light with sRGB alpha stops every
// quarter sigma. Use a circle before the glass stretches. Keep its size
// independent of the pointer distance to the far edge.
const stops =
  ',#fff,#fffffffb,#ffffffef,#ffffffdc,#ffffffc3,#ffffffa8,#ffffff8c,#ffffff71,#ffffff5a,#ffffff48,#ffffff3b,#ffffff32,#ffffff2d)';
export function accentSpot(seconds, width, height, center) {
  const [opacity, fraction] = material.at(seconds * 1000);
  const radius = 3 * fraction * Math.max(width, height * 1.6);
  return [opacity, 'radial-gradient(circle ' + radius.toFixed(2) + 'px at ' + center + stops];
}
// The two measured presses start at different positions. After scaling to
// the deformed face, sigma stays close to 0.60 widths. The diffuse floor
// and the Gaussian are linear-light quantities. Convert their sum back
// into sRGB alpha over the dark coating. Cache the two small ramps rather
// than recompiling gradient stops or drawing a canvas on every frame.
const symbolMaterial = trajectory([
  [0, 0],
  [17, 0.043],
  [33, 0.233],
  [50, 0.412],
  [67, 0.516],
  [83, 0.568],
  [100, 0.592],
  [117, 0.602],
  [165, 0.614],
  [230, 0.564],
  [480, 0.462],
  [780, 0.392],
]);
export function symbolGain(seconds, handoff) {
  const [base] = symbolMaterial.at(seconds * 1000);
  return base + (0.843 - base) * handoff * handoff;
}

let symbolLight, edgeLight, afterLight;
function spotImage(kind) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const fading = kind === 'tail';
  const extent = fading ? 1 : Math.SQRT2;
  const ramp = ctx.createRadialGradient(64, 64, 0, 64, 64, 64 * extent);
  if (fading) {
    ramp.addColorStop(0, '#fff');
    ramp.addColorStop(0.65, '#ffffffc4');
    ramp.addColorStop(1, '#ffffff00');
  } else {
    for (let i = 0; i <= 24; i++) {
      const r = i / 24;
      const value = 0.15 + 0.85 * Math.exp(-0.5 * ((r * extent) / 0.6) ** 2);
      const alpha = (value ** (1 / 2.4) - 0.19) / 0.81;
      // Emission has to overcome the same varying undercoat. Its
      // contribution falls faster with distance than the body of the glass.
      ramp.addColorStop(r, 'rgba(255,255,255,' + (kind === 'edge' ? alpha ** 1.82 : alpha) + ')');
    }
  }
  ctx.fillStyle = ramp;
  ctx.fillRect(0, 0, 128, 128);
  return 'url("' + c.toDataURL() + '")';
}
export function lightSymbol(el, x, y, edge = false) {
  const style = el.style;
  const value = edge ? (edgeLight ??= spotImage('edge')) : (symbolLight ??= spotImage('face'));
  const prop = edge ? 'mask' : 'background';
  if (style[prop + 'Image'] !== value) {
    style[prop + 'Image'] = value;
    style[prop + 'Repeat'] = 'no-repeat';
    style[prop + 'Size'] = '200% 200%';
  }
  style[prop + 'Position'] = (1 - x) * 100 + '% ' + (1 - y) * 100 + '%';
}
// Carry the two live light planes across a change of silhouette. Read
// inline paint only: the source already resolves radius, release, SDR/HDR
// and the actual pointer position. The new lens owns the clipping.
export function projectContact(parent, soft = false) {
  const layer = document.createElement('span');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;mask-size:100% 100%';
  const spot = document.createElement('span');
  spot.style.cssText = 'position:absolute;pointer-events:none;transform-origin:0 0';
  // Starting at zero avoids a two-point conical shader. The 80% and
  // 20% stops lie on the same line and share the press field's 5–8 stop
  // pipeline instead of compiling a new gradient during the handoff.
  if (soft)
    spot.style.maskImage =
      'radial-gradient(ellipse closest-side,#000 0%,#000 57%,#000c 67.6%,#0003 99.4%,#0000 110%)';
  const planes = Array.from({ length: 2 }, () => {
    const el = document.createElement('span');
    el.style.cssText = 'position:absolute;inset:0';
    spot.append(el);
    return el.style;
  });
  layer.append(spot);
  parent.append(layer);
  let crest;
  return {
    layer,
    draw(glass, { x, y, w, h }, alpha, surface) {
      layer.style.opacity = alpha;
      if (surface) layer.style.maskImage = surface.shadow.style.maskImage;
      const pos = spot.style;
      pos.left = x + 'px';
      pos.top = y + 'px';
      // Field gradients use local CSS pixels. Scale the plane with the
      // departing face, otherwise its centre drifts towards the top left.
      const [width, height] = glass.size;
      pos.width = width + 'px';
      pos.height = height + 'px';
      pos.transform = 'scale(' + w / width + ',' + h / height + ')';
      const lights = [glass.glow.style, glass.feedback.light.style];
      for (let i = 0; i < planes.length; i++) {
        const src = lights[i],
          dst = planes[i];
        dst.opacity = src.opacity;
        dst.background = src.background;
        dst.maskImage = src.maskImage;
      }
      // Keep the live crest only on a toolbar's outer arc. A joined
      // neck already has a luminance mask in the shared surface.
      const band = glass.crest;
      if (surface && band && band.style.display !== 'none') {
        if (!crest) {
          crest = band.cloneNode(true);
          spot.append(crest);
        }
        crest.style.opacity = band.style.opacity;
        crest.firstElementChild.style.maskImage = band.firstElementChild.style.maskImage;
        surface.clipCrest(crest, {
          x,
          y,
          w: width,
          h: height,
          matrix: [w / width, 0, 0, h / height, (w - width) / 2, (h - height) / 2],
        });
      } else if (crest) crest.style.opacity = 0;
    },
  };
}

export function fadingSymbol(viewport) {
  afterLight ??= spotImage('tail');
  const el = document.createElement('span');
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText =
    'position:absolute;display:block;pointer-events:none;background:' +
    afterLight +
    ' 0 0/100% 100% no-repeat';
  viewport.prepend(el);
  return el.style;
}
const symbolEnvelope = trajectory([
  [0, 0],
  [17, 0.02],
  [33, 0.17],
  [50, 0.42],
  [67, 0.66],
  [83, 0.8],
  [100, 0.86],
  [117, 0.9],
  [133, 1],
  [192, 0.91],
  [480, 0.63],
  [780, 0.48],
]);

// Auto only opts small, dark, monochrome toolbar symbols in. A coloured
// flash must be requested for a saturated blue control. Never apply its
// extra gain to a photo or an arbitrary DOM card.
export function pressProfile(glass, label, unit = 1) {
  const { pressStyle } = glass.options;
  if (
    !label ||
    !glass.size ||
    pressStyle === 'standard' ||
    label.querySelector('img,video,canvas,iframe,object,picture')
  )
    return 'standard';
  const [w, h] = glass.size;
  // A preset still represents the same control when its design scale
  // changes. The displacement grid rounds to whole CSS pixels.
  if (
    w > Math.round(200 * unit) ||
    h > Math.round(80 * unit) ||
    !glass.host.matches('button,a,[role=button]')
  )
    return 'standard';
  if (pressStyle === 'accent') {
    const color = getComputedStyle(label).color;
    const rgb = color.startsWith('rgb') ? color.match(/[\d.]+/g)?.map(Number) : null;
    return rgb?.length >= 3 && rgb[0] < 92 && rgb[1] >= 62 && rgb[1] < 165 && rgb[2] >= 210
      ? 'accent'
      : 'standard';
  }
  if (pressStyle === 'symbol') return 'symbol';
  return glass.dark &&
    w <= h * 1.3 &&
    (glass.host.getAttribute('aria-haspopup') === 'menu' ||
      glass.host.closest('.lg-changing-toolbar') ||
      label.querySelector('svg'))
    ? 'symbol'
    : 'standard';
}
export function pressEnvelope(type, seconds) {
  return (type === 'accent' ? accentEnvelope : symbolEnvelope).at(seconds * 1000)[0];
}
// An isolated, transparent button can have no destination alpha for a
// multiply layer. Keep extended white inside the glyph coverage instead.
// Every blend happens *inside the ink*, never against a transparent face.
function carrier(style, accent) {
  const url = (src) => 'url("' + src + '")';
  const list = accent ? url(white8x) + ',' + url(white16x) : url(white8x);
  // Keep white in the image stack, inside background-clip:text.
  // A row may transition its background colour after the clip is gone.
  style.backgroundImage =
    'var(--lg-ink-color,linear-gradient(var(--lg-ink-lit),var(--lg-ink-lit))),var(--lg-ink-field,linear-gradient(var(--lg-ink-floor),var(--lg-ink-floor))),' +
    list +
    ',linear-gradient(white,white)';
  style.backgroundSize = 'cover';
  style.backgroundBlendMode = accent
    ? 'multiply,normal,multiply,normal,normal'
    : 'multiply,normal,normal,normal';
}
export function mountInk(label, accent, spatial = false, hdr = true) {
  const restore = [];
  function keep(key, node = label) {
    const inline = node.getAttribute('style');
    const normalized = node.style.cssText;
    const v = node.style.getPropertyValue(key),
      priority = node.style.getPropertyPriority(key);
    restore.push(() => {
      if (v) node.style.setProperty(key, v, priority);
      else node.style.removeProperty(key);
      if (inline === null && !node.style.length && node.hasAttribute('style'))
        node.removeAttribute('style');
      // CSSOM edits also reserialize unrelated inline declarations.
      // Restore the author's exact spelling only when no other edit
      // occurred while this contact owned the paint property.
      else if (
        inline !== null &&
        node.style.cssText === normalized &&
        node.getAttribute('style') !== inline
      )
        node.setAttribute('style', inline);
    });
  }
  const plane = inkPlane(label, keep);
  const unmask = restore.splice(0).reverse();
  if (plane) {
    if (hdr) carrier(plane.style, accent);
    else plane.style.backgroundImage = 'var(--lg-ink-color,linear-gradient(currentColor,currentColor))';
  }
  if (spatial) {
    keep('--lg-ink-field');
    keep('--lg-ink-color');
  }
  keep('--lg-ink-floor');
  keep('--lg-ink-lit');
  let watcher;
  function reveal() {
    watcher?.disconnect();
    if (!undo.plane) return;
    undo.plane.remove();
    undo.plane = null;
    for (const fn of unmask) fn();
  }
  const undo = () => {
    reveal();
    while (restore.length) restore.pop()();
  };
  undo.plane = plane;
  if (plane) {
    // A framework can edit the original text after motion has settled.
    // Release the mask in the same microtask, before the next paint.
    watcher = new MutationObserver((records) => {
      if (
        !label.contains(plane) ||
        records.some(
          (r) =>
            r.type === 'characterData' ||
            [...r.addedNodes, ...r.removedNodes].some((n) => !n.hasAttribute?.('data-lg-glyph'))
        )
      )
        reveal();
    });
    watcher.observe(label, { childList: true, characterData: true, subtree: true });
  }
  return undo;
}
// All positions use the contact in viewport pixels. The content and
// material share a transform but can have different sizes and origins.
export function localPosition(field, source) {
  const b = source.getBoundingClientRect();
  if (!b.width || !b.height) return;
  const sx = b.width / parseFloat(source.style.width),
    sy = b.height / parseFloat(source.style.height);
  return lightPosition(
    field.r,
    (field.cx - b.left) / sx,
    (field.cy - b.top) / sy,
    sx / field.zoomX,
    sy / field.zoomY
  );
}

// Sample the original Oklab curve at the stops, then interpolate short
// segments in sRGB. Tighter spacing near currentColor protects saturated
// blue and nearly transparent ends. Eight stops share the light field's
// shader. A direct two-stop sRGB fade shifts blue glyphs by up to 29/255.
const inkStops = [35.8, 66.8, 83.8, 92.4, 97.2, 99.2]
  .map((t) => 'color-mix(in oklab,var(--lg-ink-lit),currentColor ' + t + '%) ' + t + '%')
  .join(',');
export function pressLamp(el, label) {
  let clear, style;
  function disable() {
    clear?.();
    clear = null;
    style = null;
  }
  function paint(profile, signal, power, hdr, field) {
    const accent = profile === 'accent';
    const standard = profile === 'standard';
    const key = profile + hdr + !!field;
    if (key !== style || (clear?.plane && !label.contains(clear.plane))) {
      disable();
      style = key;
      if (!standard) {
        el.style.background = 'white';
        el.style.mixBlendMode = 'normal';
      }
      if (label && (hdr || field)) clear = mountInk(label, accent, true, hdr);
    }
    if (!standard) {
      el.style.maskImage = field?.mask ?? 'none';
      el.style.zIndex = field ? '-1' : '2147483646';
      el.style.opacity = power * (accent ? 0.034 : 0.057);
    }
    if (!clear?.plane) return;
    const gain = 1 + signal * (accent ? 90.5 : 6);
    const value = clamp((gain ** (1 / 2.4) - 1) / ((accent ? 133 : 8) ** (1 / 2.4) - 1), 0, 1);
    const lit = accent ? 'rgb(0,' + Math.round(136 - 29 * clamp(signal * 5, 0, 1)) + ',255)' : 'white';
    if (hdr) {
      label.style.setProperty('--lg-ink-floor', 'rgba(255,255,255,' + (1 - value) + ')');
      label.style.setProperty('--lg-ink-lit', lit);
    }
    if (!field) return;
    const p = localPosition(field, clear.plane);
    if (!p) return;
    if (hdr) label.style.setProperty('--lg-ink-field', radial(p, value, true));
    const mix = clamp(signal, 0, 1);
    const center = accent
      ? lit
      : 'color-mix(in srgb,white ' + (mix * 100).toFixed(2) + '%,currentColor)';
    // Read the actual colour immediately after localPosition's layout
    // read. It can change during a hold. Keep the unbounded interpolation
    // for wide gamut, HDR carriers and the recorded blue accent.
    let stops = ',' + center;
    if (!hdr && !accent && getComputedStyle(clear.plane).color.startsWith('rgb')) {
      label.style.setProperty('--lg-ink-lit', center);
      stops = ' in srgb,var(--lg-ink-lit),' + inkStops;
    }
    label.style.setProperty('--lg-ink-color', 'radial-gradient(' + p + stops + ',currentColor 100%)');
  }
  return { paint, disable, remove: disable };
}
