import test from 'node:test';
import assert from 'node:assert/strict';
import { fusionContour, fusionField, join, neckProfile, paintFusion } from '../src/fusion.js';
import { bend, clamp, rimSample, writeVector } from '../src/optics.js';
import { rimMetrics } from '../src/metrics.js';

// Use the independent point-query path for all samples, including the
// medial segment and the transparent region around a moving silhouette.
test('Capsule maps agree byte for byte with scalar sampling across a press and a toolbar split', () => {
  const lut = Float32Array.from({ length: 257 }, (_, i) => bend(i / 256) * 127.5);
  const pill = { x: 4, y: 8.5, w: 79, h: 64, r: 32 };
  const button = { x: 92, y: 8.5, w: 64, h: 64, r: 32 };
  const press = { ...pill, matrix: [1.143, 0, 0, 0.93, 2.43, 0] };
  const ellipse = { ...button, matrix: [1, 0, 0, 0.593, -9.33, 0] };
  const vertical = { x: 44, y: 3.25, w: 27.5, h: 63, r: 13.75 };
  const skew = { ...button, matrix: [1, 0.07, -0.04, 1, -13, 2.84] };
  const w = 167,
    h = 81,
    spacing = 19,
    bezel = 12;
  for (const [shapes, scale, dark, taper, mirror] of [
    [[pill, button], 1, true, false, true],
    [[press, ellipse], 1.25, true, true, true],
    [[ellipse, pill], 1.5, false, true, true],
    [[vertical, skew], 1.75, false, false, false],
    [[press, vertical, { ...button, r: 10 }], 2, true, false, false],
  ]) {
    const width = Math.round(w * scale),
      height = Math.round(h * scale);
    const { rimScale, rimAA } = rimMetrics(1.125, scale);
    const fields = shapes.map((s) => fusionContour(s));
    const radius = Math.min(...shapes.map((s) => s.h * (s.matrix?.[3] ?? 1))) / 2;
    const plane = () => new Uint8ClampedArray(width * height * 4);
    const coverage = plane(),
      reflection = plane(),
      displacement = plane();
    paintFusion(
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
      0.55,
      dark,
      taper,
      { rimScale, rimAA }
    );
    const vector = new Uint8ClampedArray(4);
    for (let y = 0; y < height; y++) {
      const row = mirror ? Math.min(y, height - y - 1) : y;
      const py = ((row + 0.5) * h) / height;
      const neck = taper ? neckProfile(py - h / 2, radius, spacing) : { width: spacing, slope: 0 };
      for (let x = 0; x < width; x++) {
        const px = ((x + 0.5) * w) / width;
        const { d, nx, ny, crest } = fields
          .map((s) => fusionField(s, px, py))
          .reduce((a, b) => join(a, b, neck.width, {}, neck.slope));
        const alpha = clamp(0.5 + d * scale, 0, 1);
        const gate = alpha ? Math.round(255 * crest * crest * clamp(4 - d / rimScale, 0, 1)) : 0;
        const inv = 1 / Math.max(0.33, Math.sqrt(nx * nx + ny * ny));
        const dx = nx * inv,
          dy = (row === y ? ny : -ny) * inv;
        const light =
          d < 13
            ? Math.round(255 * alpha * rimSample(d, dx, dy, dark, false, crest, rimScale, rimAA))
            : 0;
        const offset = lut[clamp(Math.round((d / bezel) * 256), 0, 256)];
        writeVector(vector, 0, dx * offset, dy * offset);
        const i = (y * width + x) * 4;
        if (coverage[i + 3] !== Math.round(255 * alpha) || reflection[i + 3] !== light)
          assert.fail(`Incorrect coverage or reflection at ${x},${y} scale ${scale}`);
        for (let c = 0; c < 4; c++) {
          if (displacement[i + c] !== vector[c] || (c < 3 && coverage[i + c] !== gate))
            assert.fail(`Incorrect displacement or crest at ${x},${y} scale ${scale}`);
        }
      }
    }
  }
});

test('A wide press suppresses the inner arc without dimming the exterior crest', () => {
  // Geometry from verify-edges at 1x after holding the first button.
  // The midpoint already has a zero gate. The residual line was two
  // pixels inside the pressed lobe, where the crest mask is still visible.
  const width = 260,
    height = 74;
  const shapes = [
    { x: 13, y: 7, w: 116, h: 60, r: 30, matrix: [1.193, 0, 0, 1.193, 0, 0] },
    { x: 143, y: 7, w: 116, h: 60, r: 30 },
  ];
  const plane = () => new Uint8ClampedArray(width * height * 4);
  const cover = plane();
  paintFusion(
    cover,
    plane(),
    plane(),
    width,
    height,
    width,
    height,
    1,
    shapes,
    9,
    12,
    0.55,
    true,
    false,
    rimMetrics(1.375, 1)
  );
  const inside = 4 * (36 * width + 138);
  assert.equal(cover[inside + 3], 255);
  assert.ok(cover[inside] <= 32);
  assert.equal(cover[4 * (36 * width + 3)], 255);
});
