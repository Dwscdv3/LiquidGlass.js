// Optional online check. Use only the public streaming URLs after clicking;
// no third-party files or video frames are saved.
import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(pathToFileURL(resolve('dist/LiquidGlass-motion.html')).href);
  const buttons = page.locator('#clips button');
  await buttons.first().waitFor();
  for (let i = 0; i < (await buttons.count()); i++) {
    try {
      const button = buttons.nth(i);
      await button.click();
      await page.waitForFunction(() => {
        const v = document.querySelector('video');
        return (
          v.error ||
          (v.readyState >= 2 &&
            !v.paused &&
            !v.seeking &&
            v.currentTime > document.querySelector('#clip-cues button').point[1])
        );
      });
      const info = await page.locator('video').evaluate((v) => ({
        source: v.currentSrc,
        width: v.videoWidth,
        height: v.videoHeight,
        duration: v.duration,
        time: v.currentTime,
        error: v.error?.message || null,
      }));
      console.log(info);
      if (info.error) throw Error(info.error);
      await page.click('[data-rate=".25"]');
      if ((await page.locator('video').evaluate((v) => v.playbackRate)) !== 0.25)
        throw Error('speed not applied');
      if (i === 0) {
        await page.click('#clip-pin');
        await page.click('#motion-grid');
        await page.hover('#share');
        await page.mouse.down();
        await page.waitForTimeout(340);
        await page.mouse.up();
        if (!(await page.locator('video').evaluate((v) => !v.paused && v.readyState >= 2)))
          throw Error('side-by-side playback paused');
        await page.click('#clip-pin');
      }
      if ((await page.locator('#clip-cues button').count()) > 2) {
        await page.locator('#clip-cues button').nth(1).click();
        await page.waitForFunction(() => {
          const v = document.querySelector('video'),
            b = document.querySelector('#clip-cues button[aria-pressed=true]');
          return (
            v.readyState >= 2 && !v.seeking && v.currentTime >= b.point[1] && v.currentTime < b.point[2]
          );
        });
      }
    } catch (e) {
      console.error(e.message);
      process.exitCode = 1;
    } finally {
      await page.click('#clip-close');
      await page.waitForFunction(() => !document.querySelector('video').hasAttribute('src'));
    }
  }
  await page.click('header [data-page=components]');
  await page.click('#compare-toggle');
  await page.click('[data-speed=".25"]');
  await page.click('#load-comparison');
  await page.waitForFunction(() => {
    const v = document.querySelector('#compare-video');
    return (
      v.readyState >= 2 &&
      !v.seeking &&
      !v.paused &&
      v.currentTime > 305.36 &&
      v.currentTime < 306.9 &&
      v.playbackRate === 0.25
    );
  });
  await page.click('[data-frame="1570"]');
  await page.waitForFunction(() => {
    const v = document.querySelector('#compare-video');
    return v.paused && v.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - 306.65) < 0.06;
  });
  // The requested 306.65 s is *inside* the 306.639667 s frame.
  // Check the Web clock, not the HTMLMediaElement's target time.
  const clockAt = async (value) =>
    page.waitForFunction((target) => {
      const v = document.querySelector('#compare-video');
      const shown = parseFloat(document.querySelector('#compare-clock').textContent);
      const actual = Number(v.dataset.frameTime);
      return (
        !v.seeking && v.paused && Math.abs(shown - target) < 0.0006 && Math.abs(actual - target) < 0.0006
      );
    }, value);
  await clockAt(306.639667);
  await page.click('[data-step="1"]');
  await clockAt(306.673033);
  await page.click('[data-step="-1"]');
  await clockAt(306.639667);
  for (const [id, cue, expected, adjacent] of [
    ['release', 60, 233.900333, 233.9337],
    ['tap', 120, 0.8, 0.816667],
  ]) {
    await page.click('button[data-track="' + id + '"]');
    await page.waitForFunction(() => !document.querySelector('#compare-video').hasAttribute('src'));
    await page.click('#load-comparison');
    await page.waitForFunction(() => {
      const v = document.querySelector('#compare-video');
      return v.readyState >= 2 && !v.paused && !v.seeking && v.playbackRate === 0.25;
    });
    await page.click('[data-frame="' + cue + '"]');
    await clockAt(expected);
    await page.click('[data-step="1"]');
    await clockAt(adjacent);
    await page.click('[data-step="-1"]');
    await clockAt(expected);
    console.log('Verified ' + id + ' comparison at ' + expected);
  }
  await page.click('#stop-compare');
  await page.waitForFunction(() => !document.querySelector('#compare-video').hasAttribute('src'));
  console.log('Menu comparison, joint playback and seeking OK');
} finally {
  await browser.close();
}
