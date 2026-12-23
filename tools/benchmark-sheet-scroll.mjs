// Complete catalogue behind a modal sheet. Compare only the library, with
// identical page content, native wheel input and real grip pointer events.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { compareSources } from './benchmark-source.mjs';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import {
  startTrace,
  finishTrace,
  displayWindow,
  shaderCompiles,
  coveredMs,
} from './compositor-trace.mjs';

const base = process.env.GLASS_BENCH_BASE;
const rounds = Number(process.env.GLASS_BENCH_RUNS ?? 3);
const deviceScaleFactor = Number(process.env.GLASS_BENCH_DPR ?? 1.5);
const native = process.env.GLASS_BENCH_NATIVE === '1';
const overlap = process.env.GLASS_BENCH_OVERLAP === '1';
const profile = process.env.GLASS_BENCH_TRACE === '1';
const series = process.env.GLASS_BENCH_NAME?.replace(/[^a-z0-9-]/g, '');
const viewport = { width: 1680, height: 1050 };
assert(Number.isInteger(rounds) && rounds > 0);
assert(Number.isFinite(deviceScaleFactor) && deviceScaleFactor > 0);
const compare = compareSources(base);
if (series) await mkdir('.test-output', { recursive: true });
const { server, url } = await serve();
const round = (v) => +v.toFixed(1);

function stats(events, phase) {
  const mark = (name) => events.find((e) => e.name === name).ts;
  const opening = phase === 'slide' || phase === 'overlap';
  const start = opening ? mark('slide') + (phase === 'overlap' ? 200000 : 0) : mark(phase) + 150000;
  const end = opening ? mark('slide') + 800000 : mark(phase + '-end') - 150000;
  const { frames, fps, p95ms, maxMs, gapStart, gapEnd } = displayWindow(events, start, end);
  if (profile) {
    const shaders = shaderCompiles(events, start, end);
    const within = shaders.filter((e) => e.ts < gapEnd && e.ts + e.dur > gapStart);
    console.log('Longest gap', phase, {
      startMs: round((gapStart - start) / 1000),
      durationMs: round(maxMs),
      clipped: gapStart === start || gapEnd === end,
      phaseFXC: shaders.length,
      phaseFXCms: coveredMs(shaders, start, end),
      gapFXCms: coveredMs(within, gapStart, gapEnd),
      labels: [...new Set(within.map((e) => e.label))],
    });
  }
  assert(p95ms != null, 'Too few display events for ' + phase + ': ' + frames);
  return {
    phase,
    frames,
    fps,
    p95ms: round(p95ms),
    maxMs: round(maxMs),
    ...(phase === 'overlap' && { firstScrollMs: round((mark('scrolled') - mark('slide')) / 1000) }),
  };
}

// The default medium sheet spends the first upward wheel event expanding.
// Reopen at large for the overlapping test and target the moving scrollport
// only after it has passed the pointer. Check both delivery and distance.
async function openingScroll(p, cdp, dialog, port, opener, file) {
  const point = { x: 840, y: 840 };
  await port.evaluate((el) => {
    el.addEventListener('scroll', function started() {
      if (el.scrollTop > 0) {
        performance.mark('scrolled');
        el.removeEventListener('scroll', started);
      }
    });
  });
  await startTrace(cdp, { raster: profile });
  await opener.click({ delay: 62 });
  await p.waitForFunction(
    ({ x, y }) => {
      const t = performance.getEntriesByName('slide')[0]?.startTime;
      return (
        performance.now() - t >= 120 &&
        document.elementFromPoint(x, y)?.closest('#sheet-edit .lg-sheet-scroll')
      );
    },
    point,
    { timeout: 2500 }
  );
  await cdp.send('Input.synthesizeScrollGesture', {
    ...point,
    yDistance: -1200,
    speed: 1200,
    gestureSourceType: 'mouse',
    preventFling: true,
  });
  const events = await finishTrace(cdp, file);
  const moved = await port.evaluate((el) => el.scrollTop);
  assert(Math.abs(moved - 1200) < 3, 'Incomplete scroll during entry: ' + moved);
  assert.equal(await dialog.getAttribute('data-detent'), 'large');
  assert.match(await dialog.evaluate((el) => getComputedStyle(el).backdropFilter), /url\(/);
  const result = stats(events, 'overlap');
  assert(result.firstScrollMs > 0 && result.firstScrollMs < 800, 'No scroll during entry');
  return result;
}

async function run(browser, source, file) {
  const p = await browser.newPage({
    viewport,
    deviceScaleFactor,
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
    await p.waitForTimeout(2400);
    const dialog = p.locator('#sheet-edit');
    const port = dialog.locator('.lg-sheet-scroll');
    // Pay process startup and first gesture costs separately in benchmark-sheets.
    await opener.click({ delay: 62 });
    await p.waitForTimeout(1050);
    await dialog.evaluate(async (el, overlap) => {
      const { controlFor } = await import('/src/kit.js');
      controlFor(el).close('', true);
      if (overlap) controlFor(el).detent('large');
      el.addEventListener('glassopen', () => performance.mark('slide'), { once: true });
    }, overlap);
    await p.waitForTimeout(450);
    const cdp = await p.context().newCDPSession(p);
    if (overlap) {
      const result = await openingScroll(p, cdp, dialog, port, opener, file);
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
    await startTrace(cdp, { raster: profile });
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

try {
  await browsers(
    async (browser, key) => {
      const { gpu } = await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo');
      console.log(gpu.devices[0].deviceString, viewport, { deviceScaleFactor, native, overlap, rounds });
      const order = base ? [base, 'working'] : ['working'];
      const rows = [];
      const trial = (source, i) => {
        const phase = overlap ? 'overlap' : 'settled';
        const file = series && `.test-output/${key}-sheet-${phase}-${series}-${source}-${i}.json.gz`;
        if (file) console.log(file);
        return run(browser, source, file);
      };
      // Round only after computing the median. A single frame in the
      // 600 ms overlap window changes the rate by a recurring fraction.
      const format = (result) => JSON.stringify(result, (k, v) => (k === 'fps' ? round(v) : v));
      // A second open can still trigger cold GPU work. Exercise the entire
      // sequence once before measuring either revision, in a separate page.
      console.log('Warm-up', format(await trial('working', 'warm')));
      for (let i = 0; i < rounds; i++) {
        for (const source of order) {
          const result = await trial(source, i + 1);
          console.log(format(result));
          rows.push(...result);
        }
        order.reverse();
      }
      console.log('Medians');
      console.table(
        order.flatMap((source) =>
          (overlap ? ['overlap'] : ['slide', 'drag', 'scroll']).map((phase) => {
            const sample = rows.filter((row) => row.source === source && row.phase === phase);
            const median = (key) => {
              const values = sample.map((r) => r[key]).sort((a, b) => a - b);
              return round((values[Math.floor((rounds - 1) / 2)] + values[Math.floor(rounds / 2)]) / 2);
            };
            return {
              source,
              phase,
              frames: median('frames'),
              fps: median('fps'),
              p95ms: median('p95ms'),
              maxMs: median('maxMs'),
              ...(phase === 'drag' && { styleMs: median('styleMs') }),
              ...(phase === 'overlap' && { firstScrollMs: median('firstScrollMs') }),
            };
          })
        )
      );
    },
    native ? ['--force-device-scale-factor=' + deviceScaleFactor] : []
  );
} finally {
  server.close();
}
