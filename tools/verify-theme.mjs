import { PNG } from 'pngjs';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({ viewport: { width: 1200, height: 780 }, colorScheme: 'light' });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.setDefaultTimeout(6500);
    await p.goto(url + '/#components');
    const active = () => p.locator('.lg-menu-layer:popover-open');
    const shot = async (name) =>
      p.screenshot({ path: '.test-output/' + key + '-appearance-' + name + '.png' });
    const checkAlbumLink = async () => {
      // GlassButton paints the tint on a separate layer. Its host
      // background is transparent, so sample the composited capsule.
      const link = p.locator('.album-launch');
      const pic = PNG.sync.read(await link.screenshot());
      const luminance = (rgb) => {
        const [r, g, b] = rgb
          .map((v) => v / 255)
          .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const fg = await link.evaluate((el) => getComputedStyle(el).color.match(/\d+/g).map(Number));
      const offset = 4 * (Math.floor(pic.height / 2) * pic.width + Math.floor(pic.height / 4));
      const bg = Array.from(pic.data.subarray(offset, offset + 3));
      const [low, high] = [fg, bg].map(luminance).sort((a, b) => a - b);
      const contrast = (high + 0.05) / (low + 0.05);
      assert(contrast >= 4.5, 'Album link contrast: ' + contrast);
      console.log(key, 'album launch ratio', contrast.toFixed(2));
    };
    await checkAlbumLink();
    await p.locator('#menu-source').click();
    assert.equal(await active().getAttribute('data-theme'), 'light');
    await p.emulateMedia({ colorScheme: 'dark' });
    await p.waitForSelector('.lg-menu-layer[data-theme=dark]:popover-open[data-state=open]');
    assert.equal(await active().evaluate((el) => getComputedStyle(el).colorScheme), 'dark');
    await p.evaluate(() => document.fonts.ready);
    await checkAlbumLink();
    await shot('dark-open');
    await p.keyboard.press('Escape');
    await active().waitFor({ state: 'hidden' });
    const chooseTheme = async (theme) => {
      await p.click('.demo-actions .lg-picker-button');
      await p.waitForSelector('.lg-menu-layer:popover-open[data-state=open]');
      await active()
        .locator('[data-value=' + theme + ']')
        .click();
      await active().waitFor({ state: 'hidden' });
      assert.equal(await p.inputValue('#appearance'), theme);
    };
    await chooseTheme('light');
    await p.reload();
    assert.equal(await p.inputValue('#appearance'), 'light');
    const menus = p.locator('[data-example=menus]');
    await menus.evaluate((card) => (card.dataset.lgTheme = 'dark'));
    await menus.locator('#menu-more').click();
    assert.equal(await active().getAttribute('data-theme'), 'dark');
    await menus.evaluate((card) => (card.dataset.lgTheme = 'light'));
    assert.equal(await active().getAttribute('data-theme'), 'light');
    await p.keyboard.press('Escape');
    await active().waitFor({ state: 'hidden' });
    await menus.evaluate((card) => card.removeAttribute('data-lg-theme'));
    await chooseTheme('dark');
    await p.emulateMedia({ colorScheme: 'light' });
    assert.equal(await p.getAttribute('html', 'data-appearance'), 'dark');
    for (const name of ['lab', 'motion', 'hdr', 'components']) {
      await p.locator('header [data-page=' + name + ']').click();
      await p.locator('#' + name).waitFor({ state: 'visible' });
      await p.waitForTimeout(230);
      await shot(name);
      if (name === 'lab') {
        await p.click('[data-shape=box]');
        await p.click('#inspect-corner');
        await shot('curve');
        const path = () => p.getAttribute('#curve-focus', 'd');
        const baseline = await p.getAttribute('#curve-baseline', 'd');
        const continuous = await path();
        assert.notEqual(continuous, baseline);
        await p.click('#curve-zero');
        assert.equal(await path(), baseline);
        assert.equal(await p.inputValue('#cornerSmoothing'), '0');
        const curvature = () =>
          p
            .locator('#glass [data-liquid-glass]')
            .first()
            .evaluate((el) => getComputedStyle(el).cornerShape);
        // Some Chromium builds serialize "round" as superellipse(1).
        const round = await p.locator('#glass').evaluate((el) => getComputedStyle(el).cornerShape);
        assert.equal(await curvature(), round);
        await p.click('#curve-default');
        assert.equal(await path(), continuous);
        assert.notEqual(await curvature(), round);
        await p.setViewportSize({ width: 345, height: 667 });
        assert(await p.locator('#curve-dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        await shot('curve-small');
        await p.keyboard.press('Escape');
        await p.setViewportSize({ width: 1200, height: 780 });
      }
    }
    for (const width of [1280, 1010, 886, 760, 644, 421, 390, 340, 320]) {
      await p.setViewportSize({ width, height: 810 });
      // Let resize observers update the lens sizes before measuring the new layout.
      await p.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      );
      const dims = await p.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.clientWidth,
        document.querySelector('.demo-actions').getBoundingClientRect().right,
      ]);
      assert(dims[0] === dims[1] && dims[2] <= width + 1, 'Overflow ' + width + ' ' + dims);
      if (width === 390) await shot('mobile');
    }
    await p.setViewportSize({ width: 1200, height: 780 });
    const snippet = p.locator('#snippet:modal');
    const rim = () =>
      snippet.evaluate((el) => {
        const edge = getComputedStyle(el, '::after');
        return [getComputedStyle(el).borderWidth, edge.display !== 'none' && edge.maskImage !== 'none'];
      });
    for (const theme of ['dark', 'light']) {
      if (theme === 'light') await chooseTheme(theme);
      await p.locator('.case-code:visible').first().click();
      await snippet.waitFor();
      assert.equal(await snippet.getAttribute('data-theme'), theme);
      assert.deepEqual(await rim(), ['0px', true], theme + ' should have only the reflection rim');
      await snippet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      await shot('snippet-' + theme);
      if (theme === 'light') {
        await p.emulateMedia({ forcedColors: 'active' });
        assert.deepEqual(await rim(), ['1px', false], 'High contrast should use a single solid edge');
      }
      await p.keyboard.press('Escape');
      await snippet.waitFor({ state: 'hidden' });
    }
    assert.deepEqual(errors, []);
    await p.close();
    console.log('Theme switching, scoped menu, persistent preference, header layout OK');
  });
} finally {
  server.close();
}
