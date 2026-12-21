// Private comparison, optional. Feed neutral HTML the real coloured
// background in memory. Compare disjoint strips on the opposite sides
// of the bubble with the stationary recorded overlay. No images saved.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
const file = process.argv.splice(2, 1)[0];
if (!file) throw Error('Expected the landscape controls recording');
const width = 1038,
  height = 552,
  size = 3 * width * height;
const raw = execFileSync(
  'python',
  [
    '-c',
    `
from importlib import import_module
import numpy as np,sys
sys.path.insert(0,'tools')
for image in import_module('phone-color').read(sys.argv[1]):
    sys.stdout.buffer.write(np.clip(np.rint(image),0,255).astype('u1').tobytes())
`,
    file,
  ],
  { maxBuffer: 4 * size, windowsHide: true }
);
assert.equal(raw.length, 4 * size);
const css = (await readFile('dist/liquid-glass.css', 'utf8')).replace(/@font-face\s*{[^}]*}/g, '');
function background(index) {
  const image = new PNG({ width, height });
  for (let j = 0; j < width * height; j++) {
    raw.copy(image.data, 4 * j, size * index + 3 * j, size * index + 3 * j + 3);
    image.data[4 * j + 3] = 255;
  }
  return 'data:image/png;base64,' + PNG.sync.write(image).toString('base64');
}
function measure(data, index, fixed = null) {
  const img = PNG.sync.read(data);
  const rgb = (x, y) => {
    const off = width * (y - 144) + (x - 120);
    const k = off * 3 + index * size;
    return [0, 1, 2].map((j) => img.data[4 * off + j] - raw[k + j]);
  };
  const report = {};
  for (const green of [false, true]) {
    let count = 0,
      color = 0,
      square = 0;
    for (let t = 0; t < (green ? 156 : 90); t++) {
      // Use the test half of the bands in phone-color.py.
      if (Math.floor(t / 6) % 2 === 0) continue;
      for (let d = 5; d <= 42; d++) {
        const [r, g, b] = green ? rgb(726 + t, 546 - d) : rgb(309 + d, 369 + t);
        color += (green ? g - (r + b) / 2 : b - r) ** 2;
        square += r * r + g * g + b * b;
        count++;
      }
    }
    report[green ? 'bottomGreen' : 'leftBlue'] = {
      opponent: +Math.sqrt(color / count).toFixed(3),
      rgb: +Math.sqrt(square / (3 * count)).toFixed(3),
    };
  }
  for (const low of [false, true]) {
    const sample = [];
    // Record the brightest positions of the full material. Keep those
    // same pixel centres when removing just the specular contribution.
    const path = fixed && (fixed[+low] ??= []);
    for (let i = low ? 765 : 382; i < (low ? 789 : 410); i++) {
      let best, pos;
      for (let j = low ? 541 : 309; j < (low ? 546 : 317); j++) {
        if (path?.[sample.length] != null && path[sample.length] !== j) continue;
        const k = 4 * (width * ((low ? j : i) - 144) + (low ? i : j) - 120);
        const rgb = Array.from(img.data.subarray(k, k + 3));
        const [r, g, b] = rgb.map((code) =>
          code <= 10 ? code / 3294.6 : ((code / 255 + 0.055) / 1.055) ** 2.4
        );
        const y = 100 * (0.2126 * r + 0.7152 * g + 0.0722 * b);
        if (!best || best[3] < y) {
          best = [...rgb, y];
          pos = j;
        }
      }
      if (path) path[sample.length] = pos;
      sample.push(best);
    }
    const mid = sample.map((z) => z[3]).sort((a, b) => a - b);
    report[low ? 'bottomCrest' : 'leftCrest'] = {
      rgb: [0, 1, 2].map((k) => +(sample.reduce((v, row) => v + row[k], 0) / sample.length).toFixed(2)),
      median: +((mid[sample.length / 2 - 1] + mid[sample.length / 2]) / 2).toFixed(3),
    };
  }
  // The same blue control is reflected faintly at the top and strongly
  // at the bottom. Use the same columns and preserve each pixel depth.
  const row = (y, camera) => {
    let level = 0;
    for (let x = 414; x < 498; x++) {
      const off = width * (y - 144) + (x - 120);
      level += camera
        ? raw[size * index + 3 * off + 2] - raw[size * index + 3 * off]
        : img.data[4 * off + 2] - img.data[4 * off];
    }
    return +(level / 84).toFixed(2);
  };
  for (const [side, start, count] of [
    ['upper', 306, 8],
    ['lower', 545, 5],
  ]) {
    const positions = Array.from({ length: count }, (_, i) => start + (side === 'upper' ? i : -i));
    const target = positions.map((y) => row(y, true));
    const z = positions.map((y) => row(y, false));
    report[side] = {
      target,
      web: z,
      rms: +Math.sqrt(z.reduce((s, v, i) => s + (v - target[i]) ** 2, 0) / count).toFixed(3),
    };
  }
  return report;
}
await browsers(async (browser, key) => {
  const page = await browser.newPage({
    viewport: { width: 812, height: 375 },
    deviceScaleFactor: 3,
    colorScheme: 'dark',
    offline: true,
  });
  await page.route('**/*', (r) => r.abort());
  await page.setContent(`<!doctype html><html data-lg-theme="dark"><style>
  body{--lg-scale:1;margin:0;background:#1c1c1e}
  img{position:absolute;left:40px;top:48px;width:346px;height:184px}
  #favorite{position:absolute;top:196px;left:55px;width:336px;height:24px;border:0;background:none}
  </style><body><img id="scene" alt=""><button id="favorite" aria-label="settings"></button>
  <div id="panel" hidden><button>OK</button></div>`);
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ path: 'dist/liquid-glass.global.js' });
  await page.evaluate(() => {
    window.menu = new LiquidGlassJS.GlassMenu(favorite, panel, {
      glass: false,
      mode: 'popover',
      side: 'top',
      transition: 'callout',
    });
    menu.open();
    menu.surface.play(true, true);
    // The original has no keyboard outline. Do not count a focus ring
    // as part of the material. Live keyboard navigation is tested separately.
    cancelAnimationFrame(menu.focusing);
    document.activeElement?.blur();
    const r = menu.surface.frame.getBoundingClientRect();
    if (r.x !== 103 || r.y !== 102 || r.width !== 240 || r.height !== 92)
      throw Error('Unexpected callout bounds ' + JSON.stringify(r));
  });
  const screen = () => page.screenshot({ clip: { x: 40, y: 48, width: 346, height: 184 } });
  const report = [];
  for (const [source, target] of [
    [0, 1],
    [3, 2],
  ]) {
    await page.evaluate(async (src) => {
      scene.src = src;
      await scene.decode();
      menu.surface.back.gain(1);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    }, background(source));
    const fixed = [];
    const on = measure(await screen(), target, fixed);
    // At fixed refraction, use equal channel response in just the
    // highlight (preserve its sRGB weighted sum), then remove it entirely.
    const full = await page.evaluate(() => {
      const light = document.querySelector('feColorMatrix[result="light"]');
      const saved = light.getAttribute('values');
      const matrix = saved.split(' ').map(Number);
      const gray = matrix
        .slice(0, 5)
        .map((_, j) => 0.2126 * matrix[j] + 0.7152 * matrix[5 + j] + 0.0722 * matrix[10 + j]);
      light.setAttribute('values', [...gray, ...gray, ...gray, ...matrix.slice(15)].join(' '));
      return saved;
    });
    const neutral = measure(await screen(), target, fixed);
    await page.evaluate(() =>
      document.querySelector('feComposite[in2="reflection"]').setAttribute('k3', '0')
    );
    const base = measure(await screen(), target, fixed);
    await page.evaluate((saved) => {
      document.querySelector('feColorMatrix[result="light"]').setAttribute('values', saved);
      document.querySelector('feComposite[in2="reflection"]').setAttribute('k3', '2');
      menu.surface.back.gain(0);
    }, full);
    const off = measure(await screen(), target);
    report.push({ on, off, neutral, base });
    assert(on.upper.rms < 11 && on.lower.rms < 13, JSON.stringify(on));
    assert(on.lower.web[0] - on.upper.web[0] > 68);
    const blue = (part) => part.leftCrest.rgb[2] - part.leftCrest.rgb[0];
    assert(Math.abs(blue(base) - blue(neutral)) < 0.5, 'neutral light changed the chroma');
    assert(blue(neutral) > 50 && blue(off) < 10 && blue(on) - blue(neutral) > 9);
    assert(on.leftCrest.median > 2 * base.leftCrest.median);
    assert(on.bottomCrest.rgb[1] < off.bottomCrest.rgb[1] - 30);
    assert(
      Math.abs(on.leftCrest.median - 11.544) < 0.85 && Math.abs(on.bottomCrest.median - 6.74) < 0.8
    );
    assert(on.leftCrest.rgb[2] - on.leftCrest.rgb[0] > 62 && on.bottomCrest.rgb[1] < 86);
    for (const key of ['leftBlue', 'bottomGreen']) {
      assert(
        on[key].rgb < 5 && on[key].opponent < 6 && on[key].opponent < 0.35 * off[key].opponent,
        key + ' ' + JSON.stringify(report.at(-1))
      );
    }
  }
  await mkdir('.test-output', { recursive: true });
  await writeFile('.test-output/' + key + '-phone-color.json', JSON.stringify(report));
  console.log(key, JSON.stringify(report));
  await page.close();
});
