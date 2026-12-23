// Complete catalogue behind a modal sheet. Compare only the library, with
// identical page content, native wheel or touch input and grip pointer events.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { benchmarkPrewarm, warmEnabled } from './benchmark-prewarm.mjs';
import { compareSources } from './benchmark-source.mjs';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import {
  startTrace,
  finishTrace,
  frameTimes,
  displayWindow,
  summarizeLoadingTrace,
  shaderCompiles,
  coveredMs,
} from './compositor-trace.mjs';

const base = process.env.GLASS_BENCH_BASE;
const rounds = Number(process.env.GLASS_BENCH_RUNS ?? 3);
const touch = process.env.GLASS_BENCH_TOUCH === '1';
const hold = Number(process.env.GLASS_BENCH_HOLD_MS ?? 0);
const deviceScaleFactor = Number(process.env.GLASS_BENCH_DPR ?? (touch ? 3 : 1.5));
const native = process.env.GLASS_BENCH_NATIVE === '1';
const overlap = touch || warmEnabled || process.env.GLASS_BENCH_OVERLAP === '1';
const profile = process.env.GLASS_BENCH_TRACE === '1';
const timeline = process.env.GLASS_BENCH_TIMELINE === '1';
const series = process.env.GLASS_BENCH_NAME?.replace(/[^a-z0-9-]/g, '');
const viewport = touch ? { width: 390, height: 844 } : { width: 1680, height: 1050 };
assert(Number.isInteger(rounds) && rounds > 0);
assert(Number.isFinite(deviceScaleFactor) && deviceScaleFactor > 0);
assert(Number.isFinite(hold) && hold >= 0);
const compare = compareSources(base);
if (series) await mkdir('.test-output', { recursive: true });
const { server, url } = await serve();
const round = (v) => +v.toFixed(1);

function windowStats(events, phase, start, end) {
  const { frames, fps, p95ms, maxMs, gapStart, gapEnd } = displayWindow(events, start, end);
  let phaseFXCms, gapFXCms;
  if (profile) {
    const shaders = shaderCompiles(events, start, end);
    const within = shaders.filter((e) => e.ts < gapEnd && e.ts + e.dur > gapStart);
    phaseFXCms = coveredMs(shaders, start, end);
    gapFXCms = coveredMs(within, gapStart, gapEnd);
    console.log('Longest gap', phase, {
      startMs: round((gapStart - start) / 1000),
      durationMs: round(maxMs),
      clipped: gapStart === start || gapEnd === end,
      phaseFXC: shaders.length,
      phaseFXCms,
      gapFXCms,
      labels: [...new Set(within.map((e) => e.label))],
    });
  }
  // A cold compile can occupy the entire overlap window. Preserve that
  // sample with a missing P95 instead of dropping it from the comparison.
  if (!warmEnabled && !touch)
    assert(p95ms != null, 'Too few display events for ' + phase + ': ' + frames);
  return {
    frames,
    fps,
    p95ms: p95ms == null ? null : round(p95ms),
    maxMs: round(maxMs),
    ...(warmEnabled && profile && { phaseFXCms, gapFXCms }),
  };
}

function stats(events, phase) {
  const mark = (name) => events.find((e) => e.name === name).ts;
  const opening = phase === 'slide' || phase === 'overlap';
  const start = opening ? mark('slide') + (phase === 'overlap' ? 200000 : 0) : mark(phase) + 150000;
  const end = opening ? mark('slide') + 800000 : mark(phase + '-end') - 150000;
  return {
    phase,
    ...windowStats(events, phase, start, end),
    ...(phase === 'overlap' && { firstScrollMs: round((mark('scrolled') - mark('slide')) / 1000) }),
  };
}

function firstOpenStats(events) {
  const mark = (name) => events.find((e) => e.name === name).ts;
  const down = mark('sheet-down');
  const rest = mark('slide-end');
  const scrolled = mark('scrolled');
  const loading = summarizeLoadingTrace(events, { timing: !profile });
  const input = windowStats(events, 'input', down, Math.max(rest, scrolled));
  return {
    loadingFrames: loading.frames,
    loadingDraws: loading.draws,
    loadingDrawWaitMs: loading.drawWaitMs,
    loadingWaitMs: loading.waitMs,
    revealToInputMs: loading.revealToInputMs,
    inputToSlideMs: round((mark('slide') - down) / 1000),
    openMs: round((mark('slide') - mark('sheet-click')) / 1000),
    inputToRestMs: round((rest - down) / 1000),
    inputToScrollMs: round((scrolled - down) / 1000),
    waitMs: input.maxMs,
    ...(profile && {
      loadingFXCms: loading.fxcMs,
      loadingTailFXCms: loading.tailFXCms,
      revealFXCms: loading.revealFXCms,
      inputFXCms: input.phaseFXCms,
      waitFXCms: input.gapFXCms,
    }),
  };
}

// On Windows headless Chromium, synthesizeScrollGesture('touch') can
// deliver start and end without a single move. Schedule ~60 Hz input on
// the driver clock. Waiting for every touch acknowledgement turns a slow
// compositor frame into an artificial pause before the next finger move.
async function swipeSheet(cdp, { x, y }, distance) {
  const send = (type, offset) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y: y - offset, id: 1 }],
    });
  try {
    // Native scrolling consumes roughly the first 10 CSS pixels. Check
    // the actual distance below and hold the end to suppress a fling.
    const steps = distance / 10 + 1;
    await Promise.all(
      Array.from({ length: steps + 1 }, async (_, i) => {
        if (!i) return send('touchStart', 0);
        await delay(hold + (i * 1000) / 60);
        return send('touchMove', i * 10);
      })
    );
    await delay(180);
  } finally {
    await send('touchEnd');
  }
}

// The default medium sheet spends the first upward gesture expanding.
// Set large before the measured open and target the moving scrollport
// only after it has passed the pointer. Check both delivery and distance.
async function openingScroll(p, cdp, dialog, port, opener, file, source) {
  const point = touch ? { x: 195, y: 680 } : { x: 840, y: 840 };
  // Keep the entire touch path inside the viewport, including the end.
  const distance = touch ? 480 : 1200;
  await port.evaluate((el, touch) => {
    el.addEventListener('scroll', function started() {
      if (el.scrollTop > 0) {
        performance.mark('scrolled');
        if (!touch) el.removeEventListener('scroll', started);
      }
    });
    if (touch) {
      el.addEventListener('touchstart', () => performance.mark('swipe'), { once: true, passive: true });
      el.addEventListener('touchmove', () => performance.mark('swipe-move'), {
        once: true,
        passive: true,
      });
    }
  }, touch);
  if (warmEnabled)
    await opener.evaluate((el) => {
      const options = { once: true, capture: true };
      el.addEventListener('pointerdown', () => performance.mark('sheet-down'), options);
      el.addEventListener('click', () => performance.mark('sheet-click'), options);
    });
  await startTrace(cdp, { raster: profile, timeline });
  let loading;
  if (warmEnabled) {
    // When comparing revisions, run both through the same prewarm API.
    const enabled = source !== 'control';
    loading = await benchmarkPrewarm(p, { enabled, surfaces: ['sheet'] });
    assert.equal(loading.prewarmed, enabled, 'Prewarm did not run as expected');
  }
  if (touch) await opener.tap();
  else await opener.click({ delay: 62 });
  await p.waitForFunction(
    ({ x, y }) => {
      const t = performance.getEntriesByName('slide')[0]?.startTime;
      return (
        performance.now() - t >= 120 &&
        document.elementFromPoint(x, y)?.closest('#sheet-edit .lg-sheet-scroll')
      );
    },
    point,
    { timeout: warmEnabled ? 10000 : 2500 }
  );
  if (touch) await swipeSheet(cdp, point, distance);
  else
    await cdp.send('Input.synthesizeScrollGesture', {
      ...point,
      yDistance: -distance,
      speed: 1200,
      gestureSourceType: 'mouse',
      preventFling: true,
    });
  if (warmEnabled) await p.waitForFunction(() => performance.getEntriesByName('slide-end').length > 0);
  const events = await finishTrace(cdp, file);
  const moved = await port.evaluate((el) => el.scrollTop);
  // Allow one 10px step for coalescing around the gesture threshold.
  // Keep and report the actual distance even on a slow frame.
  const tolerance = touch ? 12 : 3;
  assert(Math.abs(moved - distance) < tolerance, 'Incomplete scroll during entry: ' + moved);
  assert.equal(await dialog.getAttribute('data-detent'), 'large');
  assert.match(await dialog.evaluate((el) => getComputedStyle(el).backdropFilter), /url\(/);
  const result = stats(events, 'overlap');
  if (touch) {
    const swipe = events.find((e) => e.name === 'swipe');
    const firstMove = events.find((e) => e.name === 'swipe-move');
    assert(swipe && firstMove, 'No touch movement on the sheet');
    // Report native scroll delivery separately from the fixed entry
    // window. Neither DOM event measures physical input-to-photon latency.
    const scrolls = frameTimes(events, 'scrolled', swipe.ts, Infinity);
    assert(scrolls.length, 'No scroll events on the sheet');
    result.touchToMoveMs = round((firstMove.ts - swipe.ts) / 1000);
    result.touchToScrollMs = round((scrolls[0] - swipe.ts) / 1000);
    result.scrollEvents = scrolls.length;
    result.scrollSpanMs = round((scrolls.at(-1) - scrolls[0]) / 1000);
    const active = scrolls.length > 1 ? displayWindow(events, scrolls[0], scrolls.at(-1)) : null;
    result.scrollP95ms = active?.p95ms == null ? null : round(active.p95ms);
    result.scrollMaxMs = active ? round(active.maxMs) : null;
    result.moved = round(moved);
  }
  // Very late input is an outcome of the cold trial, not an invalid run.
  if (warmEnabled) return { ...result, ...loading, ...firstOpenStats(events) };
  if (!touch) assert(result.firstScrollMs > 0 && result.firstScrollMs < 800, 'No scroll during entry');
  return result;
}

async function run(browser, source, file) {
  const p = await browser.newPage({
    viewport,
    deviceScaleFactor,
    isMobile: touch,
    hasTouch: touch,
    colorScheme: 'dark',
    reducedMotion: 'no-preference',
  });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  try {
    if (compare) await compare(p, url, source);
    await p.goto(url + '/#components');
    const opener = p.locator('[data-lg-open=sheet-edit]');
    await opener.evaluate(async (el) => {
      await document.fonts.ready;
      el.scrollIntoView({ block: 'center' });
      const port = document.querySelector('#sheet-edit .lg-sheet-scroll');
      for (let i = 0; i < 120; i++) {
        const row = document.createElement('p');
        row.textContent = '第 ' + i + ' 行，一段可以滚动的正文。';
        port.append(row);
      }
    });
    const dialog = p.locator('#sheet-edit');
    const port = dialog.locator('.lg-sheet-scroll');
    if (!warmEnabled) {
      await p.waitForTimeout(2400);
      await opener.click({ delay: 62 });
      await p.waitForTimeout(1050);
    }
    await dialog.evaluate(
      async (el, { overlap, first }) => {
        const { controlFor } = await import('/src/kit.js');
        const panel = controlFor(el);
        if (!first) panel.close('', true);
        if (overlap) panel.detent('large');
        el.addEventListener(
          'glassopen',
          () => {
            performance.mark('slide');
            if (first) panel.animation.finished.then(() => performance.mark('slide-end'));
          },
          { once: true }
        );
      },
      { overlap, first: warmEnabled }
    );
    if (!warmEnabled) await p.waitForTimeout(450);
    const cdp = await p.context().newCDPSession(p);
    if (overlap) {
      const result = await openingScroll(p, cdp, dialog, port, opener, file, source);
      assert.deepEqual(errors, []);
      return [{ source, ...result }];
    }
    const mark = (name) =>
      p.evaluate((name) => {
        performance.mark(name);
      }, name);
    await cdp.send('Performance.enable');
    const styleTime = async () =>
      (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'RecalcStyleDuration')
        .value;
    await startTrace(cdp, { raster: profile, timeline });
    await opener.click({ delay: 62 });
    await p.waitForTimeout(1000);
    const grip = await dialog.locator('.lg-grip').boundingBox();
    const x = grip.x + grip.width / 2,
      y = grip.y + grip.height / 2;
    await p.mouse.move(x, y);
    await p.mouse.down();
    const styleStart = await styleTime();
    await mark('drag');
    // Move by elapsed time, not by frame count. Keep both endpoints
    // inside the elastic limits, then let the grip settle at large.
    const start = performance.now();
    for (;;) {
      const t = Math.min(1, (performance.now() - start) / 1800);
      await p.mouse.move(x, y - 425 * (0.5 - 0.5 * Math.cos(3 * Math.PI * t)));
      if (t === 1) break;
    }
    await mark('drag-end');
    const styleMs = round(((await styleTime()) - styleStart) * 1000);
    await p.mouse.up();
    await p.waitForTimeout(800);
    assert.equal(await dialog.getAttribute('data-detent'), 'large');
    await port.evaluate((el) => {
      el.scrollTop = 80;
    });
    await p.waitForTimeout(400);
    const before = await port.evaluate((el) => el.scrollTop);
    await mark('scroll');
    await cdp.send('Input.synthesizeScrollGesture', {
      x: 840,
      y: 500,
      yDistance: -2400,
      speed: 1200,
      gestureSourceType: 'mouse',
      preventFling: true,
    });
    await mark('scroll-end');
    const events = await finishTrace(cdp, file);
    const moved = (await port.evaluate((el) => el.scrollTop)) - before;
    assert(Math.abs(moved - 2400) < 3, 'Incomplete scroll: ' + moved);
    assert.match(await dialog.evaluate((el) => getComputedStyle(el).backdropFilter), /url\(/);
    assert.deepEqual(errors, []);
    return ['slide', 'drag', 'scroll'].map((phase) => ({
      source,
      ...stats(events, phase),
      ...(phase === 'drag' && { styleMs }),
    }));
  } finally {
    await p.close();
  }
}

const args = native ? ['--force-device-scale-factor=' + deviceScaleFactor] : [];
const variants = base ? [base, 'working'] : warmEnabled ? ['control', 'prewarm'] : ['working'];

function* order() {
  for (let i = 0; i < rounds; i++) {
    for (let j = 0; j < variants.length; j++) yield [variants[(i + j) % variants.length], i + 1];
  }
}

async function trial(browser, key, source, i) {
  const phase = touch ? 'touch' : overlap ? 'overlap' : 'settled';
  const file = series && `.test-output/${key}-sheet-${phase}-${series}-${source}-${i}.json.gz`;
  if (file) console.log(file);
  const result = await run(browser, source, file);
  // Keep the unrounded rate for the median. A single frame in the
  // 600 ms overlap window changes the rate by a recurring fraction.
  const formatted = JSON.stringify(result, (k, v) => (k === 'fps' ? round(v) : v));
  if (i === 'warm') console.log('Warm-up', formatted);
  else console.log(formatted);
  return result;
}

async function logDevice(browser) {
  const { gpu } = await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo');
  console.log(gpu.devices[0].deviceString, viewport, {
    deviceScaleFactor,
    native,
    overlap,
    touch,
    ...(touch && { hold }),
    rounds,
  });
}

function report(key, rows) {
  console.log(key, 'Medians');
  console.table(
    variants.flatMap((source) =>
      (overlap ? ['overlap'] : ['slide', 'drag', 'scroll']).map((phase) => {
        const sample = rows.filter((row) => row.source === source && row.phase === phase);
        assert.equal(sample.length, rounds, 'Incomplete trials for ' + source);
        const result = { source, phase };
        for (const field of Object.keys(sample[0])) {
          if (
            typeof sample[0][field] !== 'number' &&
            !['p95ms', 'scrollP95ms', 'scrollMaxMs'].includes(field)
          )
            continue;
          const values = sample.map((r) => r[field]).sort((a, b) => a - b);
          result[field] = values.every(Number.isFinite)
            ? round((values[Math.floor((rounds - 1) / 2)] + values[Math.floor(rounds / 2)]) / 2)
            : null;
        }
        return result;
      })
    )
  );
}

try {
  if (warmEnabled) {
    // A second page in the same process already has the first page's
    // pipelines. Alternate independent process launches with no prior open.
    const samples = new Map();
    for (const [source, i] of order()) {
      await browsers(async (browser, key) => {
        await logDevice(browser);
        if (!samples.has(key)) samples.set(key, []);
        samples.get(key).push(...(await trial(browser, key, source, i)));
      }, args);
    }
    for (const [key, rows] of samples) report(key, rows);
  } else {
    await browsers(async (browser, key) => {
      await logDevice(browser);
      // A second open can still trigger cold GPU work. Exercise the entire
      // sequence once before measuring either revision, in a separate page.
      // Touching an older panel can require a distinct gradient pipeline.
      if (touch && base) await trial(browser, key, base, 'warm');
      await trial(browser, key, 'working', 'warm');
      const rows = [];
      for (const [source, i] of order()) rows.push(...(await trial(browser, key, source, i)));
      report(key, rows);
    }, args);
  }
} finally {
  server.close();
}
