import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';

const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
async function inspect(browser, key, dpr) {
  const page = await browser.newPage({
    viewport: { width: 720, height: 315 },
    deviceScaleFactor: dpr,
    colorScheme: 'dark',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + '/test/blank.html');
  await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
  await page.addStyleTag({
    content: `
    body {margin:0;background:#000;color:white;color-scheme:dark}
    nav {position:absolute;left:32px;top:48px;width:650px}
    input {caret-color:transparent!important}
    #custom {position:absolute;left:536.75px;top:190.75px;width:115.5px;height:60.5px;
      color:white;border:none;background:none;padding:0;border-radius:999px;box-sizing:border-box}
    #pair {top:190px;width:max-content}
    #pair button {width:116px}
  `,
  });
  await page.clock.install();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1300)));
  await page.evaluate(async () => {
    const { GlassButton, GlassSearch, GlassPicker, GlassGroup, glassFor } = await import(
      '/src/liquid-glass.js'
    );
    document.body.dataset.theme = 'dark';
    document.body.setAttribute('data-lg-tint', '');
    document.body.innerHTML = `<nav class="lg-ui lg-toolbar"><button data-lg-icon></button>
      <input type="search" aria-label="Search"><select><option>Default</option></select>
      <button data-lg-icon></button></nav>
      <button id="custom"></button><nav class="lg-ui lg-toolbar" id="pair"><button></button><button></button></nav>`;
    const buttons = [...document.querySelectorAll('button')];
    buttons.forEach((b) => new GlassButton(b, { styled: b.id !== 'custom', adaptive: false }));
    new GlassSearch(document.querySelector('input'), { adaptive: false });
    new GlassPicker(document.querySelector('select'));
    window.group = GlassGroup.connect(document.querySelector('#pair'), { contactOnly: true });
    window.items = [
      buttons[0],
      document.querySelector('.lg-search'),
      document.querySelector('.lg-picker-button'),
      ...buttons.slice(1),
    ].map((el) => glassFor(el));
    window.ready = new Promise((done) => {
      const obs = new ResizeObserver((entries) => {
        for (const e of entries) {
          const box = e.devicePixelContentBoxSize[0];
          e.target.pixels = [box.inlineSize, box.blockSize];
        }
        if (items.every((g) => g.root.pixels)) done();
      });
      for (const { root } of items) obs.observe(root, { box: 'device-pixel-content-box' });
    });
    await document.fonts.ready;
  });
  const tick = async (ms) => {
    await page.clock.runFor(ms);
    await page.waitForTimeout(60);
  };
  await tick(320);
  await page.evaluate(() => window.ready);
  const take = async (name) => {
    const layout = await page.evaluate(() =>
      items.map((g) => {
        const r = g.root.getBoundingClientRect();
        const image = g.root.querySelector('feImage');
        return {
          x: r.x,
          y: r.y,
          w: r.width,
          h: r.height,
          phys: g.root.pixels,
          attr: ['width', 'height'].map((dim) => Number(image.getAttribute(dim)) * devicePixelRatio),
          pane: [g.backdrop.pane.style.width, g.backdrop.pane.style.height].map(
            (x) => parseFloat(x) * devicePixelRatio
          ),
          joined: g.host.hasAttribute('data-lg-joined'),
        };
      })
    );
    const im = PNG.sync.read(
      await page.screenshot({ path: '.test-output/' + key + '-edges-' + dpr + '-' + name + '.png' })
    );
    const at = (x, y) => im.data[4 * (im.width * Math.floor(y) + Math.floor(x)) + 1];
    const edges = layout.map(({ x, y, w, h }) => {
      const a = Math.round(x * dpr),
        b = Math.round(y * dpr),
        c = Math.round((x + w) * dpr) - 1,
        d = Math.round((y + h) * dpr) - 1;
      const u = (a + c) / 2,
        v = (b + d) / 2;
      const scan = (f) => Array.from({ length: Math.ceil(dpr * 3) + 1 }, (_, i) => f(i));
      return [
        scan((i) => at(u, b + i)),
        scan((i) => at(u, d - i)),
        scan((i) => at(a + i, v)),
        scan((i) => at(c - i, v)),
      ];
    });
    return { layout, edges, im };
  };
  const idle = await take('idle');
  const focus = idle.layout[1];
  await page.mouse.move(focus.x + focus.w / 2, focus.y + 30);
  await page.mouse.down();
  await tick(224);
  const held = await take('held');
  await page.mouse.up();
  await tick(1120);
  const released = await take('released');
  await page.mouse.click(focus.x + 40, focus.y + 30);
  await tick(1008);
  const twice = await take('twice');
  await page.evaluate(() => document.activeElement.blur());
  const pair = idle.layout[5];
  await page.mouse.move(pair.x + pair.w / 2, pair.y + 30);
  await page.mouse.down();
  await tick(256);
  const joined = await take('joined');
  await page.mouse.up();
  await tick(1120);
  // Move the fractional box to change the physical size without changing
  // clientWidth or the width configured by the author.
  await page.locator('#custom').evaluate((el) => {
    el.style.left = '536.25px';
    el.style.top = '190.25px';
  });
  await tick(160);
  const moved = await take('moved');
  const delta = (other, r) => {
    let err = 0,
      count = 0;
    for (let y = Math.ceil(r.y * dpr) - 2; y < (r.y + r.h) * dpr + 2; y++)
      for (let x = Math.ceil(r.x * dpr) - 2; x < (r.x + r.w) * dpr + 2; x++) {
        // Focusing the field intentionally brightens its search glyph.
        if (x > (r.x + 10) * dpr && x < (r.x + 48) * dpr && y > (r.y + 10) * dpr && y < (r.y + 50) * dpr)
          continue;
        const i = 4 * (idle.im.width * y + x);
        const e = Math.abs(other.im.data[i + 1] - idle.im.data[i + 1]);
        err = Math.max(err, e);
        if (e > 1) count++;
      }
    return { err, count };
  };
  const record = {
    dpr,
    idle: idle.edges,
    layout: idle.layout,
    held: held.edges[1],
    joined: joined.edges.slice(5),
    moved: moved.edges[4],
    changed: [released, twice].map((v) => delta(v, focus)),
    errors,
  };
  for (const snapshot of [idle, released, twice, moved])
    for (const { attr, pane, phys } of snapshot.layout) {
      if (!phys || !attr.every((n, i) => Math.abs(n - phys[i]) < 0.001 && Math.abs(pane[i] - n) < 0.01))
        errors.push('raster mismatch ' + JSON.stringify({ attr, pane, phys }));
    }
  if (
    !idle.layout.every(
      (v, i) => i === 4 || (Math.abs(v.h - 60) < 0.001 && v.phys[1] === Math.round(60 * dpr))
    )
  )
    errors.push('size');
  if (!joined.layout[5].joined || !joined.layout[6].joined || idle.layout.some((v) => v.joined))
    errors.push('fusion');
  const peaks = (s) => s.map((side) => Math.max(...side));
  for (const sides of [...idle.edges, moved.edges[4]]) {
    const first = sides.map((line) => line[0]);
    if (sides.some((line) => line[0] - line.at(-1) < 12) || Math.max(...first) - Math.min(...first) > 10)
      errors.push('clipped edge ' + JSON.stringify(sides));
  }
  for (const [pressed, rest] of [
    [record.held, idle.edges[1]],
    [record.joined[0], idle.edges[5]],
  ]) {
    for (const side of [0, 1])
      if (
        peaks(pressed)[side] < peaks(rest)[side] + 25 ||
        peaks(pressed)[side] < pressed[side].at(-1) + 20
      )
        errors.push('unlit contact crest');
  }
  if (peaks(record.joined[1])[0] < peaks(idle.edges[6])[0] - 6) errors.push('tint covers neighbour');
  if (peaks(record.joined[0])[3] > record.joined[0][3].at(-1) + 5) errors.push('bright seam at neck');
  if (record.changed.some((d) => d.err > 1)) errors.push('changed search');
  await page.close();
  return record;
}
try {
  const results = new Map();
  for (const dpr of [1, 1.25, 1.5, 1.75, 2]) {
    // Playwright's per-context emulation alone changes devicePixelRatio
    // but leaves Chromium's layout pixel grid at the host scale.
    await browsers(
      async (browser, key) => {
        if (!results.has(key)) results.set(key, []);
        const r = await inspect(browser, key, dpr);
        results.get(key).push(r);
        console.log(
          key,
          dpr,
          JSON.stringify({
            errors: r.errors.slice(0, 2),
            diff: r.changed,
            custom: r.idle[4],
            moved: r.moved,
          })
        );
      },
      ['--force-device-scale-factor=' + dpr]
    );
  }
  for (const [key, data] of results) {
    await writeFile('.test-output/' + key + '-edges.json', JSON.stringify(data, null, 2));
    assert.deepEqual(
      data.flatMap((r) => r.errors),
      []
    );
  }
} finally {
  server.close();
}
