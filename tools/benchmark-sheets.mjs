// Run on the complete component page. Filter overrides are temporary
// diagnostics inside this browser only. Run with no other GPU tests active.
// node tools/benchmark-sheets.mjs chrome
import assert from 'node:assert/strict';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { startTrace, finishTrace, frameTimes } from './compositor-trace.mjs';

const { server, url } = await serve();
const viewport = { width: 1680, height: 1050 };
const deviceScaleFactor = 1.5;
try {
  await browsers(async (browser) => {
    const { gpu } = await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo');
    console.log(gpu.devices[0].deviceString);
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
    await page.waitForTimeout(900);
    const passes = [
      'first',
      'normal',
      'blur0',
      'blur4',
      'blur36',
      'noPanelFilter',
      'noOtherGlass',
      'normal',
    ];
    let filter;
    await startTrace(cdp);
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
        console.log({ viewport, deviceScaleFactor, filter });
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
          openMs: +((start - click) / 1000).toFixed(1),
          frames800ms: times.length,
          firstMs: Math.round((times[0] - start) / 1000),
          maxGapMs: Math.round(Math.max(...times.slice(1).map((v, i) => v - times[i])) / 1000),
        };
      })
    );
    await page.close();
  });
} finally {
  server.close();
}
