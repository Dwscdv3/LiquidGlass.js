// Run on the complete component page. Filter overrides are temporary
// diagnostics inside this browser only. Run with no other GPU tests active.
// node tools/benchmark-sheets.mjs chrome
import assert from 'node:assert/strict';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { startTrace, finishTrace, frameTimes, coveredMs, shaderCompiles } from './compositor-trace.mjs';

// GLASS_BENCH_COLD=1 compares two independent pages in the same browser
// process with the original filters and extra GPU tracing.
const profile = process.env.GLASS_BENCH_COLD === '1';
const { server, url } = await serve();
const viewport = { width: 1680, height: 1050 };
const deviceScaleFactor = 1.5;
try {
  await browsers(async (browser) => {
    const { gpu } = await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo');
    console.log(gpu.devices[0].deviceString);
    await measure(browser, 1);
    if (profile) await measure(browser, 2);
  });
} finally {
  server.close();
}

async function measure(browser, pageNumber) {
  const page = await browser.newPage({
    viewport,
    deviceScaleFactor,
    colorScheme: 'dark',
    reducedMotion: 'no-preference',
  });
  const cdp = await page.context().newCDPSession(page);
  const opener = page.locator('[data-lg-open=sheet-edit]');
  const sheet = page.locator('#sheet-edit');
  await page.goto(url + '/#components');
  await opener.waitFor({ state: 'attached' });
  await opener.evaluate(async (el) => {
    await document.fonts.ready;
    el.scrollIntoView({ block: 'center' });
  });
  await page.waitForTimeout(profile ? 2400 : 900);
  const passes = profile
    ? ['first', 'normal']
    : ['first', 'normal', 'blur0', 'blur4', 'blur36', 'noPanelFilter', 'noOtherGlass', 'normal'];
  let filter;
  await startTrace(cdp, { raster: profile });
  for (const [i, mode] of passes.entries()) {
    let style;
    if (mode.startsWith('blur')) {
      assert.match(filter, /blur\([\d.]+px\)/);
      const adjusted = filter.replace(/blur\([\d.]+px\)/, 'blur(' + mode.slice(4) + 'px)');
      style = '#sheet-edit{backdrop-filter:' + adjusted + '!important}';
    }
    if (mode === 'noPanelFilter') style = '#sheet-edit{backdrop-filter:none!important}';
    if (mode === 'noOtherGlass')
      style =
        'body :is([data-glass-pane],.lg-morph-base,.lg-glass):not(dialog *){backdrop-filter:none!important}';
    const rule = style && (await page.addStyleTag({ content: style }));
    await opener.evaluate((el, i) => {
      el.addEventListener('pointerdown', () => performance.mark('sheet-down-' + i), {
        once: true,
        capture: true,
      });
      el.addEventListener('click', () => performance.mark('sheet-click-' + i), {
        once: true,
        capture: true,
      });
      document
        .querySelector('#sheet-edit')
        .addEventListener('glassopen', () => performance.mark('sheet-open-' + i), { once: true });
    }, i);
    await page.waitForTimeout(180);
    await opener.click({ delay: 62 });
    await page.waitForTimeout(950);
    const applied = await sheet.evaluate((el) => getComputedStyle(el).backdropFilter);
    if (mode.startsWith('blur')) assert(applied.includes('blur(' + mode.slice(4) + 'px)'), applied);
    else if (mode === 'noPanelFilter') assert.equal(applied, 'none');
    else if (i) assert.equal(applied, filter);
    if (!i) {
      filter = applied;
      assert.match(filter, /url\(/);
      console.log({ pageNumber, viewport, deviceScaleFactor, filter });
    }
    await sheet.evaluate(async (el) => {
      const { controlFor } = await import('/src/kit.js');
      controlFor(el).close('', true);
    });
    await rule?.evaluate((el) => el.remove());
  }
  const events = await finishTrace(cdp);
  console.table(
    passes.map((mode, i) => {
      const start = events.find((e) => e.name === 'sheet-open-' + i).ts;
      const click = events.find((e) => e.name === 'sheet-click-' + i).ts;
      const times = frameTimes(events, 'Display::FrameDisplayed', start, start + 800000);
      assert(times.length >= 2, 'No display trace for ' + mode);
      return {
        mode,
        ...(profile && rasterTiming(events, i, start, times[0])),
        openMs: +((start - click) / 1000).toFixed(1),
        frames800ms: times.length,
        firstMs: Math.round((times[0] - start) / 1000),
        maxGapMs: Math.round(Math.max(...times.slice(1).map((v, i) => v - times[i])) / 1000),
      };
    })
  );
  await page.close();
}

// The first flush can start during the press, before glassopen. A missing
// trace event is not evidence that the browser spent zero time rasterizing.
function rasterTiming(events, i, open, first) {
  const down = events.find((e) => e.name === 'sheet-down-' + i).ts;
  const compiles = shaderCompiles(events, down, open + 800000);
  const longest = events
    .filter(
      (e) =>
        e.name.endsWith('DoEndRasterCHROMIUM::Flush') &&
        e.ts + e.dur > down &&
        e.ts < open + 800000 &&
        Number.isFinite(e.dur)
    )
    .sort((a, b) => b.dur - a.dur)[0];
  for (const e of compiles)
    if (e.dur > 16000) console.log('FXC', i, e.stage, +(e.dur / 1000).toFixed(1), e.label);
  return {
    fxc: compiles.length,
    firstFXCms: coveredMs(compiles, open, first),
    flushFXCms: longest ? coveredMs(compiles, longest.ts, longest.ts + longest.dur) : null,
    maxFlushMs: longest ? +(longest.dur / 1000).toFixed(1) : null,
    flushStartFromOpenMs: longest ? Math.round((longest.ts - open) / 1000) : null,
  };
}
