import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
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
function thickness(output, dpr) {
  const { data, width: w, height: h } = PNG.sync.read(output);
  const samples = [];
  const x = Math.floor(w / 2);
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
  return (cross(1) - cross(-1)) / dpr;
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
 #segment{width:348px;color:#17181b}
 #tabs{display:flex;align-items:stretch;background:linear-gradient(to bottom,#213859,#89b8c1);width:342px;height:64px;border-radius:40px}
 #tabs button{flex:1;min-width:0;background:none;color:white;font-size:20px;border:0;font-weight:500}
 .lg-range{width:342px}
 `,
  });
  const results = {};
  await api(async () => {
    const { GlassSegment, GlassTabs, GlassSlider, GlassSwitch } = await import('/src/liquid-glass.js');
    document.body.innerHTML = `<div id="segment"><button>30 FPS</button><button>60 FPS</button></div><div id="tabs"><button>Photo</button><button>Search</button><button>Albums</button></div><input type="range" value="45" id="range"><input type="checkbox" checked id="toggle">`;
    window.lenses = {
      segment: new GlassSegment(document.querySelector('#segment')),
      tabs: new GlassTabs(document.querySelector('#tabs'), { selected: 1 }),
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
    const b = await p.locator(trigger).boundingBox();
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await p.mouse.down();
    await p.waitForFunction((name) => !lenses[name].frame && !lenses[name].raf, name);
    const baseline = await screenshot(selector, name, 10);
    const pane = await p.evaluate((id) => {
      const lens = lenses[id];
      const pane = (lens.backdrop || lens.lens).pane;
      const oldFilter = pane.style.backdropFilter;
      pane.style.backdropFilter = 'none';
      return oldFilter;
    }, name);
    assert(pane.includes('url('));
    await p.waitForTimeout(110);
    const original = await screenshot(selector, name + '-plain', 10);
    const diff = difference(baseline, original);
    results[name] = diff;
    if (name !== 'tabs') {
      await p.evaluate((id) => {
        const item = lenses[id];
        const track = item.track || item.host;
        track.style.background = '#121212';
        if (item.fill) item.fill.style.background = 'transparent';
        if (id === 'segment') for (const b of item.buttons) b.style.color = 'transparent';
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
      const curved = await screenshot(selector, name + '-smaller', 10);
      const inner = thickness(curved, dpr);
      const outer = thickness(plain, dpr);
      console.log(key, name, dpr, { inner, outer });
      assert(inner / outer < 0.94 && inner / outer > 0.64, name + ' should make the track smaller');
      diff.inside = +inner.toFixed(2);
      diff.outside = +outer.toFixed(2);
    }
    await p.mouse.up();
    await p.waitForTimeout(80);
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
try {
  await browsers(async (browser, key) => {
    for (const dpr of [1, 2]) await check(browser, key, dpr);
  });
} finally {
  server.close();
}
