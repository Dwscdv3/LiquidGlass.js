// Compare the two gradient arrangements including the selected radio's
// focus outline. The reference uses the same colours on a single box.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
import { difference } from './rgb-difference.mjs';
import { serve } from './serve.mjs';

const reference = `
#sheet-edit .case-covers .art-0 {
  overflow: visible;
  background: var(--case-art);
}
#sheet-edit .case-covers .art-0::before { content: none }`;
const scales = process.env.GLASS_BENCH_DPR ? [+process.env.GLASS_BENCH_DPR] : [1, 1.5, 2, 3];
await mkdir('.test-output', { recursive: true });
const { server, url } = await serve();

async function compare(browser, key, dpr, width) {
  const page = await browser.newPage({
    viewport: { width, height: width === 390 ? 844 : 810 },
    deviceScaleFactor: dpr,
    reducedMotion: 'reduce',
  });
  try {
    await page.goto(url + '/?component=sheets#components');
    await page.evaluate(() => document.fonts.ready);
    await page.locator('[data-lg-open=sheet-edit]').click();
    const thumb = page.locator('#sheet-edit .case-covers .art-0');
    const radios = page.locator('#sheet-edit .case-covers input');
    await thumb.waitFor();
    const rect = await thumb.boundingBox();
    const clip = {
      x: Math.floor(rect.x) - 6,
      y: Math.floor(rect.y) - 6,
      width: Math.ceil(rect.width) + 12,
      height: Math.ceil(rect.height) + 12,
    };
    const rule = await page.addStyleTag({ content: ' ' });
    const shot = async (id, css) => {
      await rule.evaluate((el, text) => (el.textContent = text), css);
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      );
      const path = '.test-output/cover-' + id + '.png';
      return PNG.sync.read(await page.screenshot({ path, clip })).data;
    };
    for (const state of ['rest', 'focus']) {
      if (state === 'focus') {
        await radios.nth(1).focus();
        await page.keyboard.press('ArrowLeft');
        assert(await radios.first().evaluate((e) => e.checked && e.matches(':focus-visible')));
      }
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme });
        const id = [key, width, dpr, colorScheme, state].join('-');
        const before = await shot(id + '-original', reference);
        const after = await shot(id + '-clipped', '');
        assert.deepEqual(await thumb.boundingBox(), rect);
        const delta = difference(before, after);
        console.log(id, delta);
        assert(delta.p99 <= 2 && delta.max <= 4 && delta.mean < 0.6);
      }
    }
  } finally {
    await page.close();
  }
}

try {
  for (const dpr of scales)
    await browsers(
      async (browser, key) => {
        for (const width of [390, 1200]) await compare(browser, key, dpr, width);
      },
      ['--force-device-scale-factor=' + dpr]
    );
} finally {
  server.close();
}
