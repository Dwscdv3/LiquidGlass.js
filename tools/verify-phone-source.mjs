// Optional private comparison with the local portrait menu recording.
// A Python child pipes only the neutral test area to this process. No
// video frame, generated bitmap, title or local path is written to disk.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';

const file = process.argv.splice(2, 1)[0];
if (!file) throw Error('Expected a local menu recording as the first argument');
const width = 1125,
  height = 702,
  channel = width * height;
const raw = execFileSync(
  'python',
  [
    '-c',
    `
import sys
from importlib import import_module
from pathlib import Path
import numpy as np
sys.path.insert(0,'tools')
ref=import_module('phone-transfer')
images=ref.read(Path(sys.argv[1]))
for pair in ref.pairs:
    for pts in pair:
        # Quantize the neutral backdrop to an ordinary SDR web page.
        sys.stdout.buffer.write(np.clip(np.rint(images[pts]),0,255).astype('u1').tobytes())
`,
    file,
  ],
  { maxBuffer: 8 * channel, windowsHide: true }
);
assert.equal(raw.length, 8 * channel);
const css = (await readFile('dist/liquid-glass.css', 'utf8')).replace(/@font-face\s*{[^}]*}/g, '');
function background(n) {
  const source = new PNG({ width, height });
  for (let p = 0; p < channel; p++) {
    const i = 4 * p;
    source.data[i] = source.data[i + 1] = source.data[i + 2] = raw[2 * n * channel + p];
    source.data[i + 3] = 255;
  }
  return 'data:image/png;base64,' + PNG.sync.write(source).toString('base64');
}
function measure(im, n) {
  const data = PNG.sync.read(im);
  assert.equal(data.width, width);
  function error(x0, y0, x1, y1) {
    let square = 0,
      count = 0,
      diff = 0;
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const d = data.data[(y * width + x) * 4] - raw[(2 * n + 1) * channel + y * width + x];
        square += d * d;
        diff += d;
        count++;
      }
    return { rmse: +Math.sqrt(square / count).toFixed(3), bias: +(diff / count).toFixed(3) };
  }
  return {
    interior: error(744, 339, 999, 555),
    top: error(501, 155, 888, 181),
    bottom: error(450, 570, 978, 596),
  };
}
await browsers(async (browser, key) => {
  const page = await browser.newPage({
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: 3,
    colorScheme: 'dark',
    offline: true,
  });
  await page.route('**/*', (r) => r.abort());
  await page.setContent(`<!doctype html><html data-lg-theme="dark">
  <style>body{--lg-scale:1;margin:0;background:black}img{display:block;width:375px;height:234px}
  #more{position:absolute;right:16px;top:50px;border:0;background:none;border-radius:22px;padding:0;width:44px;height:44px}
  </style><body>
  <img alt="" id="scene">
  <button id="more" aria-label="More">•••</button>
  <div id="panel" hidden><button>1</button><hr><button>2</button><button>3</button></div>`);
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ path: 'dist/liquid-glass.global.js' });
  await page.evaluate(() => {
    window.menu = new LiquidGlassJS.GlassMenu(more, panel);
    menu.open();
    menu.surface.play(true, true);
    const box = menu.surface.frame.getBoundingClientRect();
    if (box.width !== 250 || box.height !== 150 || box.x !== 115 || box.y !== 50)
      throw Error('Menu reference bounds changed: ' + JSON.stringify(box));
  });
  const screen = () => page.screenshot({ clip: { x: 0, y: 0, width: 375, height: 234 } });
  const report = [];
  for (let n = 0; n < 4; n++) {
    await page.evaluate(async (src) => {
      scene.src = src;
      await scene.decode();
      menu.surface.back.gain(1);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    }, background(n));
    const on = measure(await screen(), n);
    await page.evaluate(() => menu.surface.back.gain(0));
    const off = measure(await screen(), n);
    report.push({ on, off });
    assert(on.interior.rmse < 1.3, 'Unexpected change in neutral interior');
    for (const side of ['top', 'bottom']) {
      const error = on[side].rmse;
      assert(error < 2.6 && error < 0.66 * off[side].rmse, side + ' ' + JSON.stringify(report.at(-1)));
    }
  }
  await mkdir('.test-output', { recursive: true });
  await writeFile('.test-output/' + key + '-phone-neutral.json', JSON.stringify(report));
  console.log(key, JSON.stringify(report));
  await page.close();
});
