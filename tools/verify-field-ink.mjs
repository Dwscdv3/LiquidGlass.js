// SDR regression for the actual ink over an illuminated search field. Isolate
// the glyphs with black and white passes without replacing the native input.
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';

function luma({ data }, offset) {
  const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return (
    0.2126 * linear(data[offset] / 255) +
    0.7152 * linear(data[offset + 1] / 255) +
    0.0722 * linear(data[offset + 2] / 255)
  );
}

async function measure(page, point, dpr) {
  const shot = async (ink) =>
    PNG.sync.read(
      await page.screenshot({
        caret: 'initial',
        style: ink
          ? 'input::placeholder { color:' +
            ink +
            '!important;opacity:1!important;text-shadow:none!important }'
          : '',
      })
    );
  const paint = await shot();
  const black = await shot('#000');
  const white = await shot('#fff');
  const ratios = [];
  const coverage = (i) => white.data[i + 1] - black.data[i + 1];
  const { width, height } = paint;
  const radius = Math.ceil(2.4 * dpr);
  for (let y = radius; y < height - radius; y++) {
    for (let x = radius; x < width - radius; x++) {
      const i = (y * width + x) * 4;
      if (coverage(i) < 230 || Math.hypot(x / dpr - point.x, y / dpr - point.y) > 34) continue;
      const adjacent = [];
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const distance = dx * dx + dy * dy;
          const offset = i + (dy * width + dx) * 4;
          if (distance <= radius * radius && coverage(offset) < 5)
            adjacent.push([distance, luma(paint, offset)]);
        }
      }
      if (adjacent.length < 2) continue;
      const near = adjacent.sort(([a], [b]) => a - b).slice(0, 6);
      const background = near.reduce((sum, [, value]) => sum + value, 0) / near.length;
      const ink = luma(paint, i);
      ratios.push((Math.max(ink, background) + 0.05) / (Math.min(ink, background) + 0.05));
    }
  }
  assert.ok(ratios.length > 30, 'No opaque placeholder glyphs near the press');
  return ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 2)];
}
const { server, url } = await serve();
try {
  await browsers(async (browser, key) => {
    const values = [];
    for (const dpr of [1, 1.5, 2]) {
      for (const colorScheme of ['light', 'dark']) {
        const page = await browser.newPage({
          colorScheme,
          deviceScaleFactor: dpr,
          viewport: { width: 560, height: 116 },
        });
        try {
          await page.goto(url + '/test/blank.html');
          await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
          await page.addStyleTag({
            content:
              'body{margin:0;padding:24px;background:#848ba2} .lg-search{width:490px} input{caret-color:transparent!important}',
          });
          await page.evaluate(async () => {
            const { GlassSearch } = await import('/src/liquid-glass.js');
            document.body.innerHTML =
              '<div class="lg-ui lg-toolbar"><input type="search" placeholder="搜索作品或标签"></div>';
            new GlassSearch(document.querySelector('input'), { light: 'sdr' });
            await document.fonts.ready;
          });
          await page.waitForTimeout(320);
          const r = await page.locator('input').boundingBox();
          const pt = { x: Math.round(r.x + 47), y: Math.round(r.y + r.height / 2) };
          const now = Date.UTC(2026, 0, 1);
          await page.clock.install({ time: new Date(now) });
          await page.clock.pauseAt(new Date(now + 1024));
          await page.mouse.move(pt.x, pt.y);
          await page.clock.runFor(256);
          const rest = await measure(page, pt, dpr);
          await page.mouse.down();
          await page.clock.runFor(160);
          const held = await measure(page, pt, dpr);
          await page.mouse.up();
          await page.clock.runFor(64);
          const release = await measure(page, pt, dpr);
          console.log(
            key,
            dpr,
            colorScheme,
            [rest, held, release].map((r) => r.toFixed(2))
          );
          values.push(rest, held, release);
          await page.emulateMedia({ forcedColors: 'active' });
          assert.equal(
            await page.locator('input').evaluate((e) => getComputedStyle(e, '::placeholder').textShadow),
            'none'
          );
        } finally {
          await page.close();
        }
      }
    }
    assert.ok(Math.min(...values) >= 4.5, 'Low local contrast on the reference backdrop');
  });
} finally {
  server.close();
}
