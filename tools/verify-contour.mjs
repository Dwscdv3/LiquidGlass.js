// Measure the rendered edge, independent of the optical map implementation.
// Anti-aliasing mixes the boundary pixel, so count a mismatch at 50% coverage.
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { writeFile, mkdir } from 'node:fs/promises';
import { PNG } from 'pngjs';
import assert from 'node:assert/strict';
import { cornerGeometry } from '../src/contour.js';
import { fieldAt } from '../src/optics.js';

const { url, server } = await serve();
await mkdir('.test-output', { recursive: true });
async function measure(browser, key, scale) {
  const page = await browser.newPage({
    viewport: { width: 550, height: 420 },
    deviceScaleFactor: scale,
  });
  await page.goto(url + '/test/blank.html');
  await page.addStyleTag({
    content: `
  html,body{margin:0;background:white}
  #element{position:absolute;left:40px;top:40px}
  [data-liquid-glass]{background:black!important;box-shadow:none!important;}
  [data-liquid-glass] > *{visibility:hidden}
  `,
  });
  await page.evaluate(async () => {
    const { LiquidGlass } = await import('/src/liquid-glass.js');
    const el = document.createElement('div');
    el.id = 'element';
    document.body.append(el);
    window.lens = new LiquidGlass(el, { interactive: false });
  });
  const results = [];
  for (const [w, h, r, smoothing] of [
    [260, 180, 40, 0],
    [260, 180, 40, 0.55],
    [260, 180, 40, 1],
    [186, 208, 37, 0.55],
    [450, 354, 72, 0.55],
    [56, 56, 99, 0.55],
    [198, 54, 99, 0.55],
    [206, 68, 28, 0.55],
  ]) {
    const opts = await page.evaluate(
      ([width, height, radius, cornerSmoothing]) => {
        const { host, root, feedback } = lens;
        Object.assign(host.style, {
          width: width + 'px',
          height: height + 'px',
          borderRadius: radius + 'px',
        });
        lens.set({ cornerSmoothing });
        const glow = getComputedStyle(feedback.light);
        const surface = getComputedStyle(root);
        const field = getComputedStyle(lens.backdrop.pane);
        return [surface, field, glow].map((s) => [s.borderTopLeftRadius, s.cornerTopLeftShape]);
      },
      [w, h, r, smoothing]
    );
    assert.deepEqual(opts[0], opts[1]);
    assert.deepEqual(opts[0], opts[2]);
    const { span, power } = cornerGeometry(w, h, r, smoothing);
    const pixels = PNG.sync.read(
      await page.screenshot({ clip: { x: 40, y: 40, width: w, height: h }, caret: 'initial' })
    );
    let count = 0,
      max = 0,
      difference = 0,
      ideal = 0;
    const stride = pixels.width;
    for (let y = 0; y < pixels.height; y++)
      for (let x = 0; x < stride; x++) {
        if (
          Math.min(x + 0.5, stride - x - 0.5) / scale > span + 3 ||
          Math.min(y + 0.5, pixels.height - y - 0.5) / scale > span + 3
        )
          continue;
        const px = (x + 0.5) / scale,
          py = (y + 0.5) / scale;
        const dark = pixels.data[(y * stride + x) * 4] < 128;
        const distance = fieldAt(px, py, w, h, span, power).d;
        if (dark !== distance >= 0) {
          max = Math.max(max, Math.abs(distance));
          count++;
        }
        const round = fieldAt(px, py, w, h, Math.min(w / 2, h / 2, r), 2).d >= 0;
        if (dark !== round) difference++;
        if (distance >= 0 !== round) ideal++;
      }
    const row = { w, h, r, smoothing, scale, count, maxErrorCSS: +max.toFixed(3), difference, ideal };
    results.push(row);
    console.log(key, row.w, row.h, smoothing, scale, count, row.maxErrorCSS, difference);
  }
  await page.close();
  return results;
}
try {
  await browsers(async (browser, key) => {
    const all = [];
    for (const scale of [1, 2]) all.push(...(await measure(browser, key, scale)));
    await writeFile('.test-output/' + key + '-contour.json', JSON.stringify(all, null, 2));
    for (const row of all) {
      assert(
        row.maxErrorCSS < 0.5,
        'The optical map and the CSS corner disagree by half a CSS pixel ' + JSON.stringify(row)
      );
      if (row.w === 260 && row.smoothing > 0) {
        assert(
          row.difference > 50 * row.scale ** 2,
          'Missing shoulder difference ' + JSON.stringify(row)
        );
        assert(
          row.count < row.ideal * 0.42,
          'The rendered corner should be visibly closer to the expected contour than an arc'
        );
      }
    }
  });
} finally {
  server.close();
}
