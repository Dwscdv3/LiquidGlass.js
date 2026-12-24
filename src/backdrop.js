import { dropletGuard } from './optics.js';
let serial = 0;
// A CSS factor keeps the user's local material preference live during
// a press or a menu transition. It never blurs the label or the HDR crest.
const scaledBlur = (px) => px + 'px * var(--lg-blur-scale, 1)';
export const backdropBlur = (px) => 'blur(calc(' + scaledBlur(px) + '))';

// Match CSS inheritance, calc() and media queries without polling styles or
// watching the entire document. The invisible box is 1..4 CSS px wide. Its
// width only changes at a sampling boundary, even during a CSS transition.
// Do not resize the zero-sized SVG that defines the backdrop filters.
const blurSteps = [2, 7, 14];
const samplesPerPixel = [Infinity, 1, 0.625, 0.4];
export function observeBlur(parent, observer, blur) {
  const probe = document.createElement('span');
  probe.setAttribute('aria-hidden', 'true');
  // An unregistered CSS factor can divide two lengths. Resolve em, ch
  // and lh against the same font as the actual backdrop-filter.
  probe.style.cssText =
    'all:initial;font:inherit;position:absolute;top:0;left:0;height:0;contain:strict;visibility:hidden;pointer-events:none';
  function set(px) {
    const steps = blurSteps.map(
      (t) => 'clamp(0px,round(down,' + scaledBlur(px) + ' / ' + t + ',1px),1px)'
    );
    probe.style.width = 'calc(1px + ' + steps.join(' + ') + ')';
  }
  set(blur);
  parent.append(probe);
  observer.observe(probe);
  let delivered = 0;
  return {
    set,
    record(entries) {
      for (const entry of entries)
        if (entry.target === probe) delivered = Math.round(entry.contentRect.width);
    },
    // Read alongside the owner's existing layout measurements. A hidden
    // dialog prepared at idle has no offsetWidth, but has a computed width.
    limit(appliedBlur) {
      const width = Math.round(parseFloat(getComputedStyle(probe).width));
      // A synchronous refresh can sample band B between two writes that
      // leave the probe back at A. Re-arm only this probe if the observer
      // still remembers A, or it will see no change and leave B installed.
      if (delivered && delivered !== width) {
        observer.unobserve(probe);
        observer.observe(probe);
        delivered = 0;
      }
      // Persistent panels put their probe beside the scroll container so
      // :empty and replaceChildren() still work. Its parent tracks inherited
      // changes. Respect a different blur on the panel itself at refresh.
      if (Number.isFinite(appliedBlur)) {
        const band = blurSteps.findIndex((threshold) => appliedBlur < threshold);
        return band < 0 ? samplesPerPixel.at(-1) : samplesPerPixel[band];
      }
      return samplesPerPixel[width - 1] ?? Infinity;
    },
    remove: () => probe.remove(),
  };
}
const ns = 'http://www.w3.org/2000/svg';
// A pull-down transitions between this curve and identity. A contrast()
// approximation also lifts reds and dulls the brightest blue samples.
const blackFloor = [
  0.1, 0.102, 0.111, 0.18, 0.243, 0.307, 0.37, 0.434, 0.497, 0.56, 0.623, 0.686, 0.749, 0.812, 0.875,
  0.938, 1,
];
const floorCurve = blackFloor.join(' ');
function svg(tag, attrs) {
  const node = document.createElementNS(ns, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

// Match neutral contrast and the colour residual independently.
// The components are sRGB codes because the filter is explicitly sRGB.
function colorMatrix(gray, color, base, opaque = false) {
  const y = [0.2126, 0.7152, 0.0722];
  const rows = y.map((_, i) => [
    ...y.map((weight, j) => (i === j ? color : 0) + weight * (gray - color)),
    0,
    base,
  ]);
  rows.push(opaque ? [0, 0, 0, 0, 1] : [0, 0, 0, 1, 0]);
  return rows.flat().join(' ');
}

// Near-black fill deliberately compresses the first sRGB levels. The
// specular band still responds to the deeper, uncompressed colours.
// A button inside a separate backdrop root can be over transparent pixels.
// Let the rim mask supply coverage while the surface supplies the colour.
const buttonLight = colorMatrix(0.16, 0.8, 0.457, true);
const panelLight = colorMatrix(-0.55, 0.8, 0.62);

// Browsers can parse url() without rendering a displacement. Auto mode is
// deliberately conservative. A caller can opt in after visually verifying it.
export function autoLens() {
  const chromium =
    navigator.userAgentData?.brands?.some((b) => b.brand === 'Chromium') ||
    /(?:Chrome|Chromium)\//.test(navigator.userAgent);
  return chromium && CSS.supports('backdrop-filter', 'url(#lg)') ? 'svg' : 'css';
}

// Dark glass still composites its tone curve and reflection through the
// SVG filter when displacement is zero.
export const usesSvgFilter = (lens, refraction, dark) => lens === 'svg' && (refraction > 0 || dark);

export function makeBackdrop(root, dispersion = false, attachPane = true) {
  const id = 'liquid-optics-' + ++serial;
  const defs = svg('svg', {
    width: 0,
    height: 0,
    'aria-hidden': true,
    style: 'position:absolute;pointer-events:none',
  });
  const pad = dispersion ? dropletGuard : 0;
  const filter = svg('filter', {
    id,
    x: '0%',
    y: '0%',
    width: '100%',
    height: '100%',
    'color-interpolation-filters': 'sRGB',
  });
  if (pad) {
    filter.setAttribute('filterUnits', 'userSpaceOnUse');
    filter.setAttribute('x', -pad);
    filter.setAttribute('y', -pad);
  }
  const field = svg('feImage', {
    x: -pad,
    y: -pad,
    width: '100%',
    height: '100%',
    preserveAspectRatio: 'none',
    result: 'vector',
  });
  const offset = svg('feDisplacementMap', {
    in: 'SourceGraphic',
    in2: 'vector',
    scale: 0,
    xChannelSelector: 'A',
    yChannelSelector: 'G',
  });
  filter.append(field);
  // Split just the refracted part of a glyph near a held selector's rim.
  const offsets = [];
  const fields = [field];
  if (dispersion) {
    for (let i = 0; i < 3; i++) {
      const node = offset.cloneNode();
      if (i) {
        const band = field.cloneNode(false);
        band.setAttribute('result', 'vector' + i);
        fields.push(band);
        filter.append(band);
        node.setAttribute('in2', 'vector' + i);
      }
      offsets.push(node);
      const pass = svg('feColorMatrix', {
        type: 'matrix',
        result: 'band' + i,
        values: Array.from({ length: 20 }, (_, j) => +(j === i * 6 || j === 18)).join(' '),
      });
      filter.append(node, pass);
    }
    filter.append(
      svg('feBlend', { mode: 'screen', in: 'band0', in2: 'band1', result: 'rg' }),
      svg('feBlend', { mode: 'screen', in: 'rg', in2: 'band2' })
    );
  } else {
    filter.append(offset);
    offsets.push(offset);
  }
  filter.lastElementChild.setAttribute('result', 'refracted');
  defs.append(filter);
  root.append(defs);
  const pane = document.createElement('span');
  pane.style.cssText = 'position:absolute;inset:0;border-radius:inherit;pointer-events:none;';
  pane.style.cornerShape = 'inherit';
  if (attachPane) root.append(pane);
  let amount = 0,
    gain = 1,
    lastWidth,
    lastHeight,
    lastVector;
  const displace = () => {
    for (const node of offsets) node.setAttribute('scale', 2 * amount * gain);
  };
  // An opaque lighten layer can make Chromium skip the underlying backdrop.
  // Lift just the near-black samples *after* displacement. Leave bright
  // coloured texture available to both sides of the specular crest.
  let transfer, matte, composite, floor;
  const apply = (lens, vector, refraction, blur, saturation, width, height, dark = false, coverage) => {
    // An enclosing superellipse with overflow clipping can suppress
    // Chromium's CSS mask on a backdrop-filter. Bound the filter itself
    // with the same coverage so the near-black floor cannot form a box.
    if (coverage && lens === 'svg' && !matte) {
      matte = field.cloneNode(false);
      matte.setAttribute('result', 'coverage');
      composite = svg('feComposite', { in2: 'coverage', operator: 'in' });
    }
    const clipped = coverage && lens === 'svg';
    if (clipped) {
      if (matte.getAttribute('href') !== coverage) matte.setAttribute('href', coverage);
      if (!matte.parentNode) filter.prepend(matte);
    } else {
      matte?.remove();
      composite?.remove();
    }
    if (dark && floor !== +dark) {
      if (!transfer) {
        transfer = svg('feComponentTransfer', { result: 'transmitted' });
        for (const component of 'RGB') transfer.append(svg('feFunc' + component, { type: 'table' }));
      }
      floor = +dark;
      const curve =
        floor === 1
          ? floorCurve
          : blackFloor.map((v, i) => (i / 16 + (v - i / 16) * floor).toFixed(5)).join(' ');
      for (const channel of transfer.children) channel.setAttribute('tableValues', curve);
    }
    if (dark && !transfer.parentNode)
      filter.insertBefore(transfer, composite?.parentNode ? composite : null);
    if (!dark) transfer?.remove();
    if (clipped && !composite.parentNode) filter.append(composite);
    const previous = amount;
    amount = lens === 'svg' ? refraction : 0;
    const warp = usesSvgFilter(lens, refraction, dark);
    // Clear the old scale even while the filter is detached. A later
    // switch to dark glass can reactivate it with the same zero amount.
    if (previous !== amount) displace();
    if (warp) {
      if (lastVector !== vector) {
        // Percentages here resolve against the zero-size SVG on Chromium.
        // An empty vector texture would shift the entire backdrop diagonally.
        apply.resize(width ?? root.clientWidth, height ?? root.clientHeight);
        fields.forEach((node, i) => {
          const href = dispersion ? vector[i] : vector;
          if (node.getAttribute('href') !== href) node.setAttribute('href', href);
        });
        lastVector = vector;
      } else if (width && height) {
        apply.resize(width, height);
      }
    }
    const effects =
      [
        blur > 0 ? backdropBlur(blur) : '',
        saturation !== 1 ? 'saturate(' + saturation + ')' : '',
        warp ? 'url("#' + id + '")' : '',
      ]
        .filter(Boolean)
        .join(' ') || 'none';
    pane.style.backdropFilter = effects;
    pane.style.webkitBackdropFilter = effects;
  };
  // Colour the reflection from the *displaced* sample. Adding the light
  // in this filter keeps it registered with the glass at fractional DPI.
  // Blending on a CSS sibling can also suppress Chromium's backdrop.
  let tone, crest;
  function reflect(mask, source, light, boost) {
    if (!mask || !boost) {
      crest?.forEach((node) => node.remove());
      return;
    }
    const end = composite?.parentNode ? composite : null;
    // Half strength in the matrix leaves room for out-of-range colours
    // until the arithmetic composite at the end.
    crest ??= [
      svg('feImage', { x: 0, y: 0, result: 'crest', preserveAspectRatio: 'none' }),
      svg('feColorMatrix', { in: source, type: 'matrix', result: 'light' }),
      svg('feComposite', { in: 'light', in2: 'crest', operator: 'in', result: 'reflection' }),
      svg('feComposite', { in: 'transmitted', in2: 'reflection', operator: 'arithmetic', k2: 1 }),
    ];
    if (crest[0].getAttribute('href') !== mask) {
      crest[0].setAttribute('width', lastWidth);
      crest[0].setAttribute('height', lastHeight);
      crest[0].setAttribute('href', mask);
    }
    if (crest[1].getAttribute('in') !== source) crest[1].setAttribute('in', source);
    if (crest[1].getAttribute('values') !== light) crest[1].setAttribute('values', light);
    if (+crest[3].getAttribute('k3') !== boost) crest[3].setAttribute('k3', boost);
    if (!crest[0].parentNode) for (const node of crest) filter.insertBefore(node, end);
  }
  apply.rim = (mask, strength) => reflect(mask, 'refracted', buttonLight, 2 * strength);
  // The recording carries more chromatic than achromatic contrast.
  // A separate CSS saturate() would truncate the green and blue channels
  // before the dark wash.
  apply.tone = (profile, mask) => {
    if (!profile) {
      tone?.remove();
      reflect(null);
      return;
    }
    const { gray, color, base } = profile;
    tone ??= svg('feColorMatrix', { type: 'matrix', result: 'transmitted' });
    tone.setAttribute('values', colorMatrix(gray, color, base / 255));
    const end = composite?.parentNode ? composite : null;
    if (!tone.parentNode) filter.insertBefore(tone, end);
    reflect(mask, 'transmitted', panelLight, 2);
  };
  // Only the folded rim needs the softened backdrop. Leave the centre
  // transparent so the browser can draw the original scaled DOM and SVG.
  apply.softenRim = (mask, sigma) => {
    pane.style.maskImage = 'linear-gradient(black,black),url("' + mask + '")';
    pane.style.maskSize = '100% 100%';
    pane.style.maskComposite = 'exclude';
    pane.style.backdropFilter += ' blur(' + sigma.toFixed(3) + 'px)';
  };
  // Combine displacement vectors before sampling the live backdrop. There
  // is still only one displaced image per colour, even mid-transition.
  const blends = new Map();
  function variant(name, vectors) {
    let channels = blends.get(name);
    if (!vectors) {
      channels?.forEach(({ image, mix }) => {
        image.remove();
        mix.remove();
      });
      blends.delete(name);
      return;
    }
    if (!channels) {
      channels = fields.map((field, i) => {
        const image = field.cloneNode(false);
        image.setAttribute('result', name + i);
        const mix = svg('feComposite', {
          in2: name + i,
          operator: 'arithmetic',
          result: name + 'Blend' + i,
        });
        offsets[i].before(image, mix);
        return { image, mix };
      });
      blends.set(name, channels);
    }
    channels.forEach(({ image }, i) => {
      image.setAttribute('width', lastWidth + 2 * pad);
      image.setAttribute('height', lastHeight + 2 * pad);
      if (image.getAttribute('href') !== vectors[i]) image.setAttribute('href', vectors[i]);
    });
    let last;
    return (base, fraction) => {
      const changed = last !== fraction;
      last = fraction;
      return channels.map(({ mix }, i) => {
        if (changed) {
          mix.setAttribute('k2', 1 - fraction);
          mix.setAttribute('k3', fraction);
        }
        if (mix.getAttribute('in') !== base[i]) mix.setAttribute('in', base[i]);
        // Bypass both the unused texture and interpolation at either end.
        return fraction === 0 ? base[i] : fraction === 1 ? name + i : name + 'Blend' + i;
      });
    };
  }
  apply.alternate = (rest, moving) => {
    const travel = variant('moving', moving);
    const shrink = variant('rest', rest);
    const primary = fields.map((field) => field.getAttribute('result'));
    let lastTravel, lastShrink;
    const update = (weight, gap = 0) => {
      if (lastTravel === gap && lastShrink === weight) return;
      lastTravel = gap;
      lastShrink = weight;
      let sources = primary;
      if (travel) sources = travel(sources, gap);
      if (shrink) sources = shrink(sources, weight);
      offsets.forEach((offset, i) => {
        if (offset.getAttribute('in2') !== sources[i]) offset.setAttribute('in2', sources[i]);
      });
    };
    update(0);
    return travel || shrink ? update : null;
  };
  apply.gain = (value) => {
    if (gain === value) return;
    gain = value;
    if (amount) displace();
  };
  apply.resize = (w, h) => {
    if (lastWidth !== w) {
      lastWidth = w;
      if (pad) filter.setAttribute('width', w + 2 * pad);
      for (const node of fields) node.setAttribute('width', w + 2 * pad);
      matte?.setAttribute('width', w);
      crest?.[0].setAttribute('width', w);
    }
    if (lastHeight !== h) {
      lastHeight = h;
      if (pad) filter.setAttribute('height', h + 2 * pad);
      for (const node of fields) node.setAttribute('height', h + 2 * pad);
      matte?.setAttribute('height', h);
      crest?.[0].setAttribute('height', h);
    }
  };
  apply.pane = pane;
  apply.dispose = () => {
    defs.remove();
    pane.remove();
  };
  return apply;
}
