// Compare the same SDR sheet contact with the original 15-stop material.
// GLASS_BENCH_BASE selects a local revision. GLASS_BENCH_DPR runs one scale.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { compareSources } from './benchmark-source.mjs';
import { browsers } from './browsers.mjs';
import { difference } from './rgb-difference.mjs';
import { serve } from './serve.mjs';

const base = process.env.GLASS_BENCH_BASE || '997d22a';
const route = compareSources(base);
const scales = process.env.GLASS_BENCH_DPR ? [+process.env.GLASS_BENCH_DPR] : [1, 1.5, 2, 3];
const viewport = { width: 390, height: 844 };
// Local CSS x, y, drag diffusion and milliseconds after release.
const poses = {
  rest: null,
  held: [186, 400, 0, 0],
  drag: [36, 260, 1, 0],
  release: [36, 260, 1, 64],
  header: [92, 64, 0.903, 0],
};
await mkdir('.test-output', { recursive: true });
const { server, url } = await serve();

async function capture(browser, key, source, dpr, theme) {
  const page = await browser.newPage({
    viewport,
    deviceScaleFactor: dpr,
    colorScheme: theme,
    reducedMotion: 'reduce',
  });
  try {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await route(page, url, source);
    await page.goto(url + '/test/blank.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    // No glyphs or animated controls. Scroll real content behind the sticky
    // header, leaving the material visible between the translucent stripes.
    await page.addStyleTag({
      content: `
        body{margin:0;background:#304267}
        .lg-sheet-header{height:var(--lg-tool-height)}
        .stripes{height:1800px;background:repeating-linear-gradient(#7185b52e 0 12px,transparent 12px 48px)}
      `,
    });
    const geometry = await page.evaluate(async (theme) => {
      const { GlassDialog } = await import('/src/liquid-glass.js');
      const { PanelLight } = await import('/src/panel-light.js');
      document.body.innerHTML =
        '<dialog><header class="lg-sheet-header"></header><div class="stripes"></div></dialog>';
      const host = document.querySelector('dialog');
      const sheet = new GlassDialog(host, { kind: 'sheet', theme, edge: true });
      sheet.show();
      const port = host.querySelector('.lg-sheet-scroll');
      port.scrollTop = 144;
      await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const edge = port.querySelector('.lg-sheet-header > .lg-scroll-edge');
      if (!edge?.getClientRects().length || port.scrollTop < 140 || sheet.edge.progress !== 1)
        throw Error('Expected the scrolled header to cover the sheet');
      // Drive just the light on the real dialog. Live pointer input also
      // stretches the optical frame and would move unrelated pixels.
      const light = new PanelLight(host, sheet.events.signal, sheet.motion, { glass: { light: 'sdr' } });
      const box = host.getBoundingClientRect();
      window.pose = (args) => {
        if (!args) return;
        const [x, y, spread, elapsed] = args;
        light.pose(box.left + x, box.top + y, spread, elapsed, 1);
        const pseudo = getComputedStyle(port, '::before');
        if (
          host.dataset.lgSpot !== theme ||
          !pseudo.backgroundImage.startsWith('radial-gradient(') ||
          +pseudo.opacity !== (theme === 'dark' ? 0.087 : 0.32) ||
          getComputedStyle(host, '::before').content !== 'none'
        )
          throw Error('Expected an SDR contact on .lg-sheet-scroll::before only');
        const [position, ...stops] = host.style.getPropertyValue('--lg-spot-mask').split(',');
        return { position, count: stops.length };
      };
      return { dpr: devicePixelRatio, box: box.toJSON(), scroll: port.scrollTop };
    }, theme);
    assert.equal(geometry.dpr, dpr);
    const shots = {};
    for (const [name, pose] of Object.entries(poses)) {
      const field = await page.evaluate((args) => window.pose(args), pose);
      if (pose) {
        assert.equal(field.count, source === base ? 15 : 8, source + ' ' + name);
        geometry[name] = field.position;
      }
      const file = [key, dpr, theme, source, name].join('-');
      const pic = PNG.sync.read(await page.screenshot({ path: '.test-output/panel-' + file + '.png' }));
      assert.equal(pic.width, viewport.width * dpr);
      assert.equal(pic.height, viewport.height * dpr);
      shots[name] = pic.data;
    }
    assert(difference(shots.rest, shots.held).mean > 0.01, 'Missing visible contact');
    assert.deepEqual(errors, []);
    return { shots, geometry };
  } finally {
    await page.close();
  }
}

try {
  // Match the compositor scale as well as the emulated page DPR.
  for (const dpr of scales)
    await browsers(
      async (browser, key) => {
        for (const theme of ['light', 'dark']) {
          const a = await capture(browser, key, base, dpr, theme);
          const b = await capture(browser, key, 'working', dpr, theme);
          assert.deepEqual(b.geometry, a.geometry, 'Sheet, scroll, contact centre or radius changed');
          for (const name of Object.keys(poses)) {
            const row = difference(a.shots[name], b.shots[name]);
            console.log(key, dpr, theme, name, row);
            assert(row.mean < 0.2 && row.p99 <= 1 && row.max <= 4, name + ' ' + JSON.stringify(row));
          }
        }
      },
      ['--force-device-scale-factor=' + dpr]
    );
} finally {
  server.close();
}
