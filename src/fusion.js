import { sampleField, clamp, bend, rimSample, neutralRimLimit, writeVector } from './optics.js';
import { cornerGeometry } from './contour.js';

// Signed distance is positive inside. At the midpoint of a gap g the
// combined value is (spacing - g)/2. Differentiate the same smooth maximum
// to get the normal so the neck has its own continuous specular highlight.
export function join(a, b, spacing, out = {}, slope = 0) {
  if (!spacing || Math.abs(a.d - b.d) >= 2 * spacing) return a.d > b.d ? a : b;
  const t = 0.5 + (b.d - a.d) / (4 * spacing);
  // A shared bridge transmits the scene but has no continuous narrow
  // specular line. Fade just that line where the two normals oppose
  // each other, allowing it to return when both lobes become one face.
  const opposed = clamp((0.7 - a.nx * b.nx - a.ny * b.ny) / 0.8, 0, 1);
  const shoulder = clamp((Math.abs(2 * t - 1) - 0.12) / 0.63, 0, 1);
  const gate = 1 - opposed * (1 - shoulder * shoulder * (3 - 2 * shoulder));
  out.crest = gate * ((a.crest ?? 1) * (1 - t) + (b.crest ?? 1) * t);
  out.d = a.d + (b.d - a.d) * t + 2 * spacing * t * (1 - t);
  out.nx = a.nx + (b.nx - a.nx) * t;
  // The outward normal is the negative distance gradient. Include
  // the derivative of the join width in a tapered toolbar connection.
  out.ny = a.ny + (b.ny - a.ny) * t + 2 * slope * t * (1 - t);
  return out;
}

export function fusionContour(s, smoothing = 0.55) {
  const contour = { ...s, ...cornerGeometry(s.w, s.h, s.r, smoothing) };
  if (!s.matrix) return contour;
  const [a, b, c, d, x, y] = s.matrix,
    det = a * d - b * c;
  return {
    ...contour,
    cx: s.x + s.w / 2 + x,
    cy: s.y + s.h / 2 + y,
    ia: d / det,
    ib: -b / det,
    ic: -c / det,
    id: a / det,
  };
}

// Map the sample through the inverse of the very same matrix as the
// pressed button. Normals transform with the inverse transpose. This
// keeps the highlight tangent under independent axis scaling.
export function fusionField(s, x, y, out = {}) {
  out.crest = 1;
  if (!s.matrix) return sampleField(out, x - s.x, y - s.y, s.w, s.h, s.span, s.power);
  const dx = x - s.cx,
    dy = y - s.cy;
  sampleField(
    out,
    s.ia * dx + s.ic * dy + s.w / 2,
    s.ib * dx + s.id * dy + s.h / 2,
    s.w,
    s.h,
    s.span,
    s.power
  );
  const nx = s.ia * out.nx + s.ib * out.ny,
    ny = s.ic * out.nx + s.id * out.ny;
  return normalizeField(out, nx, ny);
}

function normalizeField(out, nx, ny) {
  const inv = 1 / (Math.sqrt(nx * nx + ny * ny) || 1);
  out.d *= inv;
  out.nx = nx * inv;
  out.ny = ny * inv;
  return out;
}

const lut = Float32Array.from({ length: 257 }, (_, i) => bend(i / 256) * 127.5);
// Taper the connection as it approaches the top/bottom arcs. The
// centre still separates at gap = spacing. Both width and derivative
// vanish continuously at the narrower control's extremes.
export function neckProfile(y, radius, spacing, out = {}) {
  const z = y / radius;
  const p = Math.max(0, 1 - z * z);
  const a = spacing * Math.sqrt(p);
  out.width = a * p;
  out.slope = (3 * a * z) / radius;
  return out;
}

// In the middle of a long, axis-aligned field (e.g. a search box) the
// distance and normal depend only on y. Exclude both shoulders and any
// neighbour close enough to alter even one row of the smooth union.
function flatSpan(contours, width, w, h, spacing) {
  if (
    width < 384 ||
    contours.some(
      (s) => s.matrix && (s.matrix[1] || s.matrix[2] || s.matrix[0] <= 0 || s.matrix[3] <= 0)
    )
  )
    return;
  const body = contours.reduce((a, b) => (a.w - a.h > b.w - b.h ? a : b));
  const cx = body.cx ?? body.x + body.w / 2;
  const cy = body.cy ?? body.y + body.h / 2;
  const half = ((body.w - body.h) * (body.matrix?.[0] ?? 1)) / 2;
  let left = cx - half,
    right = cx + half;
  // Each preceding join can raise the exterior field by spacing/2.
  // A normal under unequal scales can shorten its x distance by sy/sx.
  const reach = Math.max(cy, h - cy) + (2 + contours.length / 2) * spacing + 1;
  for (const other of contours) {
    if (other === body) continue;
    const x = other.cx ?? other.x + other.w / 2;
    const sx = other.matrix?.[0] ?? 1,
      sy = other.matrix?.[3] ?? 1;
    const extent = (other.w * sx) / 2 + reach * Math.max(1, sx / sy);
    if (x < cx) left = Math.max(left, x + extent);
    else right = Math.min(right, x - extent);
  }
  const from = Math.max(0, Math.ceil((left * width) / w));
  const to = Math.min(width, Math.floor((right * width) / w));
  if (to - from >= 64) return { from, to };
}

function repeatPixel(planes, base, span) {
  const index = base + span.from;
  for (const plane of planes) plane.fill(plane[index], index + 1, base + span.to);
}

// A capsule's distance comes from the signed x/y offsets to its medial
// segment. Precompute each axis once per map, including the inverse press
// transform. Keep the scalar evaluation order and precision: cancelling
// the half-width translations can flip a texel at a rounding boundary.
function capsuleAxis(count, size, origin, length, span, center, inverse) {
  const values = new Float64Array(count);
  const half = length / 2;
  for (let i = 0; i < count; i++) {
    const p = ((i + 0.5) * size) / count;
    const u = inverse == null ? p - origin - half : inverse * (p - center) + half - half;
    values[i] = Math.sign(u) * Math.max(0, Math.abs(u) - half + span);
  }
  return values;
}

function rasterField(s, width, height, w, h) {
  const scalar = (x, y, out) => fusionField(s, ((x + 0.5) * w) / width, ((y + 0.5) * h) / height, out);
  const { span, matrix, ia, id } = s;
  if (s.power !== 2 || span !== Math.min(s.w, s.h) / 2 || (matrix && (matrix[1] || matrix[2])))
    return scalar;
  const columns = capsuleAxis(width, w, s.x, s.w, span, s.cx, ia);
  const rows = capsuleAxis(height, h, s.y, s.h, span, s.cy, id);
  return (x, y, out) => {
    const u = columns[x],
      v = rows[y];
    // On the medial segment use the same tie-break as sampleField.
    if (!u && !v) return scalar(x, y, out);
    const len = Math.sqrt(u * u + v * v);
    out.crest = 1;
    out.d = span - len;
    out.nx = u / len;
    out.ny = v / len;
    return matrix ? normalizeField(out, ia * out.nx, id * out.ny) : out;
  };
}

export function paintFusion(
  coverage,
  reflection,
  displacement,
  width,
  height,
  w,
  h,
  scale,
  shapes,
  spacing,
  bezel,
  smoothing = 0.55,
  dark = false,
  taper = false,
  { rimScale = 1, rimAA = 0 } = {}
) {
  const contours = shapes.map((s) => fusionContour(s, smoothing));
  const fields = contours.map((s) => rasterField(s, width, height, w, h));
  const first = fields[0],
    count = contours.length;
  // Vertical symmetry of horizontally aligned controls saves a second
  // evaluation of the field. Rim lighting remains directional on each half.
  const mirror = contours.every(
    (s) =>
      (!s.matrix || (!s.matrix[1] && !s.matrix[2] && !s.matrix[5])) && Math.abs(s.y * 2 + s.h - h) < 1e-6
  );
  const radius =
    taper && mirror && count === 2
      ? Math.min(...shapes.map((s) => s.h * (s.matrix?.[3] ?? 1))) * 0.5
      : 0;
  const neck = { width: spacing, slope: 0 };
  const rows = mirror ? Math.ceil(height / 2) : height;
  const rimLimit = dark ? Math.min(13, neutralRimLimit(rimScale, rimAA)) : 13;
  const span = flatSpan(contours, width, w, h, spacing);
  const bytes = span && [coverage, reflection, displacement];
  const planes =
    span && bytes.every((b) => b.byteOffset % 4 === 0)
      ? bytes.map((b) => new Uint32Array(b.buffer, b.byteOffset, width * height))
      : null;
  const start = planes ? span.from : -1;
  const a = { d: 0, nx: 0, ny: 0, crest: 1 },
    b = { d: 0, nx: 0, ny: 0, crest: 1 };
  for (let y = 0; y < rows; y++) {
    const py = ((y + 0.5) * h) / height,
      reflected = height - 1 - y;
    if (radius) neckProfile(py - h / 2, radius, spacing, neck);
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      let f = first(x, y, a);
      for (let k = 1; k < count; k++) {
        const g = fields[k](x, y, f === a ? b : a);
        f = join(f, g, neck.width, f, neck.slope);
      }
      const d = f.d;
      const alpha = clamp(0.5 + d * scale, 0, 1);
      // A zero gradient at pinch-off mustn't cause a one-pixel bright streak.
      const normalizer = 1 / Math.max(0.33, Math.sqrt(f.nx * f.nx + f.ny * f.ny));
      const dx = f.nx * normalizer,
        dy = f.ny * normalizer;
      const offset = lut[clamp(Math.round((d / bezel) * 256), 0, 256)];
      // The fill and the filter use alpha. Store the permission for the
      // live specular line in luminance, sharing the same neck geometry
      // and texture. The wide press beam lights both shoulders of the
      // neck. Attenuate this brighter line twice to avoid an interior
      // arc, while keeping the resting reflection and the broad wash.
      const gate =
        alpha && d < 4 * rimScale
          ? Math.round(255 * f.crest * f.crest * clamp(4 - d / rimScale, 0, 1))
          : 0;
      coverage[i] = coverage[i + 1] = coverage[i + 2] = gate;
      coverage[i + 3] = Math.round(255 * alpha);
      writeVector(displacement, i, dx * offset, dy * offset);
      if (alpha && d < rimLimit)
        reflection[i + 3] = Math.round(
          255 * alpha * rimSample(d, dx, dy, dark, false, f.crest, rimScale, rimAA)
        );
      if (mirror && reflected !== y) {
        const j = (reflected * width + x) * 4;
        coverage[j] = coverage[j + 1] = coverage[j + 2] = gate;
        coverage[j + 3] = coverage[i + 3];
        writeVector(displacement, j, dx * offset, -dy * offset);
        if (alpha && d < rimLimit)
          reflection[j + 3] = Math.round(
            255 * alpha * rimSample(d, dx, -dy, dark, false, f.crest, rimScale, rimAA)
          );
      }
      if (x === start) {
        repeatPixel(planes, y * width, span);
        if (mirror && reflected !== y) repeatPixel(planes, reflected * width, span);
        x = span.to - 1;
      }
    }
  }
}
