// Raised lens. Distances, thickness and bezel are measured in CSS px.
export const clamp = (x, low, high) => Math.max(low, Math.min(x, high));

// Ease the surface normal to a flat centre. Snell's law in the
// normal section gives the lateral offset at the underside of the lens.
export function bend(t, ior = 1.5) {
  const s = (1 - clamp(t, 0, 1) ** 2) ** 1.5;
  const height = Math.sqrt(1 - s * s);
  return (0.78 + 0.22 * height) * Math.tan(Math.asin(s) - Math.asin(s / ior));
}

export function fieldAt(x, y, width, height, radius, power = 2) {
  return sampleField({}, x, y, width, height, radius, power);
}

// Reuse an output in hot loops that combine several contours per texel.
export function sampleField(out, x, y, width, height, radius, power = 2) {
  const u = x - width / 2,
    v = y - height / 2;
  const a = Math.abs(u) - width / 2 + radius,
    b = Math.abs(v) - height / 2 + radius;
  const ax = Math.max(0, a),
    ay = Math.max(0, b);
  if (power !== 2 && ax && ay) {
    const norm = (ax ** power + ay ** power) ** (1 / power);
    const gx = (ax / norm) ** (power - 1),
      gy = (ay / norm) ** (power - 1);
    const inv = 1 / Math.sqrt(gx * gx + gy * gy);
    out.d = (radius - norm) * inv;
    out.nx = Math.sign(u) * gx * inv;
    out.ny = Math.sign(v) * gy * inv;
    return out;
  }
  const len = Math.sqrt(ax * ax + ay * ay);
  const nx = len ? ax / len : +(a > b);
  const ny = len ? ay / len : +(a <= b);
  out.d = radius - len - Math.min(0, Math.max(a, b));
  out.nx = Math.sign(u) * nx;
  out.ny = Math.sign(v) * ny;
  return out;
}

// Static two-sided softbox reflection. A narrow rim and a wider, dimmer
// shoulder give the specular band structure even on an SDR display.
export function rim(d, nx, ny, dark = false, panel = false, crest = 1) {
  // Resting, black-backed iPhone controls. Roughly one CSS pixel wide,
  // with equal lobes at 135° and 315°. The returned value is sRGB coverage
  // above the local refracted colour, never a white HDR emitter.
  if (dark) {
    const facing = Math.min(1, Math.abs(nx + ny) * Math.SQRT1_2);
    // A resting button peaks ~1 source pixel inside at 3×. Its shoulder
    // falls off more slowly toward the centre. Panel edges were fitted
    // separately against the menu and popover, including their blur.
    const shoulder = panel && crest * (0.007 + 0.182 * facing) * Math.exp(-(((d - 0.48) / 0.44) ** 2));
    if (+panel === 1) return shoulder;
    const t = (d - 0.31) / (d < 0.31 ? 0.39 : 0.625);
    const button = crest * (0.007 + 0.185 * facing) * Math.exp(-t * t);
    return panel ? button + (shoulder - button) * panel : button;
  }
  const dot = -0.54 * nx - 0.842 * ny;
  const light = Math.pow(Math.abs(dot), 2.6) * (dot > 0 ? 1 : 0.82);
  const line = Math.exp(-(((d - 0.87) / (0.5 + 0.65 * light)) ** 2));
  const halo = Math.exp(-d * 0.43);
  return clamp(crest * (0.17 + 0.74 * light) * line + (0.045 + 0.15 * light) * halo, 0, 1);
}

// Two samples across the pixel in the surface-normal direction. Bring
// the peak slightly inside at low resolution so the clip can't erase
// the bright shoulder. Leave the ray, coverage and hue untouched.
export function rimSample(d, nx, ny, dark, panel, crest, scale, aa) {
  if (d >= 14 * scale) return 0;
  if (!aa || !dark) return rim(Math.max(0, d) / scale, nx, ny, dark, panel, crest);
  const a = Math.max(0, d - 0.81 * aa) / scale;
  const b = Math.max(0, d - 0.09 * aa) / scale;
  return 0.5 * (rim(a, nx, ny, dark, panel, crest) + rim(b, nx, ny, dark, panel, crest));
}

// Beyond d=2 both neutral Gaussians round to zero even at peak facing.
// Include the innermost AA sample. The SDR halo and droplet use different
// falloffs, so this bound only applies to the neutral button/panel rim.
export const neutralRimLimit = (scale, aa) => 2 * scale + 0.81 * aa;

// Keep every channel on the same side of the silhouette. Sampling outside
// the outermost texel can mirror a switch's green track into a second line.
// The positive slope of t - displacement keeps the image single valued.
export function selectorOffset(t) {
  const x = clamp(t, 0, 1);
  return x * (1 - x * x) ** 2;
}

// The first and last ten points of the Notes pull-down reveal a second
// copy of the blurred title and card text. The two bands independently
// constrain a steeper inward sampling curve than the small button lens.
// Keep the centre flat and leave the rest of the library's lens intact.
export function menuOffset(d, width, depth = 16.25) {
  const span = Math.min(depth, width / 2);
  return (1 - clamp(d / span, 0, 1)) ** 2;
}

// Buttons and segmented controls often share one geometry. Keep a small
// bounded cache of encoded assets, never the canvas or its DOM owners.
const cache = new Map();
let characters = 0;
const lut = Float32Array.from({ length: 1025 }, (_, i) => bend(i / 1024));

// feImage is colour-managed even when the filter specifies sRGB. In a
// wide-gamut compositor an RG vector mixes the two normals. Keep X in
// alpha and Y in neutral grey, which stays on the grey axis. For a flat
// Y choose even alpha so 50% grey survives 8-bit premultiplication.
// A fully transparent texel would lose Y during PNG encoding.
export function writeVector(map, i, dx, dy) {
  const y = Math.round(127.5 - dy);
  const x = 127.5 - dx;
  map[i] = map[i + 1] = map[i + 2] = y;
  map[i + 3] = Math.abs(dy) < 0.5 ? clamp(2 * Math.round(x * 0.5), 2, 254) : Math.max(2, Math.round(x));
}

// The straight sides have identical rows or columns outside the corners.
// Copy those texels directly. Include the full optical depth so sharp
// corners or an unusually wide bevel still get the correct edge normals.
export function paintMaps(
  map,
  mask,
  width,
  height,
  w,
  h,
  r,
  bezel,
  held = false,
  power = 2,
  frost,
  style = {}
) {
  const { neutralRim = style.dark, field, coverage, pull, rimScale = 1, rimAA = 0 } = style;
  // A symmetric outline needs only one quadrant of the expensive normal
  // field. The normals change sign across axes, so the light is still
  // directional. Freeform (arrow, retracting drop) fields are never mirrored.
  const span = style.ray ? Math.max(w, h) : Math.max(r, bezel, 14, pull ? (style.depth ?? 16.25) : 0);
  const cols = field ? width : Math.min(Math.ceil(width / 2), Math.ceil((span * width) / w) + 1);
  const rows = field ? height : Math.min(Math.ceil(height / 2), Math.ceil((span * height) / h) + 1);
  // On the upper-left quadrant a superellipse has gradient proportional
  // to (-ax^(p-1), -ay^(p-1)). Cache the two x powers per column; the y
  // powers are constant over a scanline. Straight edges and the medial
  // axis still use sampleField's tie-breaks, as do freeform contours.
  const terms =
    !field && !style.ray && power > 2 && r <= Math.min(w, h) / 2 ? new Float64Array(cols * 2) : null;
  if (terms) {
    for (let x = 0; x < cols; x++) {
      const px = ((x + 0.5) * w) / width;
      const ax = Math.max(0, Math.abs(px - w / 2) - w / 2 + r);
      terms[2 * x] = ax ** power;
      terms[2 * x + 1] = ax ** (power - 1);
    }
  }
  const vector32 = map && new Uint32Array(map.buffer, map.byteOffset, width * height);
  const mask32 = mask && new Uint32Array(mask.buffer, mask.byteOffset, width * height);
  const frost32 = frost && new Uint32Array(frost.buffer, frost.byteOffset, width * height);
  const out = { d: 0, nx: 0, ny: 0 };
  // A selector hands off to the underlying DOM just beyond the bend.
  // Otherwise retain the broad frosted interior of ordinary glass.
  const core = style.coreStart == null ? 0.5 : style.coreStart * bezel;
  const ramp = style.coreStart == null ? Math.max(7, bezel * 0.46) : 0.18 * bezel;
  function put(index, dx, dy, gloss, blur) {
    const i = index * 4;
    if (map) writeVector(map, i, dx, dy);
    if (mask) mask[i + 3] = gloss;
    if (frost) frost[i + 3] = blur;
  }
  const rimLimit =
    neutralRim && !held && !style.droplet ? neutralRimLimit(rimScale, rimAA) : 14 * rimScale;
  function light(d, nx, ny, alpha) {
    if (!mask || d >= rimLimit) return 0;
    if (style.droplet) {
      // A continuous crest around the ends, with less light at the
      // shoulders. The original top/bottom-only mask lost the end caps.
      const edge = Math.abs(d / rimScale - 0.55);
      const facing = 0.36 + 0.64 * (nx * nx - ny * ny) ** 2;
      return Math.round(255 * facing * Math.exp(-edge * 1.18));
    }
    return Math.round(
      255 *
        (held
          ? Math.abs(ny) ** 4 * (ny < 0 ? 1 : 0.8) * Math.exp(-Math.max(0, d / rimScale - 0.5) * 1.25)
          : alpha * rimSample(d, nx, ny, neutralRim, pull, 1, rimScale, rimAA))
    );
  }
  function fillRow(row) {
    const start = row + cols,
      end = row + width - cols;
    vector32?.fill(vector32[start - 1], start, end);
    mask32?.fill(mask32[start - 1], start, end);
    if (frost32) frost32.fill(frost32[start - 1], start, end);
  }
  for (let y = 0; y < rows; y++) {
    const py = ((y + 0.5) * h) / height;
    const ay = terms ? Math.max(0, Math.abs(py - h / 2) - h / 2 + r) : 0;
    const yp = ay && ay ** power,
      gy = ay && ay ** (power - 1);
    const row = y * width,
      other = (height - 1 - y) * width;
    for (let x = 0; x < cols; x++) {
      const px = ((x + 0.5) * w) / width;
      let d, nx, ny;
      if (yp && terms[2 * x]) {
        const sum = terms[2 * x] + yp,
          norm = sum ** (1 / power);
        const gx = terms[2 * x + 1],
          inv = 1 / Math.sqrt(gx * gx + gy * gy);
        // Restore norm^(p-1) for the distance; it cancels for unit normals.
        d = (((r - norm) * sum) / norm) * inv;
        nx = -gx * inv;
        ny = -gy * inv;
      } else ({ d, nx, ny } = field ? field(px, py) : sampleField(out, px, py, w, h, r, power));
      const alpha = coverage ? clamp(0.5 + (d * width) / w, 0, 1) : 1;
      if (coverage) coverage[(row + x) * 4 + 3] = Math.round(255 * alpha);
      let dx, dy;
      if (!map) {
        // Only the high-resolution reflection is needed on this pass.
        // ImageData starts clear, including the flat interior.
        if (d >= rimLimit) continue;
        dx = dy = 0;
      } else if (style.ray) {
        style.ray(out, px, py, d, nx, ny);
        dx = out.dx;
        dy = out.dy;
      } else {
        const t = clamp(d / bezel, 0, 1);
        let ray;
        if (held) ray = -selectorOffset(t);
        else if (pull) {
          ray = (style.offset ?? menuOffset)(d, Math.min(w, h), style.depth, ny);
          // The attached control gradually changes the shape of its edge lens.
          if (pull < 1) ray += (lut[Math.round(t * 1024)] - ray) * (1 - pull);
        } else ray = lut[Math.round(t * 1024)];
        const offset = ray * 127.5;
        dx = nx * offset;
        dy = ny * offset;
      }
      const q = frost ? clamp((d - core) / ramp, 0, 1) : 0;
      const blur = Math.round(255 * q * q * (3 - 2 * q));
      const shift = style.rimShift && ny > 0 ? style.rimShift * ny * ny : 0;
      const top = light(d + shift, nx, ny, alpha);
      put(row + x, dx, dy, top, blur);
      if (field) continue;
      const right = width - 1 - x;
      const across = held ? top : light(d, -nx, ny, alpha);
      const below = neutralRim && !held ? across : light(d, nx, -ny, alpha);
      const opposite = held ? below : neutralRim ? top : light(d, -nx, -ny, alpha);
      if (x !== right) put(row + right, -dx, dy, across, blur);
      if (row !== other) {
        put(other + x, dx, -dy, below, blur);
        if (x !== right) put(other + right, -dx, -dy, opposite, blur);
      }
    }
    if (2 * cols < width) {
      fillRow(row);
      if (row !== other) fillRow(other);
    }
  }
  for (let y = rows; y < height - rows; y++) {
    const row = y * width;
    vector32?.copyWithin(row, row - width, row);
    mask32?.copyWithin(row, row - width, row);
    frost32?.copyWithin(row, row - width, row);
  }
}

// CSS pixels. A transparent texel decodes to a full diagonal offset.
// Keep the ray field neutral beyond the glass for both fractional
// transforms and the short blur following dispersion. Four also maps
// exactly to whole texels at quarter-step display scales.
export const dropletGuard = 4;

// Keep the blur observer and the rasterizer on the same pixel budget.
export const mapDensity = (w, h, ratio, neutral) =>
  Math.min(ratio, neutral ? 3 : 2, Math.sqrt(600000 / (w * h)), 4096 / w, 4096 / h);
export const mapLength = (size, density) => Math.max(1, Math.round(size * density));

export function makeMaps(w, h, r, bezel, ratio, held = false, power = 2, frosted = false, style = {}) {
  // Keep the allocation bounded even for large panels and high DPR screens.
  const neutral = style.neutralRim ?? style.dark;
  const scale = mapDensity(w, h, ratio, neutral);
  const width = mapLength(w, scale),
    height = mapLength(h, scale);
  // Large feImages cost compositor time even on cache hits. Sample the
  // smooth displacement separately; downsampling an encoded PNG instead
  // would interpolate premultiplied displacement channels. Keep the
  // subpixel rim, freeform masks and dispersive lenses at native density.
  const fixedDensity = held || frosted || style.field || style.ray || style.vectorOnly;
  // A stationary panel without a backdrop lens needs only the native rim.
  const maskOnly = style.maskOnly && !fixedDensity;
  const vectorScale = fixedDensity || maskOnly ? scale : Math.min(scale, style.vectorScale ?? scale);
  const vw = mapLength(w, vectorScale),
    vh = mapLength(h, vectorScale);
  const split = vw !== width || vh !== height;
  const pad = style.ray ? Math.round(scale * dropletGuard) : 0;
  const shape = [
    pad,
    w,
    h,
    r,
    bezel,
    width,
    height,
    held,
    power,
    frosted,
    !!neutral,
    +(style.pull || 0),
    style.depth,
    style.rimScale,
    style.rimAA,
    style.rimShift,
    !!style.droplet,
    !!style.vectorOnly,
    style.coreStart,
    style.key,
  ].join('/');
  const key = (maskOnly ? 'rim/' : vw + '/' + vh + '/') + shape;
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return cached.maps;
  }
  // A CSS blur change can select a new vector density without changing
  // a single highlight texel. Look only in the existing bounded LRU,
  // and leave the maps still in use by other controls immutable.
  let mask;
  if (maskOnly || (style.vectorScale != null && !style.field)) {
    for (const item of cache.values()) {
      if (item.shape === shape) {
        mask = item.maps.mask;
        if (maskOnly) return { vector: '', mask };
        break;
      }
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = vw + 2 * pad;
  canvas.height = vh + 2 * pad;
  // The canvas is never presented. Keep these writes and PNG reads on the
  // CPU to avoid a synchronous GPU readback during the first animation.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('Cannot create a 2D canvas for the glass maps');
  const displacement = maskOnly ? null : ctx.createImageData(vw, vh);
  // The lens uses a single rim for all three colour channels and all
  // poses. Only encode a mask for the pose that actually displays it.
  const highlight = style.vectorOnly || mask ? null : ctx.createImageData(width, height);
  const frost = frosted ? ctx.createImageData(width, height) : null;
  const coverage = style.field ? ctx.createImageData(width, height) : null;
  paintMaps(
    displacement?.data,
    split ? null : highlight?.data,
    vw,
    vh,
    w,
    h,
    r,
    bezel,
    held,
    power,
    frost?.data,
    {
      ...style,
      coverage: coverage?.data,
    }
  );
  if (pad) {
    ctx.fillStyle = '#80808080';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  if (displacement) ctx.putImageData(displacement, pad, pad);
  const vector = displacement ? canvas.toDataURL() : '';
  if ((split && highlight) || (pad && (highlight || frost || coverage))) {
    canvas.width = width;
    canvas.height = height;
  }
  if (split && highlight)
    paintMaps(null, highlight.data, width, height, w, h, r, bezel, held, power, null, style);
  if (highlight) ctx.putImageData(highlight, 0, 0);
  const maps = { vector, mask: highlight ? canvas.toDataURL() : (mask ?? '') };
  if (frost) {
    ctx.putImageData(frost, 0, 0);
    maps.frost = canvas.toDataURL();
  }
  if (coverage) {
    ctx.putImageData(coverage, 0, 0);
    maps.coverage = canvas.toDataURL();
    // Transitional non-circular outlines are short lived.
    return maps;
  }
  cache.set(key, { shape, maps });
  characters += maps.vector.length + maps.mask.length + (maps.frost?.length || 0);
  while (cache.size > 32 || characters > 4000000) {
    const [id, { maps: item }] = cache.entries().next().value;
    cache.delete(id);
    characters -= item.vector.length + item.mask.length + (item.frost?.length || 0);
  }
  return maps;
}
