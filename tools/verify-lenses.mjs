import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { difference as rgbDifference } from './rgb-difference.mjs';
const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
function difference(a, b, clip = 0.5) {
  const size = PNG.sync.read(a),
    other = PNG.sync.read(b);
  const { width: w, height: h } = size;
  assert.deepEqual([other.width, other.height], [w, h], 'The compared lenses must have settled');
  let total = 0,
    changed = 0,
    count = 0,
    max = 0;
  for (let y = Math.round(h * (0.5 - clip)); y < Math.floor(h * (0.5 + clip)); y++)
    for (let x = Math.round(w * (0.5 - clip)); x < Math.floor(w * (0.5 + clip)); x++) {
      const i = (y * w + x) * 4;
      const delta = Math.max(...[0, 1, 2].map((c) => Math.abs(size.data[i + c] - other.data[i + c])));
      if (delta > 16) changed++;
      total += delta;
      count++;
      max = Math.max(max, delta);
    }
  return { pixels: changed, mean: +(total / count).toFixed(2), max };
}
// A dark horizontal track on white. Measure both flanks at the
// midpoint between the transmitted ink and the local clear glass.
function stripe(output, dpr, fraction = 0.5) {
  const { data, width: w, height: h } = PNG.sync.read(output);
  const samples = [];
  const x = Math.floor(w * fraction);
  for (let y = Math.floor(11 * dpr); y < h - Math.floor(11 * dpr); y++) {
    const i = (y * w + x) * 4;
    samples.push((data[i] + data[i + 1] + data[i + 2]) / 3);
  }
  const lo = Math.min(...samples),
    hi = Math.max(...samples);
  assert(hi - lo > 80, 'No visible reference stripe');
  const mid = Math.floor(samples.length / 2);
  const cross = (dir) => {
    for (let j = mid; j >= 0 && j < samples.length; j += dir) {
      const threshold = (hi + lo) / 2;
      if (samples[j] <= threshold) continue;
      const last = samples[j - dir];
      return j - dir + (dir * (threshold - last)) / (samples[j] - last);
    }
    throw Error('No track edge');
  };
  const top = cross(-1) / dpr,
    bottom = cross(1) / dpr;
  return { top, bottom, height: bottom - top };
}
// Compare the two concentric ends of the lifted tab with the measured
// inner radius. Start at the centre and stop before the outer rim reflection.
function checkCap(frame, dpr, width, radius, direction) {
  let error = 0;
  for (let a = -Math.PI / 2; a <= Math.PI / 2; a += Math.PI / 72) {
    let r = 0;
    for (; r < radius + 3; r += 0.125) {
      const dx = direction * (width / 2 - radius + r * Math.cos(a));
      const x = Math.floor(frame.width / 2 + dpr * dx);
      const y = Math.floor(frame.height / 2 + dpr * r * Math.sin(a));
      if (frame.data[(y * frame.width + x) * 4 + 1] > 135) break;
    }
    error = Math.max(error, Math.abs(r - (radius * 174) / 196));
  }
  return error;
}

// Track all four sides during a slide and the release spring. The thin
// first reflection lives inside the tab rim. No samples should bleed onto
// the page, and the main plate should stay inside the measured envelope.
async function checkOutline(page, key, dpr, name, screenshot) {
  let capError = 0,
    outside = 255,
    recess = 0,
    spill = 0;
  for (const [step, position, pressure, pull, strain = 0] of [
    ['start', 0, 1, 0],
    ['rebound', 0.5, 1, 0, -0.22],
    ['near', 0.95, 1, 1],
    ['fast', 0.96, 1, 0, 0.22],
    ['end', 1, 1, 0],
    ['return', 1, 0.7, 0.6],
  ]) {
    const [w, h, lens] = await page.evaluate(
      ([id, position, level, pull, strain]) => {
        const t = lenses[id];
        t.pressure.reset(level);
        t.flex.state.pressure.reset(level);
        t.position.reset(position * (t.buttons.length - 1));
        t.vertical.reset(t.segment ? pull : 0);
        t.droplet.reset(strain);
        t.paint();
        for (const node of [t.rim, t.light?.el, t.inset]) if (node) node.style.visibility = 'hidden';
        t.lens.style.boxShadow = 'none';
        const rect = t.host.getBoundingClientRect();
        const [a, , , d] = t.segment ? [1, 0, 0, 1] : t.flex.matrix;
        const l = t.lens.getBoundingClientRect();
        const [rx, ry] = t.lens.style.borderRadius.split('/').map(parseFloat);
        return [
          rect.width * a,
          rect.height * d,
          {
            x: l.x + l.width / 2 - rect.x - rect.width / 2,
            y: l.y + l.height / 2 - rect.y - rect.height / 2,
            width: l.width,
            rx: (rx * l.width) / t.w,
            ry: ((ry || rx) * l.height) / t.h,
          },
        ];
      },
      [name, position, pressure, pull, strain]
    );
    await page.waitForTimeout(65);
    const frame = PNG.sync.read(await screenshot('#' + name, name + '-' + step, 20));
    const r = h / 2;
    if (name === 'tabs' && (step === 'start' || step === 'end')) {
      capError = Math.max(capError, checkCap(frame, dpr, w, r, step === 'end' ? 1 : -1));
    }
    for (let y = 0; y < frame.height; y++) {
      for (let x = 0; x < frame.width; x++) {
        const px = (x + 0.5 - frame.width / 2) / dpr;
        const dx = Math.abs(px);
        const dy = (y + 0.5 - frame.height / 2) / dpr;
        const distance = Math.hypot(Math.max(0, dx - w / 2 + r), dy) - r;
        const green = frame.data[4 * (y * frame.width + x) + 1];
        const ax = Math.max(0, Math.abs(px - lens.x) - lens.width / 2 + lens.rx);
        const depth = (1 - Math.hypot(ax / lens.rx, (dy - lens.y) / lens.ry)) * lens.ry;
        // Include the antialiased outer clip. A fractional device scale
        // can shift its centre by a pixel relative to this CSS rect.
        const glint = name === 'tabs' && depth >= -1.5 && depth < 0.105 * lens.ry + 0.8;
        if (distance > 3.5 && !glint) outside = Math.min(outside, green);
        if (green < 135 && !glint) spill = Math.max(spill, distance);
        if (green >= 135) recess = Math.max(recess, -distance);
      }
    }
    assert(outside > 235, [key, dpr, name, step, 'stray pixel outside the rail', outside].join(' '));
    const info = JSON.stringify({ key, dpr, name, step, spill, recess, capError });
    assert(spill < 1.5 && recess < r * (name === 'tabs' ? 0.112 : 0.183) + 1.5, info);
    assert(capError < 1.65, info);
  }
  return { capError: +capError.toFixed(2), spill: +spill.toFixed(2), recess: +recess.toFixed(2) };
}
// At fractional DPR a later compositor tile can round even the identical
// control differently. Put both copies in one frame, separated by an
// integral number of device pixels at every tested scale.
async function idleSwitch(p, prefix, dpr, gradient) {
  const spacing = 128;
  const clip = await p.evaluate(
    ({ spacing, gradient }) => {
      const { shell, thumb, lens } = lenses.switch;
      const holder = document.createElement('div');
      holder.id = 'idle-comparison';
      holder.style.cssText = 'position:fixed;inset:0;z-index:10;pointer-events:none;background:white';
      const { x, y } = shell.getBoundingClientRect();
      const index = [...thumb.children].indexOf(lens.pane);
      for (const dx of [0, spacing]) {
        const item = shell.cloneNode(true);
        Object.assign(item.style, { position: 'absolute', left: x + dx + 'px', top: y + 'px' });
        const knob = item.querySelector('.lg-knob');
        if (dx) knob.children[index].style.background = gradient;
        item.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
        holder.append(item);
      }
      document.body.append(holder);
      const [a, b] = [...holder.querySelectorAll('.lg-knob')].map((el) => el.getBoundingClientRect());
      if (!a.width || b.x - a.x !== spacing || a.y !== b.y) throw Error('Unaligned switch comparison');
      return {
        x: Math.floor(a.x / 4) * 4 - 4,
        y: Math.floor(a.y / 4) * 4 - 4,
        width: spacing + Math.ceil(a.width / 4) * 4 + 12,
        height: Math.ceil(a.height / 4) * 4 + 12,
      };
    },
    { spacing, gradient }
  );
  const pair = PNG.sync.read(await p.screenshot({ clip, path: prefix + '-switch-idle.png' }));
  await p.locator('#idle-comparison').evaluate((el) => el.remove());
  const crop = (dx) => {
    const out = new PNG({ width: pair.width - spacing * dpr, height: pair.height });
    PNG.bitblt(pair, out, dx, 0, out.width, out.height, 0, 0);
    return out.data;
  };
  const before = crop(spacing * dpr);
  assert(
    before.some((n) => n < 60),
    'Missing switch track'
  );
  return rgbDifference(crop(0), before);
}
async function check(browser, key, dpr) {
  const p = await browser.newPage({
    viewport: { width: 560, height: 780 },
    deviceScaleFactor: dpr,
    colorScheme: 'light',
  });
  p.setDefaultTimeout(6000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.stack));
  const prefix = '.test-output/' + key + '-optics-' + dpr;
  const screenshot = async (selector, name, margin = 0) => {
    const { x, y, width, height } = await p.locator(selector).boundingBox();
    return p.screenshot({
      clip: { x: x - margin, y: y - margin, width: width + 2 * margin, height: height + 2 * margin },
      path: prefix + '-' + name + '.png',
    });
  };
  const api = (f) => p.evaluate(f);
  await p.goto(url + '/test/blank.html');
  await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
  await p.addStyleTag({
    content: `
 body{display:flex;flex-direction:column;align-items:center;background:white;gap:44px;padding-top:35px}
 #segment{width:348px;color:#17181b;background:repeating-linear-gradient(90deg,#e8eaef 0 9px,#97a6b9 9px 11px)}
 #tabs{display:flex;align-items:stretch;width:342px;height:64px;border-radius:40px}
 #tabs::before{content:'';position:absolute;inset:0;z-index:-3;border-radius:inherit;transform:var(--lg-rail-transform,none);background:var(--plate,linear-gradient(to bottom,#213859,#89b8c1))}
 #tabs button{flex:1;min-width:0;background:none;color:white;font-size:20px;border:0;font-weight:500}
 .lg-range{width:342px}
 `,
  });
  // Freeze JS-driven light fields while comparing the same glass with
  // and without refraction. Avoid counting late pulse frames as blur.
  await p.clock.install();
  await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now() + 1450)));
  const results = {};
  await api(async () => {
    const { GlassSegment, GlassTabs, GlassSlider, GlassSwitch } = await import('/src/liquid-glass.js');
    document.body.innerHTML = `<div id="segment"><button>30 FPS</button><button>60 FPS</button></div><div id="tabs"><button>Photo</button><button>Search</button><button>Albums</button></div><input type="range" value="45" id="range"><input type="checkbox" checked id="toggle">`;
    window.lenses = {
      segment: new GlassSegment(document.querySelector('#segment')),
      tabs: new GlassTabs(document.querySelector('#tabs'), { selected: 1, glass: false }),
      slider: new GlassSlider(document.querySelector('#range')),
      switch: new GlassSwitch(document.querySelector('#toggle')),
    };
  });
  for (const [name, trigger, selector] of [
    ['segment', '#segment button:first-child', '#segment [data-glass-selector]'],
    ['tabs', '#tabs', '#tabs [data-glass-selector]'],
    ['slider', '#range', '.lg-range .lg-knob'],
    ['switch', '#toggle', '.lg-switch .lg-knob'],
  ]) {
    const thumb = name === 'slider' || name === 'switch';
    const restingFilter = () =>
      p.evaluate((id) => getComputedStyle(lenses[id].lens.pane).backdropFilter, name);
    if (thumb) assert.equal(await restingFilter(), 'none', name + ' idle');
    const switchGloss = () =>
      p.evaluate(() => getComputedStyle(lenses.switch.lens.pane).backgroundImage);
    if (name === 'switch') assert.equal(await switchGloss(), 'none', 'idle switch gradient');
    const b = await p.locator(trigger).boundingBox();
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await p.mouse.down();
    await p.clock.runFor(1800);
    assert(await p.evaluate((name) => !lenses[name].frame && !lenses[name].raf, name));
    const gloss = name === 'switch' && (await switchGloss());
    if (name === 'switch') assert.match(gloss, /^linear-gradient/);
    const baseline = await screenshot(selector, name, 10);
    const pane = await p.evaluate((id) => {
      const lens = lenses[id];
      const pane = (lens.backdrop || lens.lens).pane;
      const oldFilter = pane.style.backdropFilter;
      // Removing the backdrop altogether can change the compositor's
      // rounding on the gradient behind the text. Keep the layer for
      // the centre comparison, but remove all blur and displacement.
      pane.style.backdropFilter = id === 'tabs' || id === 'segment' ? 'blur(0px)' : 'none';
      return oldFilter;
    }, name);
    assert(pane.includes('url('));
    const identity = thumb ? null : await screenshot(selector, name + '-identity', 10);
    if (identity)
      await p.evaluate((id) => {
        lenses[id].backdrop.pane.style.backdropFilter = 'none';
      }, name);
    await p.waitForTimeout(110);
    const original = await screenshot(selector, name + '-plain', 10);
    const diff = difference(baseline, original);
    results[name] = diff;
    if (name === 'tabs' || name === 'segment') {
      // Native text should be unchanged in the centre even as the rim
      // bends the same live backdrop. Allow one code for compositing.
      const core = difference(baseline, identity, 0.12);
      assert(core.max <= 1, name + ' blurred the centre ' + JSON.stringify(core));
      diff.coreMax = core.max;
    }
    {
      await p.evaluate((id) => {
        const item = lenses[id];
        const track = item.track || item.host;
        if (id === 'tabs') track.style.setProperty('--plate', '#121212');
        else track.style.background = '#121212';
        if (item.fill) item.fill.style.background = 'transparent';
        if (item.buttons) for (const b of item.buttons) b.style.visibility = 'hidden';
        // A multi-pixel bar also tests subpixel minification at DPR 1.
        if (id === 'slider') track.style.height = '30px';
      }, name);
      const plain = await screenshot(selector, name + '-band', 10);
      await p.evaluate(
        ([id, filter]) => {
          const item = lenses[id];
          (item.backdrop || item.lens).pane.style.backdropFilter = filter;
        },
        [name, pane]
      );
      await p.waitForTimeout(100);
      const curved = await screenshot(selector, name + '-refracted', 10);
      const inner = stripe(curved, dpr).height,
        outer = stripe(plain, dpr).height;
      if (name === 'segment' || name === 'tabs') {
        // The inner image is centred but thinner. Measure each edge
        // separately, so translating a full-height band cannot pass.
        const ratio = name === 'tabs' ? 174 / 196 : 76 / 93;
        let error = 0,
          center = 0;
        for (const x of [0.29, 0.5, 0.71]) {
          const a = stripe(plain, dpr, x),
            b = stripe(curved, dpr, x);
          const top = b.top - a.top,
            bottom = a.bottom - b.bottom;
          const target = (a.height * (1 - ratio)) / 2;
          error = Math.max(error, Math.abs(top - target), Math.abs(bottom - target));
          center = Math.max(center, Math.abs(top - bottom) / 2);
        }
        diff.edgeError = +error.toFixed(2);
        diff.centerError = +center.toFixed(2);
        assert(
          error < 0.95 && center < 0.65,
          JSON.stringify({ name, dpr, error, center, inner, outer })
        );
      } else {
        assert(inner / outer < 0.94 && inner / outer > 0.64, name + ' should make the track smaller');
      }
      diff.inside = +inner.toFixed(2);
      diff.outside = +outer.toFixed(2);
    }
    await p.mouse.up();
    await p.clock.runFor(800);
    if (thumb) {
      await p.clock.runFor(1000);
      assert.equal(await restingFilter(), 'none', name + ' after release');
    }
    if (name === 'switch') {
      assert.equal(await switchGloss(), 'none', 'settled switch gradient');
      diff.idle = await idleSwitch(p, prefix, dpr, gloss);
      assert(diff.idle.max <= 6 && diff.idle.mean < 0.2, JSON.stringify(diff.idle));
    }
  }
  for (const name of ['segment', 'tabs']) {
    results[name].contour = await checkOutline(p, key, dpr, name, screenshot);
  }
  console.log(key, dpr, results);
  await writeFile(prefix + '.json', JSON.stringify(results, null, 2));
  assert.deepEqual(errors, []);
  for (const [lens, min] of [
    ['segment', 55],
    ['tabs', 60],
    ['slider', 8],
    ['switch', 24],
  ])
    assert(results[lens].pixels > min * dpr * dpr, lens + ' shows too little refraction');
  await p.close();
}
// Drag one lens across a single solid SVG stroke and a single run of text.
// Test actual pixels, not aria state, so whole-button tinting cannot pass.
async function checkInk(browser, key) {
  const p = await browser.newPage({ viewport: { width: 660, height: 490 }, deviceScaleFactor: 2 });
  await p.goto(url + '/test/blank.html');
  await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
  await p.addStyleTag({
    content: `
    body {display:grid;gap:80px;justify-content:center;padding:60px 0}
    .lg-ui section {width:320px;color:var(--lg-ink);--lg-tab-background:#777;--lg-segment-track:#777}
    .lg-ui section button{font: 26px/1 monospace;display:flex;align-items:center;justify-content:center;padding:0}
    .lg-ui section[data-lg] button svg {width:100px;height:16px}
    .lg-ui[data-custom] section button[aria-pressed=true] {color:rgb(26, 204, 109)}
    .lg-ui[data-custom] section button:first-of-type[aria-pressed=true] {color:rgb(197, 36, 164)}
  `,
  });
  await p.clock.install();
  await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now() + 1450)));
  await p.evaluate(async () => {
    const { enhance } = await import('/src/liquid-glass.js');
    document.body.classList.add('lg-ui');
    const labels =
      '<button><svg viewBox="0 0 100 16" fill="currentColor"><rect width="100" height="16"/></svg></button><button>██████</button>';
    document.body.innerHTML =
      '<section class="lg-tabs" data-lg="tabs">' +
      labels +
      '</section><section data-lg="segment">' +
      labels +
      '</section>';
    window.ui = enhance();
    await document.fonts.ready;
  });
  for (const [theme, custom] of [
    ['light', false],
    ['dark', false],
    ['light', true],
    ['dark', true],
  ]) {
    await p.evaluate(
      ([theme, custom]) => {
        document.body.dataset.lgTheme = theme;
        document.body.toggleAttribute('data-custom', custom);
      },
      [theme, custom]
    );
    await p.clock.runFor(440);
    for (const type of ['tabs', 'segment']) {
      const row = p.locator('[data-lg="' + type + '"]');
      const b = await row.boundingBox();
      const y = b.y + b.height / 2;
      await p.mouse.move(b.x + b.width / 4, y);
      await p.mouse.down();
      await p.clock.runFor(370);
      // Approach the centre from either side so the same glyph uses
      // each of the custom selection colours without a new pointerdown.
      const delta = custom && theme === 'dark' ? -2 : 2;
      await p.mouse.move(b.x + b.width / 2 + delta, y, { steps: 12 });
      await p.clock.runFor(1800);
      const r = await row.locator('[data-glass-selector]').boundingBox();
      const { color, spotColors } = await row.evaluate((el) => {
        const active = el.querySelector('button[aria-pressed=true]');
        const color = getComputedStyle(active).color;
        const spots = el.querySelectorAll('button > [data-lg-glyph] > span > span');
        return { color, spotColors: [...spots].map((node) => getComputedStyle(node).backgroundColor) };
      });
      assert.deepEqual(spotColors, [color, color]);
      const expected = color
        .match(/[0-9]+/g)
        .slice(0, 3)
        .map(Number);
      if (custom) assert.deepEqual(expected, delta > 0 ? [26, 204, 109] : [197, 36, 164]);
      else if (type === 'tabs') assert(expected[2] - expected[0] > 85);
      else assert(Math.max(...expected) - Math.min(...expected) < 10);
      const frame = PNG.sync.read(
        await p.screenshot({
          path:
            '.test-output/' + [key, custom ? 'split-custom' : 'split', theme, type].join('-') + '.png',
        })
      );
      const pixel = (x, y) => {
        const index = (Math.floor(2 * y) * frame.width + Math.floor(2 * x)) * 4;
        return Array.from(frame.data.subarray(index, index + 3));
      };
      for (const side of [-1, 1]) {
        const edge = r.x + (side < 0 ? 0 : r.width);
        const inside = pixel(edge - side * 8, y);
        // Full-block glyphs still have subpixel seams between characters.
        const samples = Array.from({ length: 7 }, (_, i) => pixel(edge + side * (i + 5), y));
        const outside = [0, 1, 2].map((k) => samples.map((p) => p[k]).sort((a, b) => a - b)[3]);
        const message = JSON.stringify({ type, theme, custom, side, inside, outside, expected });
        // Only the glass tab bar receives contact light. A segment
        // should show the selected ink without a white overlay.
        const target = type === 'tabs' ? expected.map((v) => (5 * v + 255) / 6) : expected;
        assert(
          inside.every((v, i) => Math.abs(v - target[i]) < (type === 'tabs' ? 13 : 4)),
          message
        );
        assert(Math.max(...outside) - Math.min(...outside) < 15, message);
        assert(theme === 'dark' ? outside[0] > 204 : outside[0] < 100, message);
      }
      const track = pixel(b.x + b.width / 2, y);
      assert(Math.max(...track) - Math.min(...track) < 15, 'Do not tint the track ' + track);
      await p.mouse.up();
      await p.clock.runFor(1600);
      assert.equal(await row.locator('[data-lg-glyph]').count(), 0);
      assert.equal(await row.getAttribute('data-lg-lens-ink'), null);
    }
  }
  // Load the font of one label while holding a different one. The ready
  // labels should split immediately, and the last one should catch up
  // without waiting for a second pointerdown.
  let resume;
  const pending = new Promise((resolve) => {
    resume = resolve;
  });
  await p.route('**/slow.woff2', async (route) => {
    await pending;
    await route.fulfill({ path: 'assets/NotoSansSC-UI.woff2', contentType: 'font/woff2' });
  });
  await p.evaluate(async () => {
    const { GlassSegment } = await import('/src/liquid-glass.js');
    ui.destroy();
    document.body.innerHTML =
      '<section id="numbers"><button style="font-variant-numeric:tabular-nums">1×</button><button>OK</button><button style="font-family:Delayed">山湖</button></section>';
    const face = new FontFace('Delayed', 'url("/slow.woff2")', { display: 'swap' });
    document.fonts.add(face);
    face.load();
    window.numbersControl = new GlassSegment(document.querySelector('#numbers'));
  });
  await p.clock.runFor(260);
  const numbers = p.locator('#numbers');
  const n = await numbers.boundingBox();
  await p.mouse.move(n.x + n.width / 6, n.y + n.height / 2);
  await p.mouse.down();
  await p.clock.runFor(800);
  const masked = () =>
    numbers
      .locator('button')
      .evaluateAll((list) => list.map((node) => node.style.webkitTextFillColor === 'transparent'));
  try {
    assert.deepEqual(await masked(), [true, true, false]);
  } finally {
    resume();
  }
  await p.evaluate(() => document.fonts.ready);
  await p.clock.runFor(120);
  assert.deepEqual(await masked(), [true, true, true]);
  await p.mouse.up();
  await p.clock.runFor(1200);
  await p.evaluate(() => numbersControl.destroy());
  assert.deepEqual(await masked(), [false, false, false]);
  assert.equal(await numbers.getAttribute('class'), null);
  await p.close();
  console.log(
    key,
    'selection colours, split text, icon, numeric cells, delayed font and neutral background OK'
  );
}
try {
  await browsers(async (browser, key) => {
    for (const dpr of [1, 1.25, 1.5, 1.75, 2]) await check(browser, key, dpr);
    await checkInk(browser, key);
  });
} finally {
  server.close();
}
