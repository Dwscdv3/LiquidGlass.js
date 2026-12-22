// Compare the working tree with an already-local revision. No app server,
// account, stored browser settings or real gallery media are used.
// node tools/benchmark-gallery.mjs --base=9e69841 [--separate | --dense]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { galleryFixture, galleryOrigin, galleryWeb, routeGallery } from './gallery-fixture.mjs';

const { values } = parseArgs({
  options: {
    base: { type: 'string', default: 'HEAD' },
    channel: { type: 'string', default: 'chrome' },
    runs: { type: 'string', default: '3' },
    width: { type: 'string', default: '2114' },
    height: { type: 'string', default: '977' },
    dpr: { type: 'string', default: '1' },
    separate: { type: 'boolean' },
    dense: { type: 'boolean' },
    experimental: { type: 'boolean' },
  },
});
const { base, channel, separate, dense, experimental } = values;
const viewport = { width: Number(values.width), height: Number(values.height) };
const runs = Number(values.runs),
  deviceScaleFactor = Number(values.dpr);
assert.ok(/^(HEAD|[0-9a-f]{7,40})$/.test(base));
assert.ok(Number.isInteger(runs) && runs > 0);
const cache = new Map();
function readBase(name) {
  if (!cache.has(name))
    cache.set(
      name,
      execFileSync('git', ['show', base + ':web/' + name], {
        cwd: galleryWeb,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
      })
    );
  return cache.get(name);
}

// Synthesize one requested page at a time. An enormous mock array or file
// cache would measure fixture overhead instead of the virtual list.
function fixture() {
  const f = galleryFixture();
  const settings = f.data('/api/settings').settings;
  settings.overlayInfo = !separate;
  if (dense) settings.cardWidth = 148;
  const data = f.data;
  f.data = (url, ...args) => {
    const { pathname, searchParams: q } = new URL(url);
    if (pathname !== '/api/records') return data(url, ...args);
    const templates = data('/api/records').items;
    const offset = Number(q.get('offset')),
      limit = Number(q.get('limit') || 160),
      total = 480000;
    const items = Array.from({ length: Math.min(limit, total - offset) }, (_, i) => {
      const index = offset + i;
      const card = {
        ...templates[index % templates.length],
        pid: String(10000 + index),
        bid: String(900001 + index),
      };
      if (dense) {
        card.tags = ['风景', '画作', '日出'];
        card.bookmark_tags = [...card.bookmark_tags, '春末夏初的果园', '晴朗'];
      }
      return card;
    });
    return { items, total };
  };
  return f;
}

const round = (n) => Number(n.toFixed(1));
function measures(events) {
  const mark = (name) => events.find((e) => e.name === name).ts;
  // Skip gesture startup, finger-up and any frames after the stop.
  const start = mark('grid-start') + 250000,
    end = mark('grid-end') - 200000;
  const result = {};
  for (const [key, event] of [
    ['draw', 'Display::DrawAndSwap'],
    ['present', 'Display::FrameDisplayed'],
  ]) {
    const times = events
      .filter((e) => e.name === event && e.ts >= start && e.ts <= end && 'XIBb'.includes(e.ph))
      .map((e) => e.ts)
      .sort((a, b) => a - b);
    assert.ok(times.length >= 3, 'No compositor samples for ' + event);
    const spans = times
      .slice(1)
      .map((v, i) => (v - times[i]) / 1000)
      .sort((a, b) => a - b);
    result[key + 'Fps'] = round(((times.length - 1) * 1e6) / (times.at(-1) - times[0]));
    result[key + 'P95ms'] = round(spans[Math.ceil(0.95 * spans.length) - 1]);
  }
  return result;
}
async function trace(cdp) {
  const ready = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
  await cdp.send('Tracing.end');
  const { stream: handle } = await ready;
  const chunks = [];
  for (;;) {
    const { data, eof } = await cdp.send('IO.read', { handle });
    chunks.push(data);
    if (eof) break;
  }
  await cdp.send('IO.close', { handle });
  return measures(JSON.parse(chunks.join('')).traceEvents);
}
async function run(browser, source) {
  const page = await browser.newPage({
    viewport,
    deviceScaleFactor,
    colorScheme: 'dark',
    serviceWorkers: 'block',
    offline: true,
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await routeGallery(page, fixture(), errors, source === 'working' ? undefined : readBase);
  try {
    await page.goto(galleryOrigin);
    await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth);
    const grid = page.locator('.grid-wrap');
    const at = async (y) =>
      grid.evaluate((el, y) => {
        el.scrollTop = y;
      }, y);
    await page.evaluate(() => document.fonts.ready);
    await at(640);
    await page.waitForTimeout(900);
    const { x, y, height, width } = await grid.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const gesture = (distance) =>
      cdp.send('Input.synthesizeScrollGesture', {
        x: Math.round(x + width / 2),
        y: Math.round(y + height / 2),
        yDistance: -distance,
        speed: 1600,
        gestureSourceType: 'mouse',
        preventFling: true,
      });
    await gesture(640);
    await at(640);
    await page.waitForTimeout(480);
    const before = await grid.evaluate((el) => el.scrollTop);
    const mode = await page.evaluate(() => ({
      glass: !!document.querySelector('.toolbar [data-glass-pane]'),
      overlay: document.body.classList.contains('overlay-info'),
      tags: document.querySelectorAll('.grid .card-tag').length,
      hdr: matchMedia('(dynamic-range: high)').matches,
    }));
    assert.ok(mode.glass && mode.tags && mode.overlay === !separate);
    await cdp.send('Tracing.start', {
      categories: 'viz,blink.user_timing',
      transferMode: 'ReturnAsStream',
    });
    await page.evaluate(() => {
      performance.mark('grid-start');
    });
    await gesture(4000);
    await page.evaluate(() => {
      performance.mark('grid-end');
    });
    const stats = await trace(cdp);
    const moved = (await grid.evaluate((el) => el.scrollTop)) - before;
    assert.ok(Math.abs(moved - 4000) < 3, 'incomplete scroll: ' + moved);
    assert.deepEqual(errors, []);
    return { source, ...mode, moved, ...stats };
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch({
  channel,
  headless: true,
  ignoreDefaultArgs: ['--force-color-profile=srgb'],
  args: experimental ? ['--enable-experimental-web-platform-features'] : [],
});
try {
  const { gpu } = await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo');
  console.log(channel, browser.version(), gpu.devices[0].deviceString, viewport, {
    deviceScaleFactor,
    experimental: !!experimental,
  });
  const all = [];
  for (let i = 0; i < runs; i++) {
    for (const ref of i % 2 ? ['working', base] : [base, 'working']) {
      const row = await run(browser, ref);
      all.push(row);
      console.log(JSON.stringify(row));
    }
  }
  for (const ref of [base, 'working']) {
    const rows = all.filter((r) => r.source === ref);
    const median = (key) => {
      const values = rows.map((r) => r[key]).sort((a, b) => a - b);
      return round((values[Math.floor((runs - 1) / 2)] + values[Math.floor(runs / 2)]) / 2);
    };
    console.log(
      'median',
      ref,
      Object.fromEntries(
        ['drawFps', 'drawP95ms', 'presentFps', 'presentP95ms'].map((k) => [k, median(k)])
      )
    );
  }
} finally {
  await browser.close();
}
