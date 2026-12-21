import { readFile, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import assert from 'node:assert/strict';
const reference = JSON.parse(await readFile('test/phone-spot.json', 'utf8'));
const lut = Array.from(
  { length: 256 },
  (_, v) => 100 * (v < 11 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4)
);
const rms = (xs) => Math.sqrt(xs.reduce((a, x) => a + x * x, 0) / xs.length);
function sample(im, cx, cy) {
  const levels = [];
  for (let y = cy - 5; y < cy + 5; y++)
    for (let x = cx - 5; x < cx + 5; x++) {
      const i = (im.width * y + x) * 4;
      levels.push(
        0.2126 * lut[im.data[i]] + 0.7152 * lut[im.data[i + 1]] + 0.0722 * lut[im.data[i + 2]]
      );
    }
  levels.sort((a, b) => a - b);
  return +((levels[49] + levels[50]) / 2).toFixed(4);
}
const { url, server } = await serve();
try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({
      viewport: { width: 375, height: 545 },
      deviceScaleFactor: 3,
      colorScheme: 'dark',
    });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '/demo/phone-stage.html');
    await p.waitForFunction(() => window.trial);
    await p.evaluate(() => document.fonts.ready);
    const frames = {};
    const clip = { x: 108, y: 40, width: 267, height: 177 };
    for (const [time, target] of Object.entries(reference.values)) {
      await p.evaluate((t) => trial.seek('slide', t), +time / 600);
      const png = await p.screenshot({ clip });
      const im = PNG.sync.read(png);
      const actual = reference.points.map(([x, y]) => sample(im, (x - clip.x) * 3, (y - clip.y) * 3));
      if ([5167, 5418, 6241, 8377].includes(+time))
        await writeFile('.test-output/' + key + '-spot-' + time + '.png', png);
      frames[time] = { target, actual };
    }
    const errorsAll = Object.values(frames).flatMap(({ target, actual }) =>
      actual.map((a, i) => a - target[i])
    );
    const errorsLine = Object.values(frames).flatMap(({ target, actual }) =>
      actual.slice(0, 5).map((a, i) => a - target[i])
    );
    console.log(key, '8 patch error, 5 patch error', rms(errorsAll), rms(errorsLine));
    await writeFile('.test-output/' + key + '-spot.json', JSON.stringify(frames));
    assert(
      rms(errorsAll) < 0.17 && rms(errorsLine) < 0.16,
      'Excess menu light error vs. the measured patches'
    );
    assert.deepEqual(errors, []);
    await p.close();
  });
} finally {
  server.close();
}
