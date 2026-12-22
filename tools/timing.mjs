// Local timing probes. requestAnimationFrame cadence is not GPU presentation FPS.
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { mkdir, writeFile } from 'node:fs/promises';

const { url, server } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(8000);
    await page.goto(url + '/#lab');
    await page.click('button[data-scene="2"]');
    const result = await page.evaluate(async () => {
      const surface = document.querySelector('#surface');
      const frame = () => new Promise((ok) => requestAnimationFrame(ok));
      const choose = async (key) => {
        const route = document.querySelector('#route');
        route.value = key;
        route.dispatchEvent(new Event('change'));
        for (let n = 0; n < 180; n++) {
          await frame();
          if (key !== 'html' || document.querySelector('.scene-canvas[data-painted]')) return;
        }
        throw Error('HTML-in-Canvas not ready');
      };
      const report = {
        width: surface.clientWidth,
        height: surface.clientHeight,
        snapshotMs: [],
        rAF: {},
      };
      // Warm the font/image caches before measuring snapshot creation.
      for (let i = 0; i < 9; i++) {
        const t = performance.now();
        await window.html2canvas(surface, { scale: 1, logging: false });
        if (i) report.snapshotMs.push(Math.round((performance.now() - t) * 10) / 10);
      }
      for (const key of ['css', 'svg', 'html']) {
        await choose(key);
        const ticks = [];
        let last = await frame();
        for (let n = 0; n < 80; n++) {
          surface.querySelector('.feed').scrollTop = n * 4;
          const t = await frame();
          if (n >= 10) ticks.push(t - last);
          last = t;
        }
        ticks.sort((a, b) => a - b);
        report.rAF[key] = [Number(ticks[35].toFixed(2)), Number(ticks[66].toFixed(2))];
      }
      return report;
    });
    console.log(key, result);
    await writeFile('.test-output/' + key + '-timings.json', JSON.stringify(result, null, 2));
  });
} finally {
  server.close();
}
