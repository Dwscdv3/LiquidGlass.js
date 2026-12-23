// Isolate Chromium's backdrop blur. ImageFilter Surfaces is reported by
// Skia per filter evaluation, not per frame. The counter cannot tell us
// texture sizes, GPU time or the exact algorithm used by a device.
import assert from 'node:assert/strict';
import { browsers } from './browsers.mjs';
import { startTrace, finishTrace } from './compositor-trace.mjs';

const sigmas = [0, 1, 2, 3, 4, 5, 6, 8, 9, 12, 16, 18, 24, 32, 36];
for (const dpr of [1, 2])
  await browsers(
    async (browser) => {
      const { gpu } = await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo');
      console.log(gpu.devices[0].deviceString, gpu.auxAttributes.skiaBackendType);
      const p = await browser.newPage({ viewport: { width: 740, height: 576 }, deviceScaleFactor: dpr });
      await p.setContent(`<style>
      body { margin:0;overflow:hidden }
      #stripes {position:fixed;inset:-80px;background:repeating-linear-gradient(125deg,#000 0 11px,#fff 11px 30px)}
      #pane {position:fixed;inset:160px;will-change:backdrop-filter}
      </style><div id="stripes"></div><div id="pane"></div>`);
      const cdp = await p.context().newCDPSession(p);
      await startTrace(cdp, { skia: true });
      await p.evaluate(async (values) => {
        const pane = document.querySelector('#pane'),
          bg = document.querySelector('#stripes');
        const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
        let x = 0;
        for (const v of values) {
          pane.style.backdropFilter = 'blur(' + v + 'px)';
          if (getComputedStyle(pane).backdropFilter !== 'blur(' + v + 'px)') throw Error('Missing blur');
          for (let j = 0; j < 19; j++) {
            bg.style.transform = 'translateX(' + (x++ % 64) + 'px)';
            await frame();
            if (j === 6) performance.mark('sample-' + v);
          }
          performance.mark('end-' + v);
        }
      }, sigmas);
      const events = await finishTrace(cdp);
      const counts = events.filter((e) => e.name === 'ImageFilter Surfaces');
      assert(counts.length, 'No Skia filter statistics in this build');
      const row = { dpr };
      for (const sigma of sigmas) {
        const start = events.find((e) => e.name === 'sample-' + sigma).ts;
        const end = events.find((e) => e.name === 'end-' + sigma).ts;
        const histogram = new Map();
        for (const { ts, args } of counts)
          if (ts >= start && ts < end) histogram.set(args.count, (histogram.get(args.count) ?? 0) + 1);
        row[sigma + 'px'] =
          [...histogram]
            .sort((a, b) => b[1] - a[1])
            .map(([count, n]) => count + '×' + n)
            .join(',') || '–';
      }
      console.table([row]);
      await p.close();
    },
    ['--force-device-scale-factor=' + dpr]
  );
