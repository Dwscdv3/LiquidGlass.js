import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import assert from 'node:assert/strict';

// Compare like with like. These are relative SDR levels with diffuse white
// normalized to 100. A Playwright PNG cannot measure physical HDR luminance.
const lin = (value) => (value < 11 ? value / 3294.6 : ((value / 255 + 0.055) / 1.055) ** 2.4);
const rgb = (im, x, y) => {
  let p = (y * im.width + x) * 4;
  return Array.from(im.data.subarray(p, p + 3));
};
const level = ([r, g, b]) => 100 * (0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b));
function quantile(values, q) {
  const a = [...values].sort((a, b) => a - b);
  // Match NumPy's linear percentiles, including the two middle arcs.
  const k = q * (a.length - 1);
  const v = a[Math.floor(k)];
  return +(v + (k % 1) * (a[Math.ceil(k)] - v)).toFixed(3);
}

const referenceData = JSON.parse(await readFile('demo/phone-data.json', 'utf8')).controls;
function rim(im, x0, y0) {
  const peaks = Array(104).fill(0),
    inner = [],
    outer = [];
  const profile = Array.from({ length: 10 }, () => []);
  const phase = [];
  for (let i = -80; i < 80; i++)
    for (let j = -80; j < 80; j++) {
      const d = 66 - Math.hypot(i + 0.5, j + 0.5);
      const px = rgb(im, x0 + i, y0 + j);
      const L = level(px);
      if (d >= 10 && d < 17) inner.push(L);
      if (d >= -11 && d < -7) outer.push(L);
      if (d >= -2 && d < 8) profile[Math.floor(d) + 2].push(L);
      if (d < -1.5 || d >= 5) continue;
      const a = ((Math.atan2(i + 0.5, -j - 0.5) / Math.PI) * 0.5 + 1) % 1;
      const n = Math.floor(a * peaks.length);
      peaks[n] = Math.max(L, peaks[n]);
    }
  for (let j = 0; j < peaks.length; j += 4)
    phase.push(+((peaks[j] + peaks[j + 1] + peaks[j + 2] + peaks[j + 3]) / 4).toFixed(2));
  const target = outer.some((v) => v > 0.1) ? referenceData.gray.profile : referenceData.black;
  const reference = phase.map((_, i) => target.slice(4 * i, 4 * i + 4).reduce((a, b) => a + b, 0) / 4);
  return {
    outer: quantile(outer, 0.5),
    fill: quantile(inner, 0.5),
    median: quantile(peaks, 0.5),
    p95: quantile(peaks, 0.95),
    max: quantile(peaks, 1),
    profile: profile.map((a) => quantile(a, 0.5)),
    phase,
    mae: +(phase.reduce((s, v, i) => s + Math.abs(v - reference[i]), 0) / phase.length).toFixed(3),
  };
}
// Subpixel layout must not make the lower-right lobe vanish at Windows
// DPI settings such as 125%. Offset both axes across one device pixel.
async function samplePhases(browser, url, scale) {
  const p = await browser.newPage({
    viewport: { width: 512, height: 128 },
    deviceScaleFactor: scale,
    colorScheme: 'dark',
  });
  try {
    await p.goto(url + '/test/reference.html');
    await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await p.addStyleTag({
      content:
        'body{margin:0;background:#000}button{position:absolute;width:44px;height:44px;padding:0;border-radius:24px;border:none;background:transparent}',
    });
    await p.evaluate(async (s) => {
      const { LiquidGlass } = await import('/src/liquid-glass.js');
      for (let row = 0; row < 2; row++)
        for (let i = 0; i < 8; i++) {
          const button = document.createElement('button');
          document.body.append(button);
          button.style.left = 64 * i + 10 + i / (8 * s) + 'px';
          button.style.top = 64 * row + 10 + (row ? 1 - i / 8 : i / 8) / s + 'px';
          new LiquidGlass(button, {
            theme: 'dark',
            light: 'sdr',
            variant: 'clear',
            adaptive: false,
            refraction: 19,
            bezel: 14,
            blur: 1,
          });
        }
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    }, scale);
    const screen = PNG.sync.read(await p.screenshot());
    const n = 64 * scale;
    const errors = [];
    for (let row = 0; row < 2; row++)
      for (let i = 0; i < 8; i++) {
        const left = [],
          right = [];
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++) {
            const dx = (x + 0.5 - n / 2 - i / 8) / scale,
              dy = (y + 0.5 - n / 2 - (row ? 1 - i / 8 : i / 8)) / scale;
            const r = Math.hypot(dx, dy);
            if (r <= 20 || r >= 23 || Math.abs(dy - dx) >= 14) continue;
            (dx + dy < 0 ? left : right).push(level(rgb(screen, i * n + x, row * n + y)));
          }
        const a = quantile(left, 0.97),
          b = quantile(right, 0.97);
        assert(a > 2.5 && b > 2.5 && a < 7 && b < 7);
        errors.push((2 * Math.abs(a - b)) / (a + b));
      }
    const mean = errors.reduce((x, y) => x + y, 0) / errors.length,
      peak = Math.max(...errors);
    assert(mean < 0.025 && peak < 0.08, 'rim phase mismatch at ' + scale + 'x: ' + peak);
    return { scale, samples: errors.length, mean: +mean.toFixed(5), peak: +peak.toFixed(5) };
  } finally {
    await p.close();
  }
}

// Two real buttons, a toolbar entering a shared lens, and a permanent
// group. The same red/blue strips start well inside the rim. With a dark
// surround only the displacement can bring their colour to the crest.
async function sampleFusion(browser, url) {
  const p = await browser.newPage({
    viewport: { width: 480, height: 240 },
    deviceScaleFactor: 3,
    colorScheme: 'dark',
  });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  try {
    await p.goto(url + '/test/reference.html');
    await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await p.addStyleTag({
      content: `
      body{margin:0;background:#000}
      section{height:80px;display:grid;grid-template-columns:repeat(3,160px);align-items:center;justify-items:center}
      section{position:relative;z-index:0}
      section::before{content:'';position:absolute;inset:28px 0;z-index:-1}
      section:nth-child(2)::before{background:#3568a6}
      section:nth-child(3)::before{background:#a6382d}
      .group{display:flex;gap:12px}
      .group button {background:transparent;width:44px;height:44px;border:none;border-radius:44px}
    `,
    });
    await p.evaluate(async () => {
      const { GlassToolbar, GlassGroup, setTheme } = await import('/src/liquid-glass.js');
      document.body.innerHTML = `<section><div class="rest"></div><div class="bar"></div>
        <div class="group"><button></button><button></button></div></section>`.repeat(3);
      const bars = [],
        groups = [];
      for (const s of document.querySelectorAll('section')) {
        for (const d of s.querySelectorAll('.bar,.rest')) {
          d.innerHTML = `<div data-lg-tools="a"><button aria-label="new"></button><button aria-label="edit"></button></div>
            <div data-lg-tools="b"><button aria-label="more"></button></div>`;
          const bar = new GlassToolbar(d);
          if (d.classList.contains('bar')) bars.push(bar);
        }
        groups.push(new GlassGroup(s.querySelector('.group'), { spacing: 9, blur: 2, bezel: 13 }));
      }
      await document.fonts.ready;
      window.frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await frame();
      window.barPose = (target, t) => {
        for (const b of bars) {
          if (target) {
            b.show(target);
            cancelAnimationFrame(b.raf);
            b.raf = 0;
          }
          if (t === null) b.finish();
          else b.sample(t);
        }
      };
      // Both paths paint through the same surface, including the cast shadow.
      const surfaces = [...bars, ...groups].map((control) => control.material);
      window.tone = (theme) => {
        setTheme(document.body, theme);
        return surfaces.map((b) => {
          const back = b.backdrop;
          const images = back.pane.parentElement.querySelectorAll('[result="crest"]');
          return [images.length, b.rim.style.display];
        });
      };
      window.setReflection = (mode) => {
        for (const b of surfaces) {
          const back = b.backdrop;
          const mask = (b.mask ??= back.pane.parentElement
            .querySelector('[result="crest"]')
            .getAttribute('href'));
          back.rim(mode === 'current' ? mask : null, 1);
          b.rim.style.maskImage = 'url("' + mask + '")';
          b.rim.style.display = mode === 'neutral' ? 'block' : 'none';
          back.gain(mode === 'off' ? 0 : 1);
        }
      };
      barPose('b', 0);
      // Compare the actual vector, mask, transfer function and bounds
      // exactly, independently of the GPU's final 8-bit quantization.
      window.rememberBars = () => {
        const checks = bars.map((bar) => {
          const pane = bar.material.backdrop.pane;
          const filter = () => pane.parentElement.querySelector('filter');
          const graph = filter().cloneNode(true);
          const style = pane.style.cssText;
          const outline = JSON.stringify(pane.getBoundingClientRect());
          return () =>
            graph.isEqualNode(filter()) &&
            style === pane.style.cssText &&
            outline === JSON.stringify(pane.getBoundingClientRect());
        });
        window.sameBars = () => checks.every((check) => check());
      };
    });
    const shot = async () => {
      await p.evaluate(() => frame());
      return PNG.sync.read(await p.screenshot());
    };
    const current = await shot();
    await p.evaluate(() => rememberBars());
    for (const dark of [false, true]) {
      const state = await p.evaluate((v) => tone(v), dark ? 'dark' : 'light');
      for (const x of state) assert.deepEqual(x, dark ? [1, 'none'] : [0, 'block']);
    }
    const capture = async (mode) => {
      await p.evaluate((m) => setReflection(m), mode);
      return shot();
    };
    const neutral = await capture('neutral');
    const off = await capture('off');
    const restored = await capture('current');
    // Repeated captures of an untouched filter can differ by one code
    // value on colour bands, two at a few rim pixels. Bound both local
    // errors and the mean so even a uniform one-level shift fails.
    function equalBar(a, b) {
      const stride = a.width * 4;
      let groupDelta = 0,
        peak = 0,
        total = 0;
      for (let i = 0; i < a.data.length; i += stride) {
        const start = i + stride / 3,
          end = start + stride / 3;
        for (let j = start; j < end; j++) {
          const delta = Math.abs(a.data[j] - b.data[j]);
          peak = Math.max(peak, delta);
          total += delta;
        }
        for (let j = end; j < i + stride; j++)
          groupDelta = Math.max(groupDelta, Math.abs(a.data[j] - b.data[j]));
      }
      const mae = total / (a.width * a.height); // 1/3 width, 3 colour channels
      assert(peak <= 2 && mae < 0.02, JSON.stringify({ peak, mae }));
      assert(groupDelta <= 1, 'stationary group changed by ' + groupDelta);
    }
    assert(await p.evaluate(() => sameBars()), 'theme change altered the toolbar filter');
    equalBar(restored, current);
    const positions = [];
    for (let x = -66; x < 0; x++)
      for (let y = -66; y < -40; y++) {
        const d = 66 - Math.hypot(x + 0.5, y + 0.5);
        if (d >= 0.5 && d < 3.5 && Math.abs(x + y + 1) >= 74) positions.push([x, y]);
      }
    const result = { count: positions.length };
    const sample = (im, col, row, shift = 0) =>
      positions.map(([x, y]) => rgb(im, (52 + 160 * col + shift) * 3 + x, (40 + 80 * row) * 3 + y));
    const mae = (a, b) => {
      const target = b.flat();
      return +(a.flat().reduce((n, x, i) => n + Math.abs(x - target[i]), 0) / (3 * a.length)).toFixed(3);
    };
    const colors = ['black', 'blue', 'red'];
    for (const [row, name] of colors.entries()) {
      const reference = sample(current, 0, row);
      const metrics = (im, col) => mae(sample(im, col, row), reference);
      const compare = (col) => ({
        current: metrics(current, col),
        neutral: metrics(neutral, col),
        off: metrics(off, col),
      });
      const r = (result[name] = { toolbar: compare(1), group: compare(2) });
      for (const v of Object.values(r)) {
        assert(v.current < 2);
        if (row) assert(v.neutral > 10 && v.off > 85);
      }
    }
    const pose = async (target, t) => {
      await p.evaluate(([key, ms]) => barPose(key, ms), [target, t]);
      return shot();
    };
    // Reversing without advancing time must also keep the coloured pixels.
    const mid = await pose(null, 121);
    await p.evaluate(() => rememberBars());
    const reversed = await pose('a', 0);
    assert(await p.evaluate(() => sameBars()), 'reversal altered the toolbar filter');
    equalBar(mid, reversed);
    await pose(null, null);
    const last = await pose('b', 490);
    const solo = await pose(null, null);
    const first = await pose('a', 0);
    const split = await pose(null, 630);
    result.endpoints = colors.map((_, row) => {
      const at = (im) => sample(im, 1, row, 56);
      const d = [mae(at(last), at(solo)), mae(at(first), at(solo)), mae(at(split), at(current))];
      assert(
        d.every((n) => n < 2),
        'Unexpected hand-off ' + d
      );
      return d;
    });
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await p.close();
  }
}

const { url, server } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({
      viewport: { width: 280, height: 222 },
      deviceScaleFactor: 3,
      colorScheme: 'dark',
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '/test/reference.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.addStyleTag({
      content: `
    body {margin:0;background:black}
    section {display:flex;height:74px;align-items:center;padding-left:16px;gap:20px}
    .g {display:flex;gap:18px}
    button {background:transparent;color:white;width:44px;height:44px;padding:0;border:none;border-radius:24px}
    section:nth-child(2) {background:#1c1c1c}
    section:nth-child(3){background:repeating-linear-gradient(90deg,#dc2245 0 12px,#185bd6 12px 24px)}
    `,
    });
    await page.evaluate(async () => {
      const { LiquidGlass, GlassGroup } = await import('/src/liquid-glass.js');
      window.glasses = [];
      document.body.innerHTML =
        `<section><button></button><button></button><div class="g"><button></button><button></button></div></section>`.repeat(
          3
        );
      for (const section of document.body.children) {
        for (const [i, b] of Array.from(section.querySelectorAll(':scope>button')).entries()) {
          glasses.push(
            new LiquidGlass(b, {
              refraction: 19,
              bezel: 14,
              blur: 1,
              light: 'sdr',
              variant: i ? 'regular' : 'clear',
              theme: 'dark',
              adaptive: false,
            })
          );
        }
        new GlassGroup(section.querySelector('.g'), { spacing: 10, theme: 'dark' });
      }
      await document.fonts.ready;
    });
    const take = async () => {
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      );
      return PNG.sync.read(await page.screenshot());
    };
    const a = await take();
    const result = {};
    for (let line = 0; line < 2; line++) {
      for (const [j, cx] of [38, 102, 166, 228].entries())
        result[(line ? 'gray' : 'black') + j] = rim(a, cx * 3, (37 + 74 * line) * 3);
    }
    await page.evaluate(() => glasses.forEach((g) => g.set({ refraction: 0 })));
    const b = await take();
    let refracted = 0,
      chromatic = 0,
      blue = 0,
      red = 0;
    for (let i = -66; i < 66; i++)
      for (let j = -66; j < 66; j++) {
        const d = 66 - Math.hypot(i + 0.5, j + 0.5);
        if (d < 0.5 || d > 3.5) continue;
        const [r, , bl] = rgb(a, 114 + i, 555 + j);
        const [u, , v] = rgb(b, 114 + i, 555 + j);
        if (Math.max(Math.abs(r - u), Math.abs(bl - v)) > 28) refracted++;
        if (Math.abs(r - bl) > 50) chromatic++;
        if (r - bl > 50) red++;
        if (bl - r > 50) blue++;
      }
    result.band = { refracted, chromatic, red, blue };
    console.table(
      Object.fromEntries(Object.entries(result).map(([k, { profile, phase, ...v }]) => [k, v]))
    );
    // Switching away from the dark SVG lens restores the independent
    // rim. Returning to it must not keep an old or duplicate highlight.
    const states = await page.evaluate(() => {
      const g = glasses[0];
      return [
        { refraction: 19, shine: 0 },
        { shine: 0.5 },
        { theme: 'light' },
        { theme: 'dark' },
        { lens: 'css' },
        { lens: 'svg', shine: 1 },
      ].map((o) => {
        g.set(o);
        const nodes = g.root.querySelectorAll('feComposite[in2="reflection"]');
        return [nodes.length, Number(nodes[0]?.getAttribute('k3') || 0), g.rim.style.display];
      });
    });
    assert.deepEqual(states, [
      [0, 0, 'none'],
      [1, 1, 'none'],
      [0, 0, 'block'],
      [1, 1, 'none'],
      [0, 0, 'block'],
      [1, 2, 'none'],
    ]);
    const c = await take();
    assert.deepEqual(rim(c, 114, 111), result.black0);
    const phases = [];
    for (const scale of [1, 1.25, 1.5, 1.75, 2, 3]) phases.push(await samplePhases(browser, url, scale));
    result.phases = phases;
    result.fusion = await sampleFusion(browser, url);
    console.log('Fusion samples', JSON.stringify(result.fusion));
    const prefix = '.test-output/' + key + '-phone-rim';
    await writeFile(prefix + '.json', JSON.stringify(result, null, 2));
    await writeFile(prefix + '.png', PNG.sync.write(a));
    assert.deepEqual(errors, []);
    for (const q of [result.black0, result.black1, result.black2, result.black3]) {
      assert(Math.abs(q.fill - 0.99) < 0.16);
      assert(Math.abs(q.median - 4) < 0.65);
      assert(Math.abs(q.p95 - 5.85) < 0.95);
      assert(q.mae < 0.65);
      assert(q.profile[6] < 1.45, 'reflection spills too far inside');
    }
    for (const q of [result.gray0, result.gray1, result.gray2]) {
      assert(Math.abs(q.median - 4.53) < 1);
    }
    assert(
      refracted > 150 && blue > 100 && red > 100,
      'coloured backdrop should pass through the same refracted rim'
    );
    await page.close();
  });
} finally {
  server.close();
}
