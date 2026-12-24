// Both arms run the actual loading example. No artificial hold, animation
// marker or wait for fonts. Only the loader's identity filter changes.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import {
  startTrace,
  finishTrace,
  frameTimes,
  coveredMs,
  shaderCompiles,
  median,
} from './compositor-trace.mjs';

const mobile = process.env.GLASS_BENCH_TOUCH === '1';
const dpr = mobile ? 3 : 1.5;
const rounds = Number(process.env.GLASS_BENCH_RUNS ?? 3);
const series = process.env.GLASS_BENCH_NAME?.replace(/[^a-z0-9-]/g, '');
assert(Number.isInteger(rounds) && rounds > 0);
if (series) await mkdir('.test-output', { recursive: true });
const styles = await readFile('demo/style.css', 'utf8');
const { server, url } = await serve();

async function trial(browser, control, file) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1200, height: 810 },
    deviceScaleFactor: dpr,
    colorScheme: mobile ? 'dark' : 'light',
    hasTouch: mobile,
    isMobile: mobile,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.text().includes('Glass warm-up skipped')) errors.push(msg.text());
  });
  await page.route(url + '/demo/style.css', (route) =>
    route.fulfill({
      contentType: 'text/css',
      body: styles + (control ? '\n.loading-screen[open]{filter:none!important}' : ''),
    })
  );
  await page.addInitScript(() => {
    document.addEventListener(
      'beforetoggle',
      ({ target, newState }) => {
        if (target.matches('.loading-screen')) performance.mark('loader-' + newState);
      },
      true
    );
  });
  const cdp = await page.context().newCDPSession(page);
  await startTrace(cdp, { raster: true, timeline: true });
  await page.goto(url + '/?prewarm=1#components');
  await page.waitForFunction(() => performance.getEntriesByName('loader-closed').length);
  // The first display can still show a queued loader frame. Retain the
  // last display in a quiet half-second as well. Neither identifies pixels.
  await page.waitForTimeout(550);
  const events = await finishTrace(cdp, file);
  await page.close();
  assert.deepEqual(errors, []);
  const mark = (name) => events.find((e) => e.name === 'loader-' + name)?.ts;
  const start = mark('open'),
    close = mark('closed'),
    end = close + 500000;
  assert(start < close);
  const frames = frameTimes(events, 'Display::FrameDisplayed', close, end);
  assert(frames.length, 'No presentation within 500 ms of closing ' + file);
  const shaders = shaderCompiles(events, start, end);
  return {
    loadingMs: (close - start) / 1000,
    frames: frames.length,
    firstMs: (frames[0] - close) / 1000,
    lastMs: (frames.at(-1) - close) / 1000,
    totalMs: (frames.at(-1) - start) / 1000,
    loadingFXCms: coveredMs(shaders, start, close),
    revealFXCms: coveredMs(shaders, close, end),
  };
}

try {
  const groups = new Map();
  for (let i = 0; i < rounds; i++) {
    for (const source of i % 2 ? ['filter', 'control'] : ['control', 'filter']) {
      await browsers(
        async (browser, key) => {
          const group = key + ' ' + source;
          const file = series && `.test-output/${key}-reveal-${series}-${source}-${i + 1}.json.gz`;
          const row = await trial(browser, source === 'control', file);
          console.log(group, i + 1, file || '', JSON.stringify(row));
          if (!groups.has(group)) groups.set(group, []);
          groups.get(group).push(row);
        },
        ['--force-device-scale-factor=' + dpr]
      );
    }
  }
  console.table(
    Array.from(groups, ([group, rows]) => {
      assert.equal(rows.length, rounds);
      return {
        group,
        rounds,
        ...Object.fromEntries(Object.keys(rows[0]).map((k) => [k, median(rows, k)])),
      };
    })
  );
} finally {
  server.close();
}
