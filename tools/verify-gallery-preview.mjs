import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const url = pathToFileURL('dist/ColorGallery-preview.html').href;
const channels = process.argv.slice(2);
if (!channels.length) channels.push('chrome', 'msedge');
await mkdir('.test-output', { recursive: true });
for (const channel of channels) {
  const browser = await chromium.launch({ channel, ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    const page = await browser.newPage({
      viewport: { width: 1512, height: 912 },
      colorScheme: 'light',
      offline: true,
    });
    const errors = [],
      network = [];
    page.on('pageerror', (e) => errors.push(e.stack?.slice(0, 500)));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 240));
    });
    page.on('request', (r) => {
      if (!r.url().startsWith(url) && !r.url().startsWith('data:') && !r.url().startsWith('blob:'))
        network.push(r.url().slice(0, 140));
    });
    page.setDefaultTimeout(6000);
    const ready = () =>
      page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth > 0);
    const image = async (name) => {
      await page.waitForTimeout(660);
      await page.screenshot({
        path: '.test-output/' + channel + '-gallery-offline-' + name + '.png',
        timeout: 18000,
      });
    };
    try {
      await page.goto(url);
      await ready();
      await page.evaluate(() => document.fonts.ready);
      await image('grid');
      await page.locator('#btnView').click();
      await page.waitForSelector('.lg-menu-layer[data-state=open]');
      await image('light');
      // Even with native scrollbars enabled, the thumb overlays the
      // original width and the whole scroll range remains reachable.
      const settings = page.locator('#viewPopover');
      const scrollbar = await settings.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return {
          width: el.offsetWidth - el.clientWidth,
          x: r.right - 8,
          top: r.top,
          bottom: r.bottom,
          max: el.scrollHeight - el.clientHeight,
        };
      });
      assert.equal(scrollbar.width, 0);
      if (scrollbar.max > 0) {
        await page.mouse.move(scrollbar.x, scrollbar.top + 78);
        await page.mouse.down();
        await page.mouse.move(scrollbar.x, scrollbar.bottom - 42, { steps: 6 });
        await page.mouse.up();
        await page.waitForFunction(() => {
          const el = document.querySelector('#viewPopover');
          return el.scrollTop >= el.scrollHeight - el.clientHeight - 2;
        });
        await settings.evaluate((el) => {
          el.scrollTop = 0;
        });
      }
      const tint = page.locator('#glassTint');
      await tint.press('Home');
      await image('clear');
      assert.equal(await tint.inputValue(), '0');
      await tint.press('End');
      await image('tinted');
      assert.equal(await tint.inputValue(), '100');
      await page.click('#glassTintReset');
      assert.equal(await tint.inputValue(), '50');
      const blur = page.locator('#glassBlur');
      await blur.press('Home');
      assert.equal(await blur.inputValue(), '0');
      await image('sharp');
      await blur.press('End');
      await image('blurred');
      assert.equal(await blur.inputValue(), '100');
      await page.click('#glassBlurReset');
      assert.equal(await blur.inputValue(), '50');
      await page.locator('#glassTheme [data-mode=dark]').click();
      await image('dark');
      assert.equal(await page.locator('html').getAttribute('data-glass-appearance'), 'dark');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.lg-menu-layer:popover-open', { state: 'hidden' });
      await page.locator('.card .frame').first().click();
      await page.waitForFunction(() => document.querySelector('#lbImage').naturalWidth === 720);
      await page.locator('#lbClose').click();
      await page.locator('#previewSwap').click();
      await page.waitForURL(/glass=off/);
      await ready();
      assert.equal(await page.locator('[data-liquid-glass]').count(), 0);
      await page.locator('#previewSwap').click();
      await page.waitForURL(/glass=on/);
      await ready();
      assert.ok((await page.locator('[data-liquid-glass]').count()) > 5);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.reload();
      await ready();
      await image('mobile');
      assert.deepEqual(network, []);
      assert.deepEqual(errors, []);
      console.log(channel, 'offline gallery OK');
    } catch (error) {
      console.log(errors.slice(0, 4), network.slice(0, 4));
      await image('issue').catch((e) => console.warn('Diagnostic screenshot failed:', e.message));
      throw error;
    }
  } finally {
    await browser.close();
  }
}
