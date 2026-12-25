import { test } from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { fieldAt, bend, rim, clamp, selectorOffset, paintMaps, makeMaps } from '../src/optics.js';
import { cornerGeometry } from '../src/contour.js';
import { fusionContour, fusionField, paintFusion, join } from '../src/fusion.js';
import { deformation, pullVector } from '../src/motion.js';

function captureMaps(t) {
  // Capture the exact pixels given to the PNG encoder, before colour
  // management or premultiplication can obscure a channel mismatch.
  const stats = { allocations: 0, encodes: 0 };
  globalThis.document = {
    createElement() {
      let pixels;
      return {
        getContext: () => ({
          createImageData(w, h) {
            stats.allocations++;
            return { data: new Uint8ClampedArray(w * h * 4) };
          },
          putImageData: ({ data }) => (pixels = data),
        }),
        toDataURL() {
          stats.encodes++;
          assert.equal(pixels.length, this.width * this.height * 4);
          return createHash('sha256').update(pixels).digest('hex');
        },
      };
    },
  };
  t.after(() => delete globalThis.document);
  return stats;
}

test('a panel without refraction allocates and encodes only the original native rim', (t) => {
  const stats = captureMaps(t);
  const { span, power } = cornerGeometry(276, 721, 34);
  const draw = (options) =>
    makeMaps(276, 721, span, 24, 1.25, false, power, false, {
      neutralRim: true,
      rimScale: 1.375,
      rimAA: 0.8,
      ...options,
    });
  const rim = draw({ maskOnly: true, vectorScale: 0.4 });
  assert.equal(rim.vector, '');
  assert.ok(rim.mask);
  assert.equal(draw({ maskOnly: true }), rim);
  assert.deepEqual(stats, { allocations: 1, encodes: 1 });

  // A lens for the same outline must get its own vector and can reuse the rim.
  const split = draw({ vectorScale: 0.4 });
  assert.ok(split.vector);
  assert.equal(split.mask, rim.mask);
  assert.deepEqual(stats, { allocations: 2, encodes: 2 });

  // Force an independent, combined raster to compare all the mask bytes.
  const full = draw({ key: 'reference' });
  assert.ok(full.vector);
  assert.equal(full.mask, rim.mask);
  assert.deepEqual(draw({ key: 'reference', maskOnly: true }), rim);
  assert.equal(draw({ key: 'reference' }), full);
  assert.deepEqual(stats, { allocations: 4, encodes: 4 });
});

test('split rasters preserve the original rim and sample vectors directly at the requested size', (t) => {
  const stats = captureMaps(t);
  for (const [w, h, bezel, ratio, vectorScale, pull] of [
    [223, 60, 12, 1.5, 0.84, false],
    [406, 432, 24, 1.25, 0.5, true],
    [754, 546, 33, 1.5, 0.4, true],
    [312, 47, 14, 2, 0.72, false],
  ]) {
    const { span, power } = cornerGeometry(w, h, 36);
    const style = { neutralRim: true, pull, rimAA: 0.5, rimScale: 1.375 };
    const draw = (density, cap, frost = false) =>
      makeMaps(w, h, span, bezel, density, false, power, frost, { ...style, vectorScale: cap });
    const split = draw(ratio, vectorScale);
    const before = stats.encodes;
    const full = draw(ratio);
    assert.equal(stats.encodes, before + 2);
    assert.equal(split.mask, full.mask);
    assert.notEqual(split.vector, full.vector);
    assert.equal(split.vector, draw(vectorScale).vector);
    assert.equal(split, draw(ratio, vectorScale));
    assert.equal(full, draw(ratio, ratio + 1));
    const cached = stats.encodes;
    const medium = draw(ratio, (ratio + vectorScale) / 2);
    assert.equal(stats.encodes, cached + 1, 'changing blur should only encode a new vector');
    assert.equal(medium.mask, full.mask);
    assert.notEqual(medium.vector, full.vector);
    assert.notEqual(medium.vector, split.vector);
    assert.equal(draw(ratio, vectorScale), split);
    assert.equal(stats.encodes, cached + 1);
    assert.equal(draw(ratio, vectorScale, true), draw(ratio, undefined, true));
  }
});

test('Mirrored corners and straight sides match the full vector, rim and frost raster', () => {
  const lut = Float32Array.from({ length: 1025 }, (_, i) => bend(i / 1024));
  for (const [w, h, dpr, r, bezel, held = false, dark = false, pull = false] of [
    [1, 1, 1, 0, 1],
    [80, 80, 1, 40, 17],
    [138, 48, 2, 24, 13],
    [125, 73, 2, 36.5, 20, true],
    [63, 57, 1, 9, 24, true],
    [242.5, 160, 0.83, 27, 18],
    [180, 138, 1.6, 0, 12],
    [275, 75, 1.5, 28, 16],
    [944, 54, 1.25, 0, 29],
    [45, 309, 1.5, 12, 7],
    [425, 678, 1.35, 42, 26],
    [57, 92, 2, 3, 26],
    [338.4, 200.6, 0.7, 33.2, 13.4],
    [44, 44, 3, 22, 14, false, true],
    [187, 137, 1, 59, 32, false, true, true],
    [250, 150, 3, 28, 32, false, true, true],
    [83.5, 67, 1.6, 30, 18, true, true],
  ]) {
    const { span, power } = cornerGeometry(w, h, r);
    const width = Math.max(1, Math.round(w * dpr)),
      height = Math.max(1, Math.round(h * dpr));
    const vector = new Uint8ClampedArray(4 * width * height);
    const mask = new Uint8ClampedArray(vector.length);
    const frost = new Uint8ClampedArray(vector.length);
    paintMaps(vector, mask, width, height, w, h, span, bezel, held, power, frost, { dark, pull });
    const expected = new Uint8ClampedArray(4);
    for (let y = 0, i = 0; y < height; y++)
      for (let x = 0; x < width; x++, i += 4) {
        const { d, nx, ny } = fieldAt(
          ((x + 0.5) * w) / width,
          ((y + 0.5) * h) / height,
          w,
          h,
          span,
          power
        );
        const t = clamp(d / bezel, 0, 1);
        const distance = clamp(d / Math.min(16.25, w / 2, h / 2), 0, 1);
        const offset =
          (held ? -selectorOffset(t) : pull ? (1 - distance) ** 2 : lut[Math.round(t * 1024)]) * 127.5;
        expected[0] = Math.round(127.5 - offset * nx);
        expected[1] = Math.round(127.5 - offset * ny);
        expected[3] =
          d < 14
            ? Math.round(
                255 *
                  (held
                    ? Math.abs(ny) ** 4 * (ny < 0 ? 1 : 0.8) * Math.exp(-Math.max(0, d - 0.5) * 1.25)
                    : rim(Math.max(0, d), nx, ny, dark, pull))
              )
            : 0;
        const ramp = clamp((d - 0.5) / Math.max(7, bezel * 0.46), 0, 1);
        if (
          frost[i + 3] !== Math.round(255 * ramp * ramp * (3 - 2 * ramp)) ||
          vector[i] !== expected[1] ||
          vector[i + 1] !== expected[1] ||
          vector[i + 2] !== expected[1] ||
          vector[i + 3] < 2 ||
          Math.abs(vector[i + 3] - Math.max(2, expected[0])) > 1 ||
          (ny === 0 && vector[i + 3] % 2 !== 0) ||
          mask[i + 3] !== expected[3] ||
          mask[i] ||
          mask[i + 1] ||
          mask[i + 2]
        )
          assert.fail(`Unexpected texel at ${x},${y} for ${w} by ${h} DPR ${dpr}`);
      }
  }
});
test('axis powers match direct per-texel evaluation during a partial menu handoff', () => {
  for (const [w, h, r, scale] of [
    [165, 157, 30, 1],
    [221.5, 104, 32.5, 1.25],
    [186, 266, 34, 0.82],
    [42, 39, 12.5, 2],
  ]) {
    const { span, power } = cornerGeometry(w, h, r);
    const width = Math.round(w * scale),
      height = Math.round(h * scale);
    const draw = (field) => {
      const plane = () => new Uint8ClampedArray(width * height * 4);
      const vector = plane(),
        mask = plane(),
        frost = plane();
      paintMaps(vector, mask, width, height, w, h, span, 17, false, power, frost, {
        field,
        neutralRim: true,
        pull: 0.58,
        rimScale: 1.375,
        rimAA: 0.75,
      });
      return [vector, mask, frost];
    };
    const reference = draw((x, y) => fieldAt(x, y, w, h, span, power));
    draw().forEach((plane, i) =>
      assert(
        plane.every((v, j) => v === reference[i][j]),
        'Plane ' + i + ' at ' + scale
      )
    );
  }
});

test('Diagonal pull transforms the boundary and keeps its gradient perpendicular', () => {
  const radius = 28;
  for (const [dx, dy] of [
    [-85, 51],
    [66, 80],
    [35, -69],
    [8, 12],
    [60, 0],
    [0, 0],
  ]) {
    const matrix = deformation(1, ...pullVector(dx, dy, radius * 2), radius * 2, radius * 2);
    const s = fusionContour({ x: 96, y: 32, w: radius * 2, h: radius * 2, r: radius, matrix });
    const [a, b, c, d] = matrix;
    for (let t = 0; t < Math.PI * 2; t += 0.1) {
      const x = Math.cos(t),
        y = Math.sin(t);
      const point = fusionField(s, s.cx + radius * (a * x + c * y), s.cy + radius * (b * x + d * y));
      assert.ok(Math.abs(point.d) < 1e-9);
      assert.ok(Math.abs((-a * y + c * x) * point.nx + (-b * y + d * x) * point.ny) < 1e-9);
      assert.ok(Math.abs(Math.hypot(point.nx, point.ny) - 1) < 1e-9);
    }
  }
});
test('Fused coverage, highlights and displacements match a full evaluation for one to three controls', () => {
  const first = { x: 6, y: 16, w: 69, h: 40, r: 20 };
  const second = { x: 87, y: 16, w: 40, h: 40, r: 20 };
  const third = { x: 138, y: 12, w: 56, h: 48, r: 11 };
  const matrix = deformation(1, 0.68, 0.71, 40, 40);
  for (const shapes of [
    [first],
    [first, second],
    [first, second, third],
    [first, { ...second, matrix }, third],
    [third, { ...second, y: 22 }],
  ]) {
    const w = 208,
      h = 72,
      scale = 1.5,
      width = w * scale,
      height = h * scale,
      spacing = 15;
    const fields = shapes.map((s) => fusionContour(s));
    const pixels = () => new Uint8ClampedArray(4 * width * height);
    const cover = pixels(),
      mask = pixels(),
      map = pixels();
    paintFusion(cover, mask, map, width, height, w, h, scale, shapes, spacing, 12);
    const lut = Float32Array.from({ length: 257 }, (_, k) => bend(k / 256) * 127.5);
    for (let y = 0, i = 0; y < height; y++)
      for (let x = 0; x < width; x++, i += 4) {
        const { d, nx, ny, crest } = fields
          .map((s) => fusionField(s, ((x + 0.5) * w) / width, ((y + 0.5) * h) / height))
          .reduce((a, b) => join(a, b, spacing));
        const alpha = clamp(0.5 + d * scale, 0, 1),
          len = Math.max(0.33, Math.sqrt(nx * nx + ny * ny));
        const off = lut[clamp(Math.round((d / 12) * 256), 0, 256)];
        const shine =
          d < 13
            ? Math.round(255 * alpha * rim(Math.max(0, d), nx / len, ny / len, false, false, crest))
            : 0;
        const r = clamp(Math.round(127.5 - (nx / len) * off), 0, 255),
          g = clamp(Math.round(127.5 - (ny / len) * off), 0, 255);
        if (
          Math.abs(cover[i + 3] - Math.round(255 * alpha)) > 1 ||
          Math.abs(mask[i + 3] - shine) > 1 ||
          Math.abs(map[i + 3] - r) > 1 ||
          Math.abs(map[i + 1] - g) > 1 ||
          map[i] !== map[i + 1] ||
          map[i + 2] !== map[i + 1]
        )
          assert.fail(`Unexpected fusion texel at ${x},${y}`);
      }
  }
});

test('the specular line breaks at a neck while transmission, refraction and broad light stay present', () => {
  const w = 147,
    h = 81;
  const shapes = [
    { x: 4, y: 8.5, w: 64, h: 64, r: 32 },
    { x: 79, y: 8.5, w: 64, h: 64, r: 32 },
  ];
  const contours = shapes.map((s) => fusionContour(s));
  for (const dark of [false, true])
    for (const taper of [false, true]) {
      const layer = () => new Uint8ClampedArray(w * h * 4);
      const surface = layer(),
        light = layer(),
        lens = layer();
      paintFusion(surface, light, lens, w, h, w, h, 1, shapes, 23, 12, 0.55, dark, taper);
      const index = (x, y) => 4 * (y * w + x);
      const mid = index(73, 40);
      assert.equal(surface[mid + 3], 255);
      let crossed = false;
      for (let y = 0; y < 40; y++) {
        const j = index(73, y);
        if (surface[j + 3] < 200) continue;
        assert(Math.abs(lens[j + 1] - 128) > 6);
        assert(dark ? light[j + 3] === 0 : light[j + 3] > 3 && light[j + 3] < 60);
        crossed = true;
        break;
      }
      assert(crossed);
      assert(light[index(30, 9) + 3] > 28);
    }
  const a = fusionField(contours[0], 4, 40.5);
  assert.equal(join(a, a, 23).crest, 1);
  assert.equal(join(a, { d: -60, nx: 1, ny: 0 }, 23).crest, 1);
});

test('wide connected controls repeat only invariant columns of the scalar raster', () => {
  const body = { x: 88.75, y: 12, w: 912.5, h: 62, r: 31 };
  const left = { x: 15, y: 13, w: 60, h: 60, r: 30 };
  const right = { x: 1014, y: 13, w: 60, h: 60, r: 30 };
  const w = 1090,
    h = 86;
  for (const [dark, scale, shapes] of [
    [false, 1, [left, body, right]],
    [true, 1.5, [body, { ...right, matrix: [1.29, 0, 0, 1.1, -6, 0] }]],
    [true, 1, [left, { ...body, r: 12, matrix: [1.035, 0, 0, 0.93, 12, -4.5] }, right]],
    [false, 0.75, [{ ...left, matrix: [1.37, 0, 0, 0.86, 12, -3] }, body]],
    [true, 1, [{ ...left, x: 427.25 }, body, { ...right, x: 690.12 }]],
    [false, 1, [left, { ...body, matrix: [1, 0.02, -0.02, 1, 0, 0] }]],
  ]) {
    const width = Math.round(w * scale),
      height = Math.round(h * scale);
    function raster(offset) {
      // Unaligned byte views force the scalar implementation. Both paths
      // use the same dimensions, exact transforms and tapered neck.
      const planes = Array.from({ length: 3 }, () =>
        new Uint8ClampedArray(width * height * 4 + offset).subarray(offset)
      );
      paintFusion(...planes, width, height, w, h, scale, shapes, 12, 12, 0.55, dark, true, {
        rimScale: 1.375,
        rimAA: 1,
      });
      return planes;
    }
    const a = raster(4),
      b = raster(1);
    for (let i = 0; i < 3; i++)
      assert.equal(
        a[i].findIndex((v, j) => v !== b[i][j]),
        -1,
        'plane ' + i + ' differs'
      );
  }
});
