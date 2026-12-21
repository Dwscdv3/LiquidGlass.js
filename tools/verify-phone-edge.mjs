import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import assert from 'node:assert/strict';

// For SDR read back the actual 3x DOM paint in sRGB. Use the same 104
// sectors and central 110 columns as the original PQ analysis. No text,
// icon, photograph or paper-white marker is included in these samples.
const phone = JSON.parse(await readFile('demo/phone-data.json', 'utf8'));
const lin = Array.from(
  { length: 256 },
  (_, v) => 100 * (v < 11 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4)
);
const sorted = (a) => a.slice().sort((x, y) => x - y);
const percentile = (a, p = 0.5) => {
  const s = sorted(a),
    k = p * (s.length - 1),
    i = Math.floor(k);
  return +(s[i] + (s[Math.ceil(k)] - s[i]) * (k - i)).toFixed(3);
};
function peaks(im, slot, ring, top) {
  const n = ring ? 104 : 110;
  const bins = Array.from({ length: n }, () => []);
  const half = ring ? 104 : 55;
  const cx = 3 * (96 + 192 * slot),
    cy = im.height / 2;
  for (let x = -half; x < half; x++)
    for (let y = -104; y < 104; y++) {
      if (!ring && y < 0 !== top) continue;
      const idx = 4 * ((cy + y) * im.width + cx + x);
      const L =
        0.2126 * lin[im.data[idx]] + 0.7152 * lin[im.data[idx + 1]] + 0.0722 * lin[im.data[idx + 2]];
      const k = ring
        ? Math.floor(((Math.atan2(x + 0.5, -y - 0.5) / (2 * Math.PI) + 1) % 1) * n)
        : x + half;
      const r = ring ? Math.hypot(x + 0.5, y + 0.5) : Math.abs(y + 0.5);
      if (L > 0.65) bins[k].push({ L, r });
    }
  const crest = [],
    inside = [];
  for (const entries of bins) {
    const outer = Math.max(...entries.map((s) => s.r));
    assert(outer >= 60 && outer < 96);
    crest.push(Math.max(...entries.filter((s) => outer - s.r < 4).map((s) => s.L)));
    inside.push(
      percentile(entries.filter((s) => Math.abs(outer - s.r - 6) < (ring ? 1 : 1.51)).map((s) => s.L))
    );
  }
  return {
    p50: percentile(crest),
    p95: percentile(crest, 0.95),
    max: percentile(crest, 1),
    adjacent: percentile(inside),
    ...(ring
      ? {
          nw: percentile(crest.slice(87, 96)),
          se: percentile(crest.slice(35, 44)),
          dim: percentile(crest.slice(10, 17)),
        }
      : {}),
  };
}
function measure(im) {
  assert.equal(im.width, 768 * 3);
  return {
    idle: peaks(im, 0, true),
    symbol: peaks(im, 1, true),
    flashTop: peaks(im, 2, false, true),
    flashBottom: peaks(im, 2, false, false),
    holdTop: peaks(im, 3, false, true),
    holdBottom: peaks(im, 3, false, false),
  };
}
// Retain the original contact point for each of two recorded gestures.
// Test the field at sixteen regions per frame, independent of the hot
// edge and the glyph. Each sample averages the two middle values in a
// four-by-four patch, exactly as in phone-light.py.
async function symbolInterior(page, url, key) {
  const { symbolLight } = JSON.parse(await readFile('demo/phone-cues.json', 'utf8'));
  await page.setViewportSize({ width: 640, height: 160 });
  await page.emulateMedia({ contrast: 'no-preference' });
  await page.goto(url + '/test/reference.html');
  await page.addStyleTag({
    content:
      'body{margin:0;display:grid;grid-template-columns:repeat(8,80px);grid-auto-rows:80px;place-items:center;background:#000}button{width:44px;height:44px;border:none;border-radius:44px;background:transparent;padding:0;color:white}',
  });
  const radii = await page.evaluate(
    async (ticks) => {
      const { GlassButton } = await import('/src/liquid-glass.js');
      const { PressMotion } = await import('/src/motion.js');
      const { pressEnvelope } = await import('/src/contact-light.js');
      document.body.replaceChildren();
      const legacy = [];
      const radii = [];
      for (const t of ticks) {
        const button = document.createElement('button');
        document.body.append(button);
        const { glass: g } = new GlassButton(button, {
          styled: false,
          theme: 'dark',
          pressStyle: 'symbol',
          light: 'sdr',
        });
        const second = t >= 2940;
        const down = second ? 2924 : 1194;
        const p = new PressMotion();
        p.touch(1, true);
        p.menuStart = ((second ? 3010 : 1274) - down) / 600 - 0.018;
        p.step(true, (t - down) / 600);
        const focus = second ? [0.36, 0.615] : [0.25, 0.5];
        g.feedback.present(p, ...focus);
        radii.push(g.root.getBoundingClientRect().width * 1.5);
        legacy.push(() => {
          const amount = Math.min(1, p.light.x);
          const signal = Math.max(pressEnvelope('symbol', p.age), p.handoff);
          g.glow.style.opacity = (0.647 + 0.178 * p.handoff) * (0.24 * amount + 0.76 * signal);
          g.glow.style.background =
            'radial-gradient(ellipse at ' +
            focus[0] * 100 +
            '% ' +
            focus[1] * 100 +
            '%,#fff 0%,#ffffffeb 54%,#ffffffc6 100%)';
          g.root.querySelector('[data-glass-crest]').style.display = 'none';
        });
      }
      window.resetLegacy = () => legacy.forEach((f) => f());
      return radii;
    },
    symbolLight.map((r) => r[0])
  );
  const stats = {};
  for (const mode of ['current', 'legacy']) {
    if (mode === 'legacy') await page.evaluate(() => window.resetLegacy());
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const image = PNG.sync.read(
      await page.screenshot({ path: '.test-output/' + key + '-symbol-' + mode + '.png' })
    );
    const errors = [];
    const residuals = symbolLight.map((row, slot) => {
      const readings = row.at(-1);
      const cx = (slot % 8) * 240 + 120,
        cy = (slot >> 3) * 240 + 120,
        r = 0.76 * radii[slot];
      const band = readings.map((reference, i) => {
        const angle = (i * Math.PI) / 8;
        const x = cx + Math.round(r * Math.sin(angle)),
          y = cy - Math.round(r * Math.cos(angle));
        const patch = [];
        for (let v = y - 2; v < y + 2; v++)
          for (let u = x - 2; u < x + 2; u++) patch.push(lin[image.data[(v * image.width + u) * 4 + 1]]);
        const value = percentile(patch);
        errors.push(value - reference);
        return value;
      });
      return [row[0], ...band];
    });
    const metrics = (a) => ({
      count: a.length,
      rmse: +Math.sqrt(a.reduce((sum, v) => sum + v * v, 0) / a.length).toFixed(3),
      p95: percentile(a.map(Math.abs), 0.95),
    });
    stats[mode] = {
      first: metrics(errors.slice(0, 128)),
      second: metrics(errors.slice(128)),
      all: metrics(errors),
      readings: residuals,
    };
    console.log('Symbol ' + mode, stats[mode].first, stats[mode].second, stats[mode].all);
  }
  return stats;
}

const { url, server } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({
      viewport: { width: 768, height: 96 },
      deviceScaleFactor: 3,
      colorScheme: 'dark',
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '/test/phone-edge.html?flat');
    await page.waitForFunction(() => window.result?.light === 'sdr');
    const screenshot = async (mode, bare = false) => {
      await page.evaluate(
        ([mode, bare]) => {
          window.present(mode);
          window.shift(0, bare);
          return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        },
        [mode, bare]
      );
      return PNG.sync.read(
        await page.screenshot({
          path: '.test-output/' + key + '-edge-' + mode + (bare ? '-bare' : '') + '.png',
        })
      );
    };
    const rest = await screenshot('rest');
    const baseline = await screenshot('pressed', true);
    const active = await screenshot('pressed');
    const bare = measure(baseline),
      current = measure(active);
    assert(current.symbol.p50 > bare.symbol.p50 + 9);
    assert(current.symbol.nw > current.symbol.se + 7 && current.symbol.se > current.symbol.dim + 10);
    assert(
      current.flashTop.p50 > bare.flashTop.p50 + 14 && current.flashBottom.p50 > current.flashTop.p50 + 6
    );
    for (const [name, side] of [
      ['holdTop', 'top'],
      ['holdBottom', 'bottom'],
    ]) {
      const [p50, p95] = phone.controls.contact[2839].edge[side].levels;
      assert(Math.abs(current[name].p50 - p50) < 2 && Math.abs(current[name].p95 - p95) < 3);
      assert(current[name].p50 > bare[name].p50 * 1.5);
    }
    for (const [name, row] of Object.entries(current))
      assert(Math.abs(row.adjacent - bare[name].adjacent) < 1.2);
    console.log(
      'press edge SDR',
      current.symbol.p50,
      current.flashTop.p50,
      current.flashBottom.p50,
      current.holdTop.p50,
      current.holdBottom.p50
    );
    const reset = await screenshot('rest');
    assert.equal(Buffer.compare(rest.data, reset.data), 0, 'release changed idle pixels');
    assert.deepEqual(current.idle, bare.idle);
    const suppress = async (options) => {
      const visible = await page.evaluate((opts) => {
        window.present('pressed', opts);
        return [...document.querySelectorAll('[data-glass-crest]')].filter(
          (b) => getComputedStyle(b).display !== 'none'
        ).length;
      }, options);
      assert.equal(visible, 0);
    };
    await suppress({ shine: 0 });
    await suppress({ shine: 1, pressStyle: 'standard' });
    await suppress({ pressStyle: 'symbol', theme: 'light' });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await suppress({ theme: 'dark' });
    await page.emulateMedia({ reducedMotion: 'no-preference', contrast: 'more' });
    await suppress({});
    const interior = await symbolInterior(page, url, key);
    assert(interior.current.all.count === 256);
    for (const contact of ['first', 'second']) {
      const now = interior.current[contact],
        old = interior.legacy[contact];
      assert(now.rmse < 1 && now.p95 < 2 && now.rmse < old.rmse * 0.25);
    }
    assert.deepEqual(errors, []);
    await writeFile(
      '.test-output/' + key + '-edge-sdr.json',
      JSON.stringify({ bare, current, interior }, null, 2)
    );
    await page.close();
  });
} finally {
  server.close();
}
