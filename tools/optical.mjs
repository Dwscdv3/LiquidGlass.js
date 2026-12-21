import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { PNG } from 'pngjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const { url, server } = await serve();
await mkdir('.test-output', { recursive: true });
export function diff(a, b, x0, y0, x1, y1) {
  let sum = 0,
    count = 0;
  const d = a.width / 400;
  for (let y = y0 * d; y < y1 * d; y++)
    for (let x = x0 * d; x < x1 * d; x++) {
      const i = 4 * (y * a.width + x);
      sum += Math.abs(a.data[i] - b.data[i]);
      count++;
    }
  return Math.round((sum / count) * 100) / 100;
}
try {
  await browsers(async (browser, key) => {
    for (const scale of [1, 2]) {
      const page = await browser.newPage({
        viewport: { width: 400, height: 250 },
        deviceScaleFactor: scale,
      });
      page.on('pageerror', (err) => console.error(err.message));
      await page.goto(url + '/test/optical.html');
      await page.waitForFunction(() => window.lens, undefined, { timeout: 3000 });
      const capture = async (label, props) => {
        await page.evaluate((p) => window.lens.set(p).state, props);
        await page.waitForTimeout(250);
        return PNG.sync.read(
          await page.screenshot({ path: '.test-output/' + key + '-' + label + scale + '.png' })
        );
      };
      const base = await capture('base', { lens: 'css' });
      const svg = await capture('svg', { lens: 'svg' });
      const blur = await capture('blur', { lens: 'css', blur: 4 });
      const auto = await capture('auto', { lens: 'auto', blur: 0 });
      const check = (e) => [
        diff(base, e, 120, 41, 280, 53),
        diff(base, e, 120, 80, 280, 120),
        diff(base, e, 45, 92, 61, 108),
      ];
      const result = { scale, svg: check(svg), blur: check(blur), auto: check(auto) };
      console.log(result);
      if (['chrome', 'edge', 'chromium'].includes(key)) {
        assert.ok(result.svg[1] < 1 && result.svg[2] > 40, 'displacement must only bend the rim');
        assert.ok(result.blur[1] > 40, 'blur should reach the centre');
        assert.deepEqual(result.auto, result.svg);
      }
      await writeFile(
        '.test-output/' +
          key +
          (process.env.GLASS_HEADED ? '-headed' : '') +
          '-optics' +
          scale +
          '.json',
        JSON.stringify(result, null, 2)
      );
      await page.close();
    }
  });
} finally {
  server.close();
}
