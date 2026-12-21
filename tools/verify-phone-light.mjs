// Sample only the dark surface of the pressed control. Its HDR glyphs
// have a separate, window-based check. This comparison needs no videos.
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import assert from 'node:assert/strict';

const { accent, contactLight } = JSON.parse(await readFile('demo/phone-cues.json', 'utf8'));
// One final sample at 6411 ticks is already under a modal fade.
const poses = contactLight
  .filter(([tick]) => tick <= accent.at(-1)[0])
  .map(([tick, , , dx, dy]) => ({ tick, dx, dy }));
const cols = 6,
  rows = 5,
  count = cols * rows,
  w = 182,
  h = 82;
const lin = (v) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const round = (v) => +v.toFixed(3);
function readBand(image, cx, cy) {
  const band = [];
  for (const dy of [-43, 43])
    for (const dx of [-134, -99, -52, 0, 52, 99, 134]) {
      const samples = [];
      for (let y = -2; y <= 2; y++)
        for (let x = -7; x <= 7; x++) {
          const idx = 4 * ((Math.round(3 * cy) + dy + y) * image.width + Math.round(3 * cx) + dx + x);
          const d = image.data;
          samples.push(
            100 * (0.2126 * lin(d[idx]) + 0.7152 * lin(d[idx + 1]) + 0.0722 * lin(d[idx + 2]))
          );
        }
      band.push(round(samples.sort((a, b) => a - b)[37]));
    }
  return band;
}
function summarize(measured) {
  const err = measured.map((samples, i) => samples.map((v, k) => v - contactLight[i][8][k]));
  function stats(errors) {
    const a = errors
      .flat()
      .map(Math.abs)
      .sort((a, b) => a - b);
    return {
      count: a.length,
      median: round(a[a.length >> 1]),
      p95: round(a[Math.floor(0.95 * a.length)]),
      rmse: round(Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length)),
    };
  }
  const byTime = (pred) => stats(err.filter((e, i) => pred(poses[i])));
  const at = [1966, 2126, 2498, 2839, 3812, 5909].map((t) => {
    const i = poses.findIndex((p) => p.tick === t);
    return { tick: t, band: measured[i], ...stats(err[i]) };
  });
  return {
    all: stats(err),
    flash: byTime((p) => p.tick < 2387),
    move: byTime((p) => p.tick >= 2387 && p.tick < 2730),
    hold: byTime((p) => p.tick >= 2730),
    at,
  };
}
await mkdir('.test-output', { recursive: true });
const { url, server } = await serve();
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({
      viewport: { width: w * cols, height: h * rows },
      deviceScaleFactor: 3,
      colorScheme: 'dark',
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '/test/reference.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.addStyleTag({
      content:
        'body{margin:0;background:black;display:grid;grid-template-columns:repeat(' +
        cols +
        ',' +
        w +
        'px);grid-auto-rows:' +
        h +
        'px;place-items:center}' +
        'button{background:transparent;border:0;padding:0;position:relative;width:116px;height:44px;color:#0088ff;border-radius:99px}',
    });
    await page.evaluate(async (count) => {
      const { GlassButton } = await import('/src/liquid-glass.js');
      const { accentPose } = await import('/demo/phone-button.js');
      const { pressEnvelope } = await import('/src/contact-light.js');
      document.body.replaceChildren();
      const glasses = Array.from({ length: count }, () => {
        const el = document.createElement('button');
        document.body.append(el);
        return new GlassButton(el, { styled: false, theme: 'dark', pressStyle: 'accent' }).glass;
      });
      window.display = (batch, old) =>
        batch.map(({ tick, dx, dy }, i) => {
          const g = glasses[i],
            p = accentPose(tick);
          const [w, h] = g.size,
            m = p.matrix(w, h);
          const at = (x, size) => Math.max(0, Math.min(1, 0.5 + x / (3 * size)));
          const x = at(dx, w * m[0]),
            y = at(dy, h * m[3]);
          g.feedback.present(p, x, y);
          if (old) {
            const amount = Math.min(p.light.x, 1);
            g.glow.style.opacity = 0.632 * (0.24 * amount + 0.76 * pressEnvelope('accent', p.age));
            g.glow.style.background =
              'radial-gradient(ellipse at ' +
              x * 100 +
              '% ' +
              y * 100 +
              '%,#fff 0%,#ffffffbc 47%,#ffffff5c 100%)';
          }
          const r = g.root.getBoundingClientRect();
          return [r.x + r.width / 2, r.y + r.height / 2];
        });
    }, count);
    await page.waitForTimeout(550);
    const data = {};
    for (const mode of ['legacy', 'current']) {
      const actual = [];
      for (let i = 0; i < poses.length; i += count) {
        const centers = await page.evaluate(
          ([batch, old]) => window.display(batch, old),
          [poses.slice(i, i + count), mode === 'legacy']
        );
        await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        );
        const image = PNG.sync.read(await page.screenshot());
        assert.equal(image.width, 3 * w * cols);
        for (const [x, y] of centers) actual.push(readBand(image, x, y));
      }
      data[mode] = summarize(actual);
      console.log(mode, JSON.stringify({ ...data[mode], at: undefined }));
    }
    // Compare the cached ramp with an independently sampled, finer CSS
    // gradient, including off-centre taps and aspect-ratio changes.
    await page.goto(url + '/test/reference.html');
    await page.setViewportSize({ width: 296, height: 160 });
    await page.evaluate(async () => {
      const { lightSymbol, fadingSymbol } = await import('/src/contact-light.js');
      document.body.style.cssText =
        'margin:0;background:#191919;display:grid;grid-template-columns:repeat(3,1fr);place-items:center;grid-auto-rows:52px';
      const patches = [];
      const points = [
        [0, 0],
        [0.04, 0.96],
        [0.22, 0.7],
        [0.5, 0.5],
        [0.77, 0.28],
        [0.96, 0.04],
        [1, 1],
        [0.5, 0.13],
      ];
      const stops = Array.from({ length: 49 }, (_, i) => {
        const distance = (Math.SQRT2 * i) / 48;
        const power = 0.15 + 0.85 * Math.exp(-0.5 * (distance / 0.6) ** 2);
        const alpha = (power ** (1 / 2.4) - 0.19) / 0.81;
        return 'rgba(255,255,255,' + alpha + ') ' + distance * 100 + '%';
      }).join(',');
      for (const [index, [x, y]] of points.entries()) {
        const el = document.createElement('div');
        el.style.cssText = 'height:44px;width:' + (index % 2 ? 44 : 90) + 'px;opacity:.825';
        document.body.append(el);
        lightSymbol(el, x, y);
        patches.push(
          () =>
            (el.style.background =
              'radial-gradient(ellipse 100% 100% at ' + 100 * x + '% ' + 100 * y + '%,' + stops + ')')
        );
      }
      const tail = document.createElement('div');
      tail.style.cssText = 'position:relative;width:94px;height:50px';
      document.body.append(tail);
      const style = fadingSymbol(tail);
      Object.assign(style, { inset: '0', opacity: '.365' });
      window.original = () => {
        for (const reset of patches) reset();
        style.background =
          'radial-gradient(ellipse 50% 50% at 50% 50%,#fff 0%,#ffffffc4 65%,#fff0 100%)';
      };
    });
    const image = PNG.sync.read(await page.screenshot()).data;
    await page.evaluate(() => window.original());
    const css = PNG.sync.read(await page.screenshot()).data;
    let sum = 0,
      peak = 0;
    for (let i = 0; i < image.length; i += 4) {
      const d = Math.abs(image[i] - css[i]);
      sum += d;
      peak = Math.max(d, peak);
    }
    data.texture = { mean: round((4 * sum) / image.length), peak };
    console.log('Ramp error', data.texture);
    assert(data.texture.mean < 0.7 && data.texture.peak <= 5);
    await writeFile('.test-output/' + key + '-phone-light.json', JSON.stringify(data, null, 2) + '\n');
    assert.deepEqual(errors, []);
    assert(data.current.all.rmse < data.legacy.all.rmse * 0.6);
    assert(data.current.hold.p95 < 1.5);
    assert(data.current.at[1].band[1] < data.current.at[1].band[3]);
    assert(data.current.at[3].band[5] > data.current.at[3].band[1]);
    assert(data.current.at[4].band[5] < data.current.at[4].band[1]);
  });
} finally {
  server.close();
}
