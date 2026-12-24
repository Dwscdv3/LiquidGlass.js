// Compare the same live backdrop at both vector densities. The rim and
// filter chain stay active in both captures. Measure only a 25px edge band
// so the flat interior of a large sheet cannot hide a sampling error.
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';

async function checkLiveScale(p) {
  // The inherited CSS factor changes without calling the library. Include
  // the 49/50/51 slider positions used by the gallery and a local override.
  const { rows, probes, relative } = await p.evaluate(async () => {
    const g = glasses[0],
      root = document.documentElement;
    const wait = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const width = async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return img.naturalWidth;
    };
    const factor = (el, value) => el.style.setProperty('--lg-blur-scale', value);
    const rules = document.createElement('style');
    rules.textContent = '.sharp {--lg-blur-scale:0}';
    document.head.append(rules);
    let count = 0;
    const original = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      count++;
      return original.apply(this, args);
    };
    const data = [];
    const read = async (name) => {
      await wait();
      const d = sheet.host,
        f = d.querySelector(':scope > svg feImage');
      const pane = g.backdrop.pane;
      data.push({
        name,
        button: await width(g.maps.vector),
        sheet: await width(f.getAttribute('href')),
        blur: getComputedStyle(pane).backdropFilter.match(/blur\(([^)]+)\)/)?.[1],
        panelBlur: getComputedStyle(d).backdropFilter.match(/blur\(([^)]+)\)/)?.[1],
        mask: g.maps.mask === rim && d.style.getPropertyValue('--lg-panel-mask') === reflection,
        extent: [
          pane.style.width,
          pane.style.height,
          f.getAttribute('width'),
          f.getAttribute('height'),
          d.scrollWidth,
          d.scrollHeight,
        ],
        count,
      });
    };
    sheet.show();
    await wait();
    const rim = g.maps.mask,
      reflection = sheet.host.style.getPropertyValue('--lg-panel-mask');
    await read('default');
    factor(root, '0.98');
    await read('49');
    factor(root, '1');
    await read('50');
    factor(root, '1.02');
    await read('51');
    factor(root, 'calc(1 / 2)');
    await read('half');
    factor(root, '');
    document.body.classList.add('sharp');
    await read('off');
    // Both writes happen before the next resize delivery. The synchronous
    // refresh samples a different band, then CSS returns to the old one.
    document.body.classList.remove('sharp');
    g.refresh();
    sheet.optics.refresh();
    const intermediate = g.maps.vector;
    document.body.classList.add('sharp');
    await wait();
    const reverted = [
      await width(intermediate),
      await width(g.maps.vector),
      await width(sheet.host.querySelector(':scope > svg feImage').getAttribute('href')),
    ];
    factor(g.host, '1');
    g.set({ blur: 7, bezel: 12 });
    await read('local');
    g.set({ blur: 0 });
    await read('clear');
    sheet.close('', true);
    document.body.classList.remove('sharp');
    await wait();
    sheet.show();
    await read('reopened');
    sheet.close('', true);

    // Counting encodes alone misses redundant refreshes on a cache hit.
    // The 12px bevel sets the same density floor at both 7px and 14px.
    const refresh = g.refresh.bind(g);
    let refreshes = 0;
    g.refresh = () => {
      refreshes++;
      refresh();
    };
    const change = async (value) => {
      await wait();
      refreshes = 0;
      factor(g.host, value);
      await wait();
      return [refreshes, await width(g.maps.vector)];
    };
    g.set({ blur: 7 });
    const probes = { reverted, capped: await change('2') };
    g.set({ lens: 'css' });
    probes.css = await change('0');
    g.set({ lens: 'svg' });
    probes.sharp = await width(g.maps.vector);
    probes.live = await change('1');
    g.set({ lens: 'external' });
    probes.external = await change('calc(1 / 2)');
    g.set({ lens: 'auto' });
    probes.restored = await width(g.maps.vector);
    probes.liveAgain = await change('2');

    // A flat light lens drops SVG entirely. Its dark counterpart needs
    // both feImages, with the old non-zero displacement scale cleared.
    const filter = () => getComputedStyle(g.backdrop.pane).backdropFilter.includes('url(');
    const offset = () => +g.root.querySelector('feDisplacementMap').getAttribute('scale');
    g.set({ theme: 'light', light: 'sdr', refraction: 0 });
    probes.flat = [await change('0'), filter()];
    g.set({ theme: 'dark' });
    probes.dark = [
      await change('1'),
      filter(),
      offset(),
      g.root.querySelector('feImage[result="vector"]').getAttribute('href') === g.maps.vector,
      g.root.querySelector('feImage[result="crest"]').getAttribute('href') === g.maps.mask,
    ];
    g.set({ theme: 'light' });
    probes.flatAgain = await change('calc(1 / 2)');
    g.set({ refraction: 20 });
    probes.refracting = [await width(g.maps.vector), filter(), offset()];

    // Fail an uncached map on the way from frosted to sharp. Restoring
    // the canvas and refreshing the same geometry must recover on its own.
    factor(g.host, '1');
    g.set({ blur: 14, bezel: 22 });
    const sparse = g.maps;
    const proto = HTMLCanvasElement.prototype;
    const context = proto.getContext;
    proto.getContext = () => null;
    try {
      g.set({ blur: 0 });
    } catch (error) {
      probes.failure = error.message;
    } finally {
      proto.getContext = context;
    }
    g.refresh();
    probes.retry = [await width(sparse.vector), await width(g.maps.vector), sparse.mask === g.maps.mask];
    g.set({ bezel: 12 });

    // Unregistered factors with em resolve where the property is used.
    // Only the font changes between these samples, not the element size.
    const relative = [];
    if (CSS.supports('width', 'calc(1px * (1em / 16px))')) {
      g.set({ blur: 2 });
      factor(g.host, 'calc(1em / 16px)');
      for (const size of [8, 16]) {
        g.host.style.fontSize = size + 'px';
        await wait();
        const style = getComputedStyle(g.backdrop.pane);
        relative.push([style.backdropFilter.match(/blur\(([^)]+)\)/)?.[1], await width(g.maps.vector)]);
      }
      g.host.style.removeProperty('font-size');
    }

    // The area cap keeps this raster below 1x even on the sharp side
    // of 2px. On the smaller button the two targets round to one size.
    Object.assign(g.host.style, { width: '1200px', height: '800px' });
    factor(g.host, '0.98');
    g.set({ blur: 2, bezel: 22 });
    probes.budget = await change('1');
    Object.assign(g.host.style, { width: '131px', height: '49px' });
    probes.rounding = await change('3.5');
    sheet.destroy();
    for (const item of glasses) item.destroy();
    await wait();
    if (document.querySelector('dialog').children.length || g.host.children.length)
      throw Error('Sampling nodes survived destroy');
    return { rows: data, probes, relative };
  });
  const [base, below, at, above, half, off, local, clear, reopen] = rows;
  assert.deepEqual(
    rows.map((r) => r.blur),
    ['2px', '1.96px', '2px', '2.04px', '1px', '0px', '7px', undefined, undefined]
  );
  assert.equal(half.panelBlur, '9px');
  assert.equal(off.panelBlur, '0px');
  assert.equal(above.count, at.count);
  assert.equal(at.button, base.button);
  assert.equal(above.button, base.button);
  assert.equal(below.button, off.button);
  assert.equal(clear.button, off.button);
  assert.ok(local.button < base.button && base.button < off.button);
  assert.ok(base.sheet < half.sheet && half.sheet < off.sheet);
  assert.equal(local.sheet, off.sheet);
  assert.equal(reopen.sheet, base.sheet);
  if (relative.length)
    assert.deepEqual(relative, [
      ['1px', off.button],
      ['2px', base.button],
    ]);
  assert.deepEqual(probes, {
    reverted: [base.button, off.button, off.sheet],
    capped: [0, local.button],
    css: [0, off.button],
    sharp: off.button,
    live: [1, local.button],
    external: [0, off.button],
    restored: base.button,
    liveAgain: [1, local.button],
    flat: [[0, off.button], false],
    dark: [[1, local.button], true, 0, true, true],
    flatAgain: [0, off.button],
    refracting: [base.button, true, 40],
    failure: 'Cannot create a 2D canvas for the glass maps',
    retry: [167, off.button, true],
    budget: [0, 949],
    rounding: [0, 131],
  });
  for (const r of rows) {
    assert.ok(r.mask, r.name + ' changed the reflection');
    assert.deepEqual(r.extent, base.extent);
  }
  console.log(
    'Live CSS and JS blur',
    rows.map((r) => [r.name, r.button, r.sheet, r.count])
  );
}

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
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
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
    if (dpr > 1) await checkLiveScale(p);
    assert.deepEqual(errors, []);
  } finally {
    await p.close();
  }
}

const { url, server } = await serve();
try {
  await browsers(async (browser) => {
    for (const [w, h, dpr] of [
      [424, 830, 1],
      [424, 830, 1.25],
      [960, 860, 1.5],
      [412, 812, 2],
      [424, 830, 3],
    ])
      await check(browser, w, h, dpr);
  });
} finally {
  server.close();
}
