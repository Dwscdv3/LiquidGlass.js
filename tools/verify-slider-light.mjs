import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';

// Match the 3x Settings crop in measure-light.py without requiring a source video.
const { server, url } = await serve();
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({
      viewport: { width: 360, height: 112 },
      colorScheme: 'dark',
      deviceScaleFactor: 3,
    });
    await page.goto(url + '/test/blank.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.evaluate(async () => {
      const { GlassSlider, setTheme } = await import('/src/liquid-glass.js');
      document.body.style.cssText = 'margin:0;background:white;--lg-scale:1';
      document.body.innerHTML = `<main class="lg-ui" style="margin:37px 30px" data-lg-theme="light">
        <input type="range" value="50" aria-label="Brightness"></main>`;
      window.slider = new GlassSlider(document.querySelector('input'));
      window.theme = (value) => setTheme(document.querySelector('main'), value);
    });
    const style = () =>
      page.evaluate(() => [
        getComputedStyle(slider.track).backgroundColor,
        getComputedStyle(slider.fill).backgroundColor,
        getComputedStyle(slider.thumb).boxShadow,
        getComputedStyle(slider.lens.pane).backgroundImage,
        getComputedStyle(slider.lens.pane).boxShadow,
      ]);
    const light = await style();
    assert.deepEqual(light.slice(0, 2), ['rgb(229, 229, 232)', 'rgb(52, 134, 249)']);
    assert.match(light[2], /5px 14px/);
    await page.mouse.move(180, 56);
    await page.mouse.down();
    await page.waitForFunction(() => slider.lift.x === 1 && !slider.raf);
    const knob = await page.locator('.lg-knob').boundingBox();
    assert.deepEqual([knob.width, knob.height], [62, 40]);
    const { width, data } = PNG.sync.read(await page.screenshot());
    const level = (y) => {
      const pixels = [];
      const cx = Math.round((knob.x + knob.width / 2) * 3);
      for (let j = y; j < y + 6; j++)
        for (let x = cx - 9; x < cx + 9; x++) {
          const i = 4 * (j * width + x);
          pixels.push(data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722);
        }
      return Math.round(pixels.sort((a, b) => a - b)[pixels.length >> 1]);
    };
    const upper = level(Math.round(knob.y * 3) + 4);
    const lower = level(Math.round((knob.y + knob.height / 2) * 3) + 20);
    console.log(key, 'raised slider upper / lower', upper, lower);
    assert(Math.abs(upper - 218) <= 8 && Math.abs(lower - 248) <= 5);

    // Swap the scoped theme while the thumb stays at rest in its raised pose.
    await page.evaluate(() => theme('dark'));
    const dark = await style();
    assert.deepEqual(dark.slice(0, 2), ['rgb(51, 51, 53)', 'rgb(36, 124, 217)']);
    assert.match(dark[2], /6px 16px/);
    assert.match(dark[3], /165deg/);
    assert.notEqual(dark[4], light[4]);
    await page.evaluate(() => theme('auto'));
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForFunction(() => getComputedStyle(slider.thumb).boxShadow.includes('5px 14px'));
    assert.deepEqual(await style(), light);
    await page.mouse.up();
    await page.waitForFunction(() => !slider.raf);
    await page.evaluate(() => {
      slider.shell.style.setProperty('--lg-slider-track', '#123456');
      slider.shell.style.setProperty('--lg-slider-fill', '#abcdef');
    });
    assert.deepEqual((await style()).slice(0, 2), ['rgb(18, 52, 86)', 'rgb(171, 205, 239)']);
    await page.close();
  });
} finally {
  server.close();
}
