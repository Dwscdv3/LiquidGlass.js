import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';

const scales = [1, 1.25, 1.375, 1.5];
const width = 408,
  height = 508;
const mean = (a) => a.reduce((a, b) => a + b, 0) / a.length;
const sd = (a) => {
  const m = mean(a);
  return Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
};
function bilinear({ data, width }, x, y) {
  const ix = Math.floor(x),
    iy = Math.floor(y);
  const fx = x - ix,
    fy = y - iy;
  const i = 4 * (iy * width + ix) + 1;
  const row = (n) => data[n] * (1 - fx) + data[n + 4] * fx;
  return (1 - fy) * row(i) + fy * row(i + 4 * width);
}
// Sample both bright arcs, away from text and straight sides, following
// the contour normal. Remove the local base level and divide out the
// known light direction before measuring pixel-to-pixel variation.
function profiles(png, { x, y, w, h, r, power: p }) {
  const widths = [],
    peaks = [];
  for (const s of [-1, 1]) {
    const cx = x + w / 2 + s * (w / 2 - r),
      cy = y + h / 2 + s * (h / 2 - r);
    for (let j = 0; j <= 90; j++) {
      const a = ((10 + (70 * j) / 90) * Math.PI) / 180;
      const c = Math.cos(a),
        b = Math.sin(a),
        t = (s * r) / (c ** p + b ** p) ** (1 / p);
      const u = c ** (p - 1),
        v = b ** (p - 1),
        norm = s / Math.hypot(u, v);
      const nx = u * norm,
        ny = v * norm;
      const facing = Math.abs(nx + ny) * Math.SQRT1_2;
      const raw = [];
      for (let k = -10; k <= 40; k++)
        raw.push(bilinear(png, cx + c * t - 0.5 - (nx * k) / 10, cy + b * t - 0.5 - (ny * k) / 10));
      const base = mean(raw.slice(-3)),
        peak = Math.max(...raw) - base;
      peaks.push(peak / facing);
      widths.push(raw.filter((level) => level > base + peak / 2).length / 10);
    }
  }
  return { peaks, widths };
}
const round = (n) => Math.round(n * 100) / 100;
function summary(frames) {
  const noise = mean(
    frames.map(({ peaks }) => mean([peaks.slice(0, 91), peaks.slice(91)].map((a) => sd(a) / mean(a))))
  );
  const peak = mean(frames.flatMap((f) => f.peaks));
  const shimmer = mean(frames[0].peaks.map((_, i) => sd(frames.map((f) => f.peaks[i])))) / peak;
  return {
    contrast: round(peak),
    variation: round(noise * 100),
    shimmer: round(shimmer * 100),
    width: round(mean(frames.flatMap((f) => f.widths))),
  };
}
async function matrix(browser, key, url) {
  const page = await browser.newPage({
    viewport: { width: width * scales.length, height },
    deviceScaleFactor: 1,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(5500);
  await page.goto(url + '/test/blank.html');
  await page.evaluate(
    ({ width, height, scales }) => {
      document.body.style.cssText = 'display:flex;background:black;margin:0';
      for (const [i, k] of scales.entries()) {
        const frame = document.createElement('iframe');
        frame.style.cssText = 'display:block;border:none';
        frame.name = 'size' + i;
        frame.width = width;
        frame.height = height;
        frame.src = '/test/blank.html?column=' + i;
        document.body.append(frame);
      }
    },
    { width, height, scales }
  );
  const columns = await Promise.all(
    scales.map(async (k, i) => {
      const el = await page.waitForSelector('iframe[name=size' + i + ']');
      const frame = await el.contentFrame();
      await frame.waitForURL('**/test/blank.html?column=' + i);
      await frame.addStyleTag({ url: url + '/src/liquid-glass.css' });
      await frame.addStyleTag({
        content: `body{margin:0;background:black}
      .lg-ui{display:grid;grid-template-rows:60px 90px 77px;place-items:center;}
      h2{margin:0;font:600 19px/1.3 var(--lg-system-font);color:#eee;font-variant-numeric:tabular-nums;}
      .samples{display:flex;gap:calc(20px * var(--lg-scale));align-items:center}
      #track .lg-range{width:calc(126px * var(--lg-scale))}
      #origin{position:absolute;top:228px;left:50%;translate:-50% 0;min-width:0;padding:0;width:round(down, 44px * var(--lg-scale), 1px);height:round(down, 44px * var(--lg-scale), 1px)}
    `,
      });
      await frame.evaluate(async (k) => {
        const { GlassMenu, GlassButton, GlassSwitch, GlassSlider } = await import(
          '/src/liquid-glass.js'
        );
        const { cssContour } = await import('/src/contour.js');
        const { makeMaps } = await import('/src/optics.js');
        document.body.innerHTML = `<main class="lg-ui" data-lg-theme="dark">
       <h2>${100 * k}%${k === 1.375 ? ' · 默认' : ''}</h2>
       <div class="lg-changing-toolbar">
        <div data-lg-tools="row" data-lg-visible>
         <button aria-label="更多" id="circle"><svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.84"/><circle cx="12" cy="12" r="1.84"/><circle cx="19" cy="12" r="1.84"/></svg></button>
         <button id="pill">编辑</button>
        </div>
       </div>
       <div class="samples" id="track"><input aria-label="启用" type="checkbox" checked><input aria-label="音量" type="range" value="65"></div>
       <button data-lg="menu" id="origin">•••</button>
       </main>
       <div hidden id="items"><button>画廊视图</button><hr><button>选择笔记</button><button>查看附件</button></div>`;
        const main = document.querySelector('main');
        if (k !== 1.375) main.style.setProperty('--lg-scale', String(k));
        const circle = new GlassButton(document.querySelector('#circle'));
        const pill = new GlassButton(document.querySelector('#pill'));
        const toggle = new GlassSwitch(main.querySelector('input[type=checkbox]'));
        const slider = new GlassSlider(main.querySelector('input[type=range]'));
        const menu = new GlassMenu(document.querySelector('#origin'), document.querySelector('#items'), {
          align: 'center',
          transition: 'pull-down',
        });
        await document.fonts.ready;
        // A focus change closes a popover in the previous document.
        // All four are independent snapshots, so keep focus on the parent.
        menu.panel.focus = () => {};
        menu.open();
        window.menu = menu;
        const controls = [circle.host, pill.host, menu.surface.frame];
        window.measure = () => {
          const shapes = controls.map((host, j) => {
            const { x, y, width: w, height: h } = host.getBoundingClientRect();
            const { span: r, power } = cssContour(w, h, j === 2 ? menu.surface.to.radius : h / 2);
            return { kind: ['circle', 'pill', 'menu'][j], x, y, w, h, r, power };
          });
          return {
            shapes,
            scale: Number(getComputedStyle(menu.layer).getPropertyValue('--lg-scale')),
            row: menu.panel.querySelector('button').getBoundingClientRect().height,
            ratio: devicePixelRatio,
            zoom: visualViewport.scale,
            sw: toggle.shell.getBoundingClientRect().width,
            travel: toggle.distance,
            thumb: slider.thumb.getBoundingClientRect().width,
            error: document.documentElement.scrollWidth - innerWidth,
          };
        };
        window.shift = (value) =>
          controls.forEach((el) => (el.style.translate = value + 'px ' + value + 'px'));
        // Isolate the effect of widening controls alone, without changing
        // nominal sizes, resolution, content, layout or the backdrop.
        window.oldRims = () => {
          const pairs = [circle.glass, pill.glass, menu.surface];
          for (const [i, g] of pairs.entries()) {
            const panel = i === 2;
            const { w, h, r, power } = measure().shapes[i];
            const W = Math.round(w),
              H = Math.round(h);
            const { span, power: n } = cssContour(W, H, panel ? menu.surface.to.radius : H / 2);
            const maps = makeMaps(W, H, span, panel ? 32 : 12, 1, false, n, false, {
              dark: true,
              pull: panel,
            });
            if (panel) g.shine.style.maskImage = 'url("' + maps.mask + '")';
            else g.backdrop.rim(maps.mask, 1);
          }
        };
      }, k);
      return frame;
    })
  );
  await Promise.all(columns.map((f) => f.waitForFunction(() => menu.layer.dataset.state === 'open')));
  const ready = () =>
    page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    );
  await ready();
  const results = [];
  const prefix = '.test-output/' + key + '-density';
  for (const config of ['scaled', 'fixed']) {
    const ticks = [];
    if (config === 'fixed')
      await Promise.all(
        columns.map((f) =>
          f.evaluate(() => {
            shift(0);
            oldRims();
          })
        )
      );
    for (let j = 0; j <= 4; j++) {
      await Promise.all(columns.map((f) => f.evaluate((j) => shift(j / 4), j)));
      await ready();
      const states = await Promise.all(columns.map((f) => f.evaluate(() => measure())));
      const shot = await page.screenshot({ path: j === 0 ? prefix + '-' + config + '.png' : undefined });
      const png = PNG.sync.read(shot);
      assert.equal(png.width, width * 4);
      ticks.push(
        states.map((s, i) => {
          if (!j && config === 'scaled') {
            const unit = scales[i];
            assert.equal(s.scale, unit, JSON.stringify(s));
            assert.equal(s.ratio, 1);
            assert.equal(s.zoom, 1);
            assert(Math.abs(s.shapes[0].w - Math.floor(44 * unit)) < 0.05, JSON.stringify(s));
            assert(Math.abs(s.shapes[2].w - 250 * unit) < 1, JSON.stringify(s));
            assert(Math.abs(s.row - 36 * unit) < 0.05);
            assert(Math.abs(s.sw - 64 * unit) < 0.05);
            assert(Math.abs(s.travel - 22 * unit) < 0.05);
            assert(Math.abs(s.thumb - 36 * unit) < 0.65);
            assert.equal(s.error, 0);
          }
          return s.shapes.map((q) => profiles(png, { ...q, x: q.x + i * width }));
        })
      );
    }
    for (const [i, k] of scales.entries())
      for (const [j, kind] of ['circle', 'pill', 'menu'].entries()) {
        results.push({ config, k, kind, ...summary(ticks.map((t) => t[i][j])) });
      }
  }
  await writeFile(prefix + '.json', JSON.stringify(results, null, 2) + '\n');
  console.log(
    key,
    '1× arc response',
    results.filter((s) => s.config === 'scaled' && s.k === 1.375)
  );
  for (const row of results.filter((s) => s.config === 'scaled')) {
    const baseline = results.find((s) => s.config === 'fixed' && s.k === row.k && s.kind === row.kind);
    assert(row.contrast > 14 && row.width >= 1.26 && row.width < 1.85, JSON.stringify(row));
    assert(
      row.variation < baseline.variation * 0.6 && row.shimmer < baseline.shimmer * 0.65,
      JSON.stringify([row, baseline])
    );
  }
  // Author dimensions remain CSS pixels. On a short screen decide the
  // direction from the candidate compact list, including on a second open.
  const layout = await columns.at(-1).evaluate(async () => {
    const { GlassMenu, GlassWheel } = await import('/src/liquid-glass.js');
    const button = document.getElementById('origin');
    const panel = menu.panel;
    menu.close({ immediate: true, restore: false });
    const open = (y) => {
      button.style.top = y + 'px';
      menu.open();
      const { width, radius, up } = menu.surface.to;
      const result = { width, radius, up, compact: menu.layer.hasAttribute('data-pull-down') };
      menu.close({ immediate: true, restore: false });
      return result;
    };
    const poses = [open(254), open(420), open(254)];
    menu.destroy();
    const authored = new GlassMenu(button, panel, { width: 213, radius: 23, transition: 'pull-down' });
    authored.panel.focus = () => {};
    button.style.top = '80px';
    authored.open();
    const dimensions = [authored.surface.to.width, authored.surface.to.radius];
    authored.destroy();
    const wheel = [];
    for (const rowHeight of [undefined, 34]) {
      const input = document.createElement('select');
      input.innerHTML = '<option>A</option><option>B</option>';
      document.querySelector('main').append(input);
      const roll = new GlassWheel(input, { rowHeight });
      wheel.push([
        roll.height,
        roll.list.firstElementChild.offsetHeight,
        roll.list.getBoundingClientRect().height,
      ]);
      roll.destroy();
      input.remove();
    }
    return { poses, dimensions, wheel };
  });
  for (const i of [0, 2])
    assert.deepEqual(layout.poses[i], { width: 375, radius: 42, up: false, compact: true });
  assert.equal(layout.poses[1].up, true);
  assert.equal(layout.poses[1].compact, false);
  assert.deepEqual(layout.dimensions, [213, 23]);
  assert.deepEqual(layout.wheel, [
    [57, 57, 285],
    [34, 34, 170],
  ]);
  assert.deepEqual(errors, []);
  await page.close();
}
const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    await matrix(browser, key, url);
  });
} finally {
  server.close();
}
