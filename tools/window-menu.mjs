// Continuous HDR handoff check. Use a fresh, local-only browser window
// on the primary monitor and never call page.screenshot while measuring.
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';
const [channel = 'chrome', mode = 'experimental'] = process.argv.slice(2);
const { url, server } = await serve();
const token = randomBytes(16).toString('hex');
let browser, capture;
try {
  browser = await chromium.launch({
    channel,
    headless: false,
    ignoreDefaultArgs: ['--force-color-profile=srgb'],
    args: [
      '--enable-automation',
      '--window-position=108,98',
      '--window-size=1270,938',
      mode === 'experimental' ? '--enable-experimental-web-platform-features' : '--no-experiments',
    ],
  });
  const page = await browser.newPage({ viewport: null, hasTouch: true });
  await page.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(url + '/')
      ? r.continue()
      : r.abort()
  );
  page.setDefaultTimeout(8000);
  await page.goto(url + '/demo/phone.html');
  await page.waitForSelector('body[data-ready]');
  const f = page.frames()[1];
  const wait = (ms) => page.waitForTimeout(ms);
  await f.evaluate(() => document.fonts.ready);
  await wait(450);
  const point = async (sel) => {
    const b = await f.locator(sel).first().boundingBox();
    return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2), Math.round(b.width / 2)];
  };
  const [x, y, r] = await point('#more');
  const { w, h, hdr, dpr } = await page.evaluate(
    ({ token, x, y }) => {
      document.title = 'LiquidGlass-HDR-' + token;
      const marker = document.createElement('i');
      marker.style.cssText =
        'position:fixed;left:' +
        (x - 76) +
        'px;top:' +
        (y - 3) +
        'px;width:18px;height:6px;background:linear-gradient(to right,#f0f 6px,#0f0 6px 12px,white 12px);pointer-events:none;z-index:2147483647';
      document.body.append(marker);
      return {
        w: innerWidth,
        h: innerHeight,
        hdr: matchMedia('(dynamic-range: high)').matches,
        dpr: devicePixelRatio,
      };
    },
    { token, x, y }
  );
  console.log(channel, mode, { w, h, hdr, dpr, x, y, r });
  assert.equal(dpr, 1);
  await f.evaluate(() => {
    window.events = [];
    for (const type of ['pointerdown', 'pointerup', 'glassopen', 'glassclose', 'glassaction'])
      document.addEventListener(
        type,
        (e) => events.push([Date.now(), type, e.target.id || e.target.className]),
        true
      );
  });
  await wait(240);
  const samples = [];
  capture = spawn('.test-output/levels.exe', [token, 'sequence', w, h, x, y, r].map(String), {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const lines = createInterface({ input: capture.stdout });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('No registered frame')), 4500);
    capture.once('error', reject);
    capture.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error('WGC exited ' + code));
    });
    lines.on('line', (data) => {
      samples.push(JSON.parse(data));
      clearTimeout(timeout);
      resolve();
    });
  });
  const layer = '.lg-menu-layer:popover-open';
  let report = [];
  for (const method of [
    'takeover',
    'quick',
    'outside',
    'choose',
    'hold',
    'touch',
    'reverse',
    'drag',
    'blank',
    'repeat',
  ]) {
    const start = Date.now();
    if (method === 'hold') {
      await page.mouse.move(x, y);
      await page.mouse.down();
    } else if (method === 'touch') await page.touchscreen.tap(x, y);
    else if (method !== 'takeover')
      await page.mouse.click(x, y, { delay: method === 'outside' ? 120 : 1 });
    if (method === 'reverse' || method === 'quick') await wait(method === 'quick' ? 175 : 294);
    else if (method !== 'takeover') await f.waitForSelector(layer + '[data-state=open]');
    let release = 0;
    if (method === 'blank') {
      await page.mouse.move(x - 110, y - 17);
      await page.mouse.down();
      await wait(390);
      release = Date.now();
      await page.mouse.up();
      await wait(670);
      assert.equal(await f.getAttribute('#more', 'aria-expanded'), 'true');
    }
    if (method === 'hold' || method === 'drag') {
      if (method === 'drag') {
        await page.mouse.move(x - 100, y + 65);
        await page.mouse.down();
      }
      await page.mouse.move(x - 245, y + 242, { steps: 5 });
      await wait(265);
      release = Date.now();
      await page.mouse.up();
      await wait(530);
      assert.equal(await f.getAttribute('#more', 'aria-expanded'), 'true');
    }
    const closing = Date.now();
    if (method === 'choose') {
      const [u, v] = await point('#actions [data-value=grid]');
      await page.mouse.click(u, v);
    } else if (method === 'touch') await page.touchscreen.tap(x - 240, y + 248);
    else await page.mouse.click(x - 242, y + 246);
    await f.waitForSelector(layer, { state: 'hidden' });
    const back = Date.now();
    await wait(655);
    report.push({ method, start, release, closing, back, end: Date.now() });
  }
  const events = await f.evaluate(() => events);
  capture.kill();
  await writeFile(
    '.test-output/' + channel + '-' + mode + '-menu-return.json',
    JSON.stringify({ samples, report, events }, null, 1)
  );
  console.log('Captured', samples.length, 'compositor frames');
  const closed = events.filter((e) => e[1] === 'glassclose');
  assert.equal(closed.length, report.length);
  const summary = { count: samples.length, trials: [] };
  for (const [i, one] of report.entries()) {
    const t = closed[i][0];
    const slice = samples.filter(([time]) => time >= one.closing && time < one.end);
    const tail = slice.filter((a) => a[0] >= t - 100);
    assert(tail.length, one.method + ' missing final frames');
    const min = (col) => Math.min(...tail.map((a) => a[col]));
    const max = (col) => Math.max(...tail.map((a) => a[col]));
    const released = one.release
      ? samples.filter(([at]) => at >= one.release + 140 && at < one.closing)
      : [];
    const rowPeak = released.length ? Math.max(...released.flatMap((a) => a.slice(6))) : 0;
    summary.trials.push({
      method: one.method,
      tail: tail.length,
      release: released.length,
      rowPeak,
      coverage: min(1),
      light: min(2),
      rim: min(3),
      glyph: min(5),
      maxLight: max(2),
    });
    console.log(
      one.method,
      tail.length,
      'final frames, min coverage, light, rim, glyph, max light, row peak',
      [min(1), min(2), min(3), min(5), max(2), rowPeak].map((v) => +v.toFixed(4)).join(' ')
    );
    if (one.release) {
      assert(released.length > 1, one.method + ' missing return frames');
      assert(rowPeak < 0.2, one.method + ' row backgrounds flashed after release');
    }
    // A reversal before the lift completes can still show the live HDR
    // press. Require it to return and test stable transfers frame by frame.
    const last = tail.at(-1);
    assert(last[1] > 0.95 && last[3] > 0.015 && last[4] > 12, one.method + ' lost the source');
    if (one.method === 'quick') continue;
    assert(
      min(1) > 0.78 && min(2) > 0.007 && min(3) > 0.01 && min(5) > 10,
      one.method + ' dropped a glass or symbol frame'
    );
    assert(max(2) < 0.017, one.method + ' double exposure on return');
  }
  await writeFile(
    '.test-output/' + channel + '-' + mode + '-menu-check.json',
    JSON.stringify(summary, null, 2) + '\n'
  );
} finally {
  capture?.kill();
  await browser?.close();
  server.close();
}
