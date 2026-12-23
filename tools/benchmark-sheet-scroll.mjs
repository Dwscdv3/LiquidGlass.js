// Complete catalogue behind a modal sheet. Compare only the library, with
// identical page content, native wheel input and real grip pointer events.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { startTrace, finishTrace, frameTimes, shaderCompiles, coveredMs } from './compositor-trace.mjs';

const base = process.env.GLASS_BENCH_BASE;
const rounds = Number(process.env.GLASS_BENCH_RUNS ?? 3);
const deviceScaleFactor = Number(process.env.GLASS_BENCH_DPR ?? 1.5);
const native = process.env.GLASS_BENCH_NATIVE === '1';
const overlap = process.env.GLASS_BENCH_OVERLAP === '1';
const profile = process.env.GLASS_BENCH_TRACE === '1';
const viewport = { width: 1680, height: 1050 };
assert(!base || /^(HEAD|[0-9a-f]{7,40})$/.test(base));
assert(Number.isInteger(rounds) && rounds > 0);
assert(Number.isFinite(deviceScaleFactor) && deviceScaleFactor > 0);
const sources = new Map();
if (base) {
  const git = (...args) => execFileSync('git', args, { windowsHide: true });
  for (const file of git('ls-tree', '-r', '--name-only', base, 'src').toString().split(/\r?\n/)) {
    if (/\.(css|js)$/.test(file)) sources.set('/' + file, git('show', base + ':' + file));
  }
}
const { server, url } = await serve();
const round = (v) => +v.toFixed(1);

function stats(events, phase) {
  const mark = (name) => events.find((e) => e.name === name).ts;
  const opening = phase === 'slide' || phase === 'overlap';
  const start = opening ? mark('slide') + (phase === 'overlap' ? 200000 : 0) : mark(phase) + 150000;
  const end = opening ? mark('slide') + 800000 : mark(phase + '-end') - 150000;
  const times = frameTimes(events, 'Display::FrameDisplayed', start, end);
  assert(times.length >= 3, 'Missing display events for ' + phase);
  const gaps = times.slice(1).map((v, i) => (v - times[i]) / 1000);
  if (profile) {
    const index = gaps.indexOf(Math.max(...gaps));
    const startGap = times[index],
      endGap = times[index + 1];
    const shaders = shaderCompiles(events, start, end);
    const within = shaders.filter((e) => e.ts < endGap && e.ts + e.dur > startGap);
    console.log('Longest gap', phase, {
      startMs: round((startGap - start) / 1000),
      durationMs: round((endGap - startGap) / 1000),
      phaseFXC: shaders.length,
      gapFXCms: coveredMs(within, startGap, endGap),
      labels: [...new Set(within.map((e) => e.label))],
    });
  }
  gaps.sort((a, b) => a - b);
  return {
    phase,
    frames: times.length,
    fps: round(((times.length - 1) * 1e6) / (times.at(-1) - times[0])),
    p95ms: round(gaps[Math.ceil(0.95 * gaps.length) - 1]),
    maxMs: round(gaps.at(-1)),
    ...(phase === 'overlap' && { firstScrollMs: round((mark('scrolled') - mark('slide')) / 1000) }),
  };
}

// The default medium sheet spends the first upward wheel event expanding.
// Reopen at large for the overlapping test and target the moving scrollport
// only after it has passed the pointer. Check both delivery and distance.
async function openingScroll(p, cdp, dialog, port, opener) {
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
  const events = await finishTrace(cdp);
  const moved = await port.evaluate((el) => el.scrollTop);
  assert(Math.abs(moved - 1200) < 3, 'Incomplete scroll during entry: ' + moved);
  assert.equal(await dialog.getAttribute('data-detent'), 'large');
  assert.match(await dialog.evaluate((el) => getComputedStyle(el).backdropFilter), /url\(/);
  const result = stats(events, 'overlap');
  assert(result.firstScrollMs > 0 && result.firstScrollMs < 800, 'No scroll during entry');
  return result;
}

async function run(browser, source) {
  const p = await browser.newPage({
    viewport,
    deviceScaleFactor,
    colorScheme: 'dark',
    reducedMotion: 'no-preference',
  });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  try {
    if (source === base)
      await p.route(url + '/src/**', (route) => {
        const path = new URL(route.request().url()).pathname;
        const body = sources.get(path);
        return body
          ? route.fulfill({ body, contentType: path.endsWith('.css') ? 'text/css' : 'text/javascript' })
          : route.abort();
      });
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
      const result = await openingScroll(p, cdp, dialog, port, opener);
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
    const events = await finishTrace(cdp);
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
    async (browser) => {
      const { gpu } = await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo');
      console.log(gpu.devices[0].deviceString, viewport, { deviceScaleFactor, native, overlap, rounds });
      const order = base ? [base, 'working'] : ['working'];
      const rows = [];
      // A second open can still trigger cold GPU work. Exercise the entire
      // sequence once before measuring either revision, in a separate page.
      console.log('Warm-up', JSON.stringify(await run(browser, 'working')));
      for (let i = 0; i < rounds; i++) {
        for (const source of order) {
          const result = await run(browser, source);
          console.log(JSON.stringify(result));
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
