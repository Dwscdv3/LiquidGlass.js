// Optional private check. Never save media, frames, URLs or file names.
// Give this script the original folders, menu controls and optional tab bar MP4s in order.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { browsers } from './browsers.mjs';

const files = process.argv.splice(2, /\.mp4$/i.test(process.argv[5]) ? 4 : 3);
if (files.length < 3) throw Error('Expected the folders, menu and landscape recordings.');
const offline = pathToFileURL(resolve('dist/LiquidGlass-phone.html')).href;
await browsers(async (browser, key) => {
  const page = await browser.newPage({ colorScheme: 'dark', offline: true });
  const errors = [];
  let external = 0;
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) external++;
  });
  page.on('pageerror', (error) => errors.push(error.name));
  await page.goto(offline);
  await page.waitForSelector('body[data-ready]');
  await page.evaluate(() => {
    const video = document.getElementById('movie');
    window.decodedTime = -1;
    const capture = (t, meta) => {
      window.decodedTime = meta.mediaTime;
      video.requestVideoFrameCallback(capture);
    };
    video.requestVideoFrameCallback(capture);
  });
  await page.setInputFiles('#pick', files);
  await page.waitForFunction(() => !document.getElementById('load').disabled, undefined, {
    timeout: 42000,
  });
  const chapters = await page
    .locator('#chapters [data-key]')
    .evaluateAll((nodes) => nodes.map((n) => n.dataset.key));
  assert.equal(chapters.length, 10);
  let max = 0,
    count = 0;
  for (const name of chapters) {
    if (name === 'tabbar' && files.length === 3) continue;
    await page.click('[data-key="' + name + '"]');
    await page.waitForFunction(() => !document.getElementById('overlay').hidden);
    for (const button of await page.locator('#jump button').all()) {
      await button.click();
      await page.waitForFunction(
        () => {
          const video = document.getElementById('movie');
          return (
            !video.seeking &&
            Math.abs(window.decodedTime - Number(document.getElementById('seek').value) / 600) < 0.0008
          );
        },
        undefined,
        { timeout: 5000 }
      );
      const delta = await page.evaluate(() =>
        Math.abs(window.decodedTime - Number(document.getElementById('seek').value) / 600)
      );
      max = Math.max(max, delta);
      count++;
    }
  }
  assert.equal(count, files.length === 3 ? 57 : 64);
  assert.equal(external, 0);
  assert.deepEqual(errors, []);
  assert(max < 0.0008);
  console.log(
    key,
    chapters.length,
    'chapters,',
    count,
    'actual video frames, max error (ms)',
    (1000 * max).toFixed(5),
    ', external requests',
    external
  );
  await page.close();
});
