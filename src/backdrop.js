let serial = 0;
// A CSS factor keeps the user's local material preference live during
// a press or a menu transition. It never blurs the label or the HDR crest.
export const backdropBlur = (px) => 'blur(calc(' + px + 'px * var(--lg-blur-scale, 1)))';
const ns = 'http://www.w3.org/2000/svg';
function svg(tag, attrs) {
  const node = document.createElementNS(ns, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

// Match neutral contrast and the colour residual independently.
// The components are sRGB codes because the filter is explicitly sRGB.
function colorMatrix(gray, color, base) {
  const y = [0.2126, 0.7152, 0.0722];
  const rows = y.map((_, i) => [
    ...y.map((weight, j) => (i === j ? color : 0) + weight * (gray - color)),
    0,
    base,
  ]);
  rows.push([0, 0, 0, 1, 0]);
  return rows.flat().join(' ');
}

// Near-black fill deliberately compresses the first sRGB levels. The
// specular band still responds to the deeper, uncompressed colours.
const buttonLight = colorMatrix(0.16, 0.8, 0.457);
const panelLight = colorMatrix(-0.55, 0.8, 0.62);

// Browsers can parse url() without rendering a displacement. Auto mode is
// deliberately conservative. A caller can opt in after visually verifying it.
export function autoLens() {
  const chromium =
    navigator.userAgentData?.brands?.some((b) => b.brand === 'Chromium') ||
    /(?:Chrome|Chromium)\//.test(navigator.userAgent);
  return chromium && CSS.supports('backdrop-filter', 'url(#lg)') ? 'svg' : 'css';
}

export function makeBackdrop(root, dispersion = false, attachPane = true) {
  const id = 'liquid-optics-' + ++serial;
  const defs = svg('svg', {
    width: 0,
    height: 0,
    'aria-hidden': true,
    style: 'position:absolute;pointer-events:none',
  });
  const filter = svg('filter', {
    id,
    x: '0%',
    y: '0%',
    width: '100%',
    height: '100%',
    'color-interpolation-filters': 'sRGB',
  });
  const field = svg('feImage', {
    x: 0,
    y: 0,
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
  let transfer, matte, composite;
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
    if (dark && !transfer) {
      transfer = svg('feComponentTransfer', { result: 'transmitted' });
      for (const component of 'RGB')
        transfer.append(
          svg('feFunc' + component, {
            type: 'table',
            tableValues:
              '.100 .102 .111 .18 .243 .307 .37 .434 .497 .56 .623 .686 .749 .812 .875 .938 1',
          })
        );
    }
    if (dark && !transfer.parentNode)
      filter.insertBefore(transfer, composite?.parentNode ? composite : null);
    if (!dark) transfer?.remove();
    if (clipped && !composite.parentNode) filter.append(composite);
    const previous = amount;
    amount = lens === 'svg' ? refraction : 0;
    const warp = lens === 'svg' && (refraction > 0 || dark);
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
      if (previous !== amount) displace();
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
  apply.gain = (value) => {
    if (gain === value) return;
    gain = value;
    if (amount) displace();
  };
  // On a dark navigation plate, all light glyphs under the selector
  // acquire the accent, even if only part of a neighbouring icon is inside.
  // Remap before splitting RGB so the exposed parts retain their real colour.
  let ink;
  apply.accent = (color) => {
    if (!color) {
      ink?.remove();
      ink = undefined;
      for (const node of offsets) node.setAttribute('in', 'SourceGraphic');
      return;
    }
    if (!ink) {
      ink = svg('feComponentTransfer', { in: 'SourceGraphic', result: 'symbols' });
      for (const channel of 'RGB') ink.append(svg('feFunc' + channel, { type: 'table' }));
      filter.prepend(ink);
      for (const node of offsets) node.setAttribute('in', 'symbols');
    }
    for (let i = 0; i < 3; i++) {
      const v = color[i] / 255;
      ink.children[i].setAttribute(
        'tableValues',
        [0, 0.125, 0.25, 0.318, 0.25 + v * 0.28, 0.17 + v * 0.54, 0.07 + v * 0.77, 0.91 * v, v].join(' ')
      );
    }
  };
  apply.resize = (w, h) => {
    if (lastWidth !== w) {
      lastWidth = w;
      for (const node of fields) node.setAttribute('width', w);
      matte?.setAttribute('width', w);
      crest?.[0].setAttribute('width', w);
    }
    if (lastHeight !== h) {
      lastHeight = h;
      for (const node of fields) node.setAttribute('height', h);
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
