// Measure the unmodified photo animation using trusted key presses and
// Chromium presentation events. Never talks to an application server.
// node tools/benchmark-gallery-viewer.mjs --channel=chrome --runs=3 [--gpu]
// --compare=DIR alternates the working tree with a local copy of its three
// viewer assets. The copy must implement the same two-page transition.
// --rim disables just the perimeter colour in the comparison group.
// --layers compares four treatments with the same layout (four runs by default).
import { chromium } from 'playwright';
import { parseArgs } from 'node:util';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import {
  galleryFixture,
  galleryJpegs,
  galleryOrigin,
  galleryWeb,
  routeGallery,
} from './gallery-fixture.mjs';
import {
  startTrace,
  finishTrace,
  displayWindow,
  median,
  coveredMs,
  inspectFrameGap,
} from './compositor-trace.mjs';

const { values } = parseArgs({
  options: {
    channel: { type: 'string', default: 'chrome' },
    runs: { type: 'string' },
    dpr: { type: 'string', default: '1.5' },
    compare: { type: 'string' },
    rim: { type: 'boolean' },
    layers: { type: 'boolean' },
    gpu: { type: 'boolean' },
    save: { type: 'boolean' },
  },
});
const { channel, gpu, save, compare, rim, layers } = values;
const runs = Number(values.runs ?? (layers ? 4 : 3)),
  dpr = Number(values.dpr);
assert.ok([compare, rim, layers].filter(Boolean).length <= 1, 'Choose --compare, --rim or --layers');
assert.ok(['chrome', 'msedge'].includes(channel));
assert.ok(Number.isInteger(runs) && runs > 0 && dpr > 0 && Number.isFinite(dpr));
if (save) await mkdir('.test-output', { recursive: true });
const baseline = new Map();
if (compare)
  for (const asset of ['app.js', 'glass-ui.js', 'glass-ui.css'])
    baseline.set(asset, await readFile(join(compare, asset)));

const actions = '.lightbox > :is(.lb-panel,.lb-pages,.lb-share,.lb-copy,.lb-close)';
const overrides = {
  plain: '.lightbox > .lg-panel-optics::before {content:none!important}',
  css: '.lightbox > .lg-panel {backdrop-filter:blur(calc(18px * var(--lg-blur-scale,1))) saturate(1.52)!important}',
  controls:
    actions +
    ' [data-glass-pane] {backdrop-filter:none!important}' +
    actions +
    ' [data-glass-rim] {display:block!important}',
  none: '.lightbox > .lg-panel {backdrop-filter:none!important}',
};
// A missing panel, a disabled lens, or a collapsed page tray would also
// make the test faster. Inspect computed styles once, outside the trace.
async function checkLayers(page, variant, run) {
  const actual = await page.evaluate(() => {
    const host = document.querySelector('#lbPanel');
    const live = (selector) =>
      [...document.querySelectorAll(selector + ' [data-glass-pane]')].filter(
        (el) => el.offsetWidth && getComputedStyle(el).backdropFilter !== 'none'
      ).length;
    return {
      blur: getComputedStyle(host).backdropFilter.replace(/url\([^)]+\)/g, 'url'),
      rims: [...document.querySelectorAll('.lightbox > .lg-panel-optics')].filter(
        (el) => el.offsetWidth && getComputedStyle(el, '::before').content !== 'none'
      ).length,
      top: live('.lightbox > :is(.lb-share,.lb-copy,.lb-close)'),
      inner: live('.lightbox > :is(.lb-panel,.lb-pages)'),
      nav: live('.lightbox > :is(.lb-prev,.lb-next)'),
      width: host.clientWidth,
    };
  });
  console.log('probe', run, variant, JSON.stringify(actual));
  const base = 'blur(18px) saturate(1.52)';
  assert.deepEqual(actual, {
    blur: variant === 'none' ? 'none' : variant === 'css' ? base : base + ' url',
    rims: variant === 'plain' ? 0 : 2,
    top: variant === 'controls' ? 0 : 3,
    inner: 0,
    nav: 2,
    width: 340,
  });
}

const viewport = { width: 1376, height: 850 };
const width = 1800,
  height = 2400;
// Exercise both directions, with and without a page tray and when its
// appearance changes the available stage width. Record the first turn apart.
const moves = [
  ['ArrowRight', 10001, 0],
  ['ArrowDown', 10001, 1],
  ['ArrowDown', 10001, 2],
  ['ArrowUp', 10001, 1],
  ['ArrowLeft', 10000, 0],
  ['ArrowRight', 10001, 0],
  ['ArrowRight', 10002, 0],
  ['ArrowRight', 10003, 0],
  ['ArrowLeft', 10002, 0],
  ['ArrowLeft', 10001, 0],
  ['ArrowLeft', 10000, 0],
];
function observeTurns() {
  let id = 0;
  window.viewerFinished = 0;
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.isTrusted && !e.repeat && e.key.startsWith('Arrow')) performance.mark('key-' + ++id);
    },
    true
  );
  // Resource load events reach document in capture but skip window.
  document.addEventListener(
    'load',
    (e) => {
      if (id && e.target.id === 'lbImage') performance.mark('load-' + id);
    },
    true
  );
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (...args) {
    const a = animate.apply(this, args);
    if (this.classList.contains('glass-photo-strip')) {
      const n = id;
      performance.mark('queued-' + n);
      a.ready.then(() => performance.mark('active-' + n));
      a.finished.then(() => {
        performance.mark('finish-' + n);
        window.viewerFinished = n;
      });
    }
    return a;
  };
}
const round = (v) => (v == null ? null : +v.toFixed(1));
function measure(events, run, variant) {
  const main = events.find((event) => event.name === 'key-1');
  const layouts = gpu
    ? events
        .filter(
          (e) =>
            e.pid === main.pid &&
            e.tid === main.tid &&
            e.ph === 'X' &&
            (e.name === 'UpdateLayoutTree' || e.name === 'Layout')
        )
        .sort((a, b) => a.ts - b.ts)
    : [];
  return moves.map(([key], i) => {
    const mark = (label) => {
      const m = events.filter((e) => e.name === label + '-' + (i + 1));
      assert.equal(m.length, 1, label + ' for ' + key + ' ' + (i + 1));
      return m[0].ts;
    };
    const input = mark('key'),
      load = mark('load'),
      queued = mark('queued'),
      active = mark('active'),
      end = mark('finish');
    assert.ok(input <= load && load <= queued && queued <= active && active < end);
    const all = displayWindow(events, input, end);
    const motion = displayWindow(events, queued, end);
    const playing = displayWindow(events, active, end);
    const row = {
      variant,
      run,
      number: i + 1,
      key,
      phase: i === 0 ? 'first' : key === 'ArrowUp' || key === 'ArrowDown' ? 'page' : 'work',
      toLoad: round((load - input) / 1000),
      toAnimation: round((queued - input) / 1000),
      ready: round((active - queued) / 1000),
      playing: round((end - active) / 1000),
      playMax: round(playing.maxMs),
      playFps: round(playing.fps),
      animation: round((end - queued) / 1000),
      total: round((end - input) / 1000),
      frames: motion.frames,
      fps: round(motion.fps),
      p95: round(motion.p95ms),
      longest: round(motion.maxMs),
      withInput: round(all.maxMs),
    };
    if (gpu) {
      const work = layouts.filter((e) => e.ts < end && e.ts + e.dur > input);
      row.layoutCount = work.length;
      row.layoutMs = coveredMs(work, input, end);
      const gap = inspectFrameGap(events, all.gapStart, all.gapEnd, { origin: key, input });
      row.fxc = gap.waitFXCms;
      row.shader = gap.peakFXC;
      if (all.maxMs > 50) row.tasks = gap.tasks.slice(0, 4);
    }
    console.log(JSON.stringify(row));
    return row;
  });
}
async function trial(run, variant) {
  const browser = await chromium.launch({
    channel,
    headless: true,
    ignoreDefaultArgs: ['--force-color-profile=srgb'],
    args: ['--force-device-scale-factor=' + dpr],
  });
  try {
    const data = await galleryJpegs(browser, width, height);
    const page = await browser.newPage({
      viewport,
      deviceScaleFactor: dpr,
      offline: true,
      serviceWorkers: 'block',
      colorScheme: 'dark',
      reducedMotion: 'no-preference',
    });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const fixture = galleryFixture();
    for (const r of fixture.data('/api/records').items.slice(0, 2))
      Object.assign(r, { width, height, pages: 4, localPages: [0, 1, 2, 3] });
    await routeGallery(
      page,
      fixture,
      errors,
      variant === 'before' ? (name) => baseline.get(name) ?? readFile(join(galleryWeb, name)) : undefined
    );
    await page.route(/\/api\/(full|media)\/\d+\/\d+(\?|$)/, (route) => {
      const path = new URL(route.request().url()).pathname;
      const [pid, n] = path.split('/').slice(-2).map(Number);
      const body = data[(pid - 10000 + 4 * n) % data.length];
      if (path.startsWith('/api/media/'))
        return route.fulfill({
          json: { hasOriginal: true, ext: 'JPEG', origBytes: body.length, hasCompressed: false },
        });
      return route.fulfill({
        contentType: 'image/jpeg',
        headers: { 'cache-control': 'no-store' },
        body,
      });
    });
    await page.addInitScript(observeTurns);
    await page.goto(galleryOrigin);
    if (overrides[variant]) await page.addStyleTag({ content: overrides[variant] });
    await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth);
    await page.locator('.card .frame').first().click();
    await page.waitForFunction((w) => document.getElementById('lbImage').naturalWidth === w, width);
    await page.waitForSelector('.lg-photo-transfer', { state: 'detached' });
    await page.waitForSelector('.media-seg [data-media-version=orig].on[aria-pressed=true]');
    await page.mouse.move(600, 300);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(350);
    if (run === 1) {
      const { gpu: info } = await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo');
      console.log(channel, browser.version(), info.devices[0].deviceString, {
        viewport,
        dpr,
        width,
        height,
        runs,
        gpu: !!gpu,
        hdr: await page.evaluate(() => matchMedia('(dynamic-range: high)').matches),
      });
    }
    if (layers || rim) await checkLayers(page, variant, run);
    const cdp = await page.context().newCDPSession(page);
    await startTrace(cdp, { raster: !!gpu, timeline: !!gpu });
    for (const [i, [key, pid, index]] of moves.entries()) {
      await page.keyboard.press(key);
      await page.waitForFunction((n) => window.viewerFinished === n, i + 1, { polling: 50 });
      const state = await page.evaluate(() => [
        Number(lb.record.pid),
        lb.index,
        document.getElementById('lbImage').naturalWidth,
        document.querySelectorAll('.glass-photo-page').length,
      ]);
      assert.deepEqual(state, [pid, index, width, 1]);
      await page.waitForTimeout(150);
    }
    const trace = await finishTrace(
      cdp,
      save
        ? '.test-output/gallery-viewer-' +
            channel +
            '-' +
            dpr +
            '-' +
            (gpu ? 'gpu' : 'light') +
            '-' +
            variant +
            '-' +
            run +
            '.json.gz'
        : undefined
    );
    assert.deepEqual(errors, []);
    return measure(trace, run, variant);
  } finally {
    await browser.close();
  }
}
const samples = [];
const variants = layers
  ? ['current', 'css', 'controls', 'none']
  : rim
    ? ['plain', 'current']
    : compare
      ? ['before', 'current']
      : ['current'];
for (let i = 1; i <= runs; i++) {
  // In four runs each layer treatment occupies each position once and
  // precedes every other treatment once (balanced Latin square).
  const order = layers
    ? [0, 1, 3, 2].map((j) => variants[(i - 1 + j) % 4])
    : i % 2
      ? variants
      : variants.toReversed();
  for (const variant of order) samples.push(...(await trial(i, variant)));
}
for (const variant of variants)
  for (const phase of ['first', 'work', 'page']) {
    const rows = samples.filter((r) => r.variant === variant && r.phase === phase);
    const cols = [
      'toLoad',
      'toAnimation',
      'ready',
      'playing',
      'playMax',
      'playFps',
      'animation',
      'total',
      'frames',
      'fps',
      'p95',
      'longest',
      'withInput',
      ...(gpu ? ['layoutCount', 'layoutMs'] : []),
    ];
    console.log(
      'median',
      variant,
      phase,
      rows.length,
      JSON.stringify(Object.fromEntries(cols.map((k) => [k, median(rows, k)]))),
      'worst',
      Math.max(...rows.map((r) => r.withInput))
    );
  }
