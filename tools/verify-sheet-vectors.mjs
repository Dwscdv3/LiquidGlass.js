// Compare the same live backdrop at both vector densities. The rim and
// filter chain stay active in both captures. Measure only a 25px edge band
// so the flat interior of a large sheet cannot hide a sampling error.
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';

function difference([a, b], boxes, dpr) {
  const histogram = new Uint32Array(256);
  let count = 0,
    sum = 0,
    max = 0;
  for (const box of boxes) {
    for (let y = Math.ceil(box.top * dpr); y < box.bottom * dpr; y++) {
      for (let x = Math.ceil(box.left * dpr); x < box.right * dpr; x++) {
        if (
          Math.min(x / dpr - box.left, box.right - x / dpr, y / dpr - box.top, box.bottom - y / dpr) > 25
        )
          continue;
        const i = (y * a.width + x) * 4;
        let delta = 0;
        for (let k = i; k < i + 3; k++) delta = Math.max(delta, Math.abs(a.data[k] - b.data[k]));
        histogram[delta]++;
        sum += delta;
        max = Math.max(max, delta);
        count++;
      }
    }
  }
  assert(count > 0);
  const quantile = (f) => {
    let n = 0;
    return histogram.findIndex((v) => (n += v) >= count * f);
  };
  return { mean: +(sum / count).toFixed(3), p95: quantile(0.95), p99: quantile(0.99), max };
}

async function check(browser, width, height, dpr) {
  const p = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    reducedMotion: 'reduce',
  });
  try {
    // Intercept this page's module only. Both sides use the production
    // rasterizer and cache. No extra switch in the public library.
    await p.route(url + '/src/optics.js', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `
      export * from './optics.js?original';
      import {makeMaps as raster} from './optics.js?original';
      export function makeMaps(...args) {
        if(window.reference) args[8]={...args[8],vectorScale:undefined};
        return raster(...args);
      }`,
      })
    );
    await p.goto(url + '/test/blank.html');
    await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await p.addStyleTag({
      content: `
      body{margin:0;height:100dvh;background:repeating-linear-gradient(142deg,black 0 24px,white 24px 55px,red 55px 81px,#005fff 81px 123px)}
      button{display:block;width:260px;height:60px;margin:65px auto;border:0;background:none;border-radius:30px}
      dialog{--lg-paper:#20202798!important}`,
    });
    await p.evaluate(async () => {
      const { GlassDialog, LiquidGlass } = await import('/src/liquid-glass.js');
      document.body.innerHTML = '<button></button><button></button><dialog></dialog>';
      window.glasses = Array.from(
        document.querySelectorAll('button'),
        (e, i) => new LiquidGlass(e, { blur: i ? 13 : 2, refraction: 20, bezel: i ? 14 : 12 })
      );
      window.sheet = new GlassDialog(document.querySelector('dialog'), { detent: 'medium' });
    });
    for (const theme of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: theme });
      for (const panel of [false, true]) {
        if (panel) await p.evaluate(() => sheet.show());
        const images = [],
          sizes = [];
        for (const reference of [true, false]) {
          sizes.push(
            await p.evaluate(
              async ({ reference, panel }) => {
                window.reference = reference;
                for (const g of glasses) {
                  g.mapKey = null;
                  g.refresh();
                }
                sheet.optics.key = null;
                sheet.optics.refresh();
                const vector = panel
                  ? sheet.host.querySelector(':scope > svg feImage').getAttribute('href')
                  : glasses[1].maps.vector;
                const image = new Image();
                image.src = vector;
                await image.decode();
                return image.naturalWidth * image.naturalHeight;
              },
              { reference, panel }
            )
          );
          await p.waitForTimeout(235);
          images.push(PNG.sync.read(await p.screenshot()));
        }
        assert(sizes[1] < sizes[0], 'Expected a smaller displacement field');
        const boxes = await p.evaluate(
          (panel) =>
            (panel ? [sheet.host] : glasses.map((g) => g.host)).map((x) =>
              x.getBoundingClientRect().toJSON()
            ),
          panel
        );
        const result = difference(images, boxes, dpr);
        console.log(dpr, theme, panel ? 'sheet' : 'buttons', sizes, result);
        assert(
          result.p95 <= (panel ? 3 : 5) && result.mean < (panel ? 0.55 : 1),
          JSON.stringify(result)
        );
        if (panel) await p.evaluate(() => sheet.close('', true));
      }
    }
  } finally {
    await p.close();
  }
}

const { url, server } = await serve();
try {
  await browsers(async (browser) => {
    for (const [w, h, dpr] of [
      [424, 830, 1],
      [960, 860, 1.5],
      [412, 812, 2],
      [424, 830, 3],
    ])
      await check(browser, w, h, dpr);
  });
} finally {
  server.close();
}
