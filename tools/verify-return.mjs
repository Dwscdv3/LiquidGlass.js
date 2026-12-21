// Match the fixed camera crop in phone-return.py at all recorded ticks.
// This checks geometry and white-relative luminance. Live HDR compositor
// continuity needs window-menu.mjs because taking a screenshot forces paint.
import { readFile, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import assert from 'node:assert/strict';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
const records = JSON.parse(await readFile('test/phone-return.json', 'utf8'));
const lut = Array.from(
  { length: 256 },
  (_, v) => 100 * (v < 11 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4)
);
const avg = (a) => a.reduce((n, b) => n + b, 0) / a.length;
function read(png, x0, y0) {
  const { width, height, data } = PNG.sync.read(png);
  let n = 0,
    full = 0,
    total = 0,
    light = 0,
    ix = 0,
    iy = 0,
    peak = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const dx = x + 0.5 - x0,
        dy = y + 0.5 - y0;
      const k = 4 * (y * width + x);
      const value = 0.2126 * lut[data[k]] + 0.7152 * lut[data[k + 1]] + 0.0722 * lut[data[k + 2]];
      if (Math.hypot(dx, dy) < 0.9 * 66) {
        n++;
        if (value > 0.45) full++;
        total += Math.min(4, value);
      }
      if (Math.abs(dx) < 44 && dy >= -50 && dy < 34) {
        const v = Math.max(0, value - 6);
        light += v;
        ix += v * dx;
        iy += v * dy;
        peak = Math.max(peak, value);
      }
    }
  return {
    coverage: full / n,
    mean: total / n,
    symbol: light > 50 ? [ix / light / 3, iy / light / 3, light / 9 / 94, peak] : [],
  };
}
const { url, server } = await serve();
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({
      viewport: { width: 375, height: 544 },
      deviceScaleFactor: 3,
      colorScheme: 'dark',
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '/demo/phone-stage.html');
    await page.waitForFunction(() => window.trial);
    await page.evaluate(async () => {
      await document.fonts.ready;
      trial.seek('menu', 1.95);
    });
    const b = await page.locator('#more').boundingBox();
    const cx = b.x + b.width / 2,
      cy = b.y + b.height / 2;
    const clip = { x: Math.floor(cx - 26), y: Math.floor(cy - 26), width: 52, height: 52 };
    const report = {};
    for (const [origin, run] of Object.entries(records)) {
      const points = (report[origin] = []);
      for (const [step, coverage, mean, , , symbol] of run) {
        await page.evaluate((t) => trial.seek('menu', t), (+origin + step) / 600);
        const actual = read(await page.screenshot({ clip }), (cx - clip.x) * 3, (cy - clip.y) * 3);
        points.push({ step, actual, coverage, mean, symbol });
      }
      const moving = points.filter((p) => p.symbol.length);
      const tail = points.filter((p) => p.step > 207);
      const data = {
        frames: points.length,
        covered: avg(points.map((p) => Math.abs(p.actual.coverage - p.coverage))),
        material: avg(points.map((p) => Math.abs(p.actual.mean - p.mean))),
        icon: avg(
          moving.map((p) =>
            p.actual.symbol.length
              ? Math.hypot(p.actual.symbol[0] - p.symbol[0], p.actual.symbol[1] - p.symbol[1])
              : 10
          )
        ),
        power: avg(moving.map((p) => Math.abs((p.actual.symbol[2] || 0) - p.symbol[2]))),
        minInk: Math.min(...tail.map((p) => p.actual.symbol[2] || 0)),
        minCover: Math.min(...tail.map((p) => p.actual.coverage)),
      };
      console.log(key, origin, JSON.stringify(data));
      assert(data.covered < 0.06 && data.material < 0.19, 'The returning lobe lost its black floor');
      assert(
        data.icon < 1.1 && data.power < 2.9,
        'The icon no longer follows its recorded position or energy'
      );
      assert(data.minCover > 0.94 && data.minInk > 19, 'Missing frame during the symbol handoff');
    }
    await writeFile('.test-output/' + key + '-return.json', JSON.stringify(report));
    await page.close();
    assert.deepEqual(errors, []);
  });
} finally {
  server.close();
}
