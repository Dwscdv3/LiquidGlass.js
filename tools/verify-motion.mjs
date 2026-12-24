import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';
import assert from 'node:assert/strict';

const { server, url } = await serve();
const dir = '.test-output/';
await mkdir(dir, { recursive: true });
const close = (a, b, tolerance = 1) =>
  assert.ok(Math.abs(a - b) < tolerance, 'expected ' + b + ' ± ' + tolerance + ', got ' + a);
const wait = (p, ms) => p.waitForTimeout(ms);
const center = async (element) => {
  const b = await element.boundingBox();
  return [b.x + b.width / 2, b.y + b.height / 2];
};
const light = (element) =>
  element.locator('[data-glass-light]').evaluate((l) => Number(l.style.opacity));
const matrix = (element) =>
  element.locator('[data-liquid-glass]').evaluate((el) => {
    const { a, b, c, d, e, f } = new DOMMatrix(el.style.transform || undefined);
    return [a, b, c, d, e, f];
  });

async function stripes(browser, key, scale) {
  const p = await browser.newPage({ viewport: { width: 960, height: 320 }, deviceScaleFactor: scale });
  await p.clock.install();
  await p.goto(url + '/test/pull.html');
  await p.waitForFunction(() => window.glass);
  await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now() + 1200)));
  const deltas = {};
  const host = p.locator('#glass'),
    anchor = await host.boundingBox();
  const compare = async (name, ms) => {
    await p.clock.runFor(ms);
    assert.deepEqual(await host.boundingBox(), anchor);
    const shot = PNG.sync.read(
      await p.screenshot({ path: dir + key + '-pull-' + scale + '-' + name + '.png' })
    );
    const half = shot.width / 2;
    // The first row is bare background. A one-level difference in a single
    // raster tile here can change the mean even when the glass is at rest.
    assert.deepEqual(
      shot.data.subarray(0, half * 4),
      shot.data.subarray(half * 4, shot.width * 4),
      name + ' has inconsistent reference stripes'
    );
    assert.ok(shot.data[6 * scale * 4] - shot.data[0] > 220, name + ' lost stripe contrast');
    let sum = 0,
      count = 0;
    for (let y = 0; y < shot.height; y++)
      for (let x = 0; x < half; x++) {
        const i = (y * shot.width + x) * 4;
        const delta = Math.abs(shot.data[i] - shot.data[i + half * 4]);
        sum += delta;
        if (delta > 60) count++;
      }
    const mean = +(sum / (half * shot.height)).toFixed(2);
    deltas[name] = [mean, Math.round(count / (scale * scale))];
    // The aperture occupies ~13% of the full half-frame including margins.
    assert.ok(
      mean > 2 && count > 1600 * scale * scale,
      name + ' lost refraction: ' + JSON.stringify(deltas)
    );
  };
  await compare('idle', 180);
  await p.mouse.move(240, 160);
  await p.mouse.down();
  await compare('press', 240);
  for (const [dx, dy, dir] of [
    [156, 0, 'right'],
    [-145, 0, 'left'],
    [0, -116, 'up'],
    [0, 115, 'down'],
    [125, -95, 'diagonal'],
  ]) {
    await p.mouse.move(240 + dx, 160 + dy, { steps: 5 });
    await compare(dir, 310);
    const [a, b, c, d, x, y] = await matrix(host);
    if (dx) assert.ok(Math.sign(dx) * x > 3 && Math.abs(x) < 26, dir + ' x offset');
    if (dy && !dx) assert.ok(Math.sign(dy) * y > 2.7 && Math.abs(y) < 21, dir + ' y offset');
    if (dx && dy) {
      // 216×104 lies between the circular and 116:44 responses.
      // At this angle the axes nearly balance. The face stays level.
      close(x, 7.2366, 0.08);
      close(y, -2.4803, 0.08);
      close(a, 1.08455, 0.001);
      close(d, 1.07004, 0.001);
    }
    if (!dy) assert.ok(a > d + 0.06, dir + ' horizontal');
    if (!dx) assert.ok(d > a + 0.06, dir + ' vertical');
    assert.deepEqual([b, c], [0, 0], dir + ' stays level');
    if (dx && dy) assert.ok(a > d && d > 1, 'diagonal pull still stretches');
  }
  await p.mouse.up();
  // Identity at a spring zero crossing doesn't mean the layer has
  // returned to rest. Let all the oscillators finish, then insist on
  // exact equality including the refraction, not just the transform.
  await p.clock.runFor(1360);
  assert(
    await p.evaluate(
      () => !glass.face && glass.root.style.transform === '' && glass.refractionGain === 1
    )
  );
  await compare('released', 64);
  assert.deepEqual(deltas.idle, deltas.released);
  await p.close();
  return deltas;
}

async function demo(browser, key, scale) {
  const page = await browser.newPage({
    viewport: { width: 1340, height: 930 },
    deviceScaleFactor: scale,
  });
  page.setDefaultTimeout(8000);
  const errors = [],
    requests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(url)) requests.push(r.url());
  });
  await page.goto(
    scale === 1 ? url + '/#motion' : pathToFileURL(resolve('dist/LiquidGlass-motion.html')).href
  );
  const loc = (q) => page.locator(q);
  const share = loc('#share'),
    play = loc('#stretch'),
    dot = loc('#merge-dot'),
    main = loc('#merge-main');
  const tabs = loc('#tabs'),
    selector = tabs.locator('[data-glass-selector]');
  await share.waitFor();
  await page.evaluate(() => document.fonts.ready);
  // The diagonal CSS gradient can be dithered differently on a compositor
  // tile boundary (±2 sRGB codes even *outside* the lens). Rasterize the
  // grid only once over the unmodified wallpaper. Keep strict byte equality
  // for the full button, its surroundings and the restored backdrop.
  const tile = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 19;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1b275a55';
    ctx.fillRect(0, 0, 19, 19);
    ctx.fillStyle = '#fff9';
    ctx.fillRect(0, 0, 1, 19);
    ctx.fillRect(0, 18, 19, 1);
    return c.toDataURL();
  });
  await page.addStyleTag({
    content: '.motion-stage[data-grid]::before{background:url("' + tile + '") 0 0/19px 19px}',
  });
  await wait(page, 250);
  const result = {};
  const area = await loc('.motion-stage').boundingBox();
  const shot = async (name) => {
    if (scale === 1) await page.screenshot({ path: dir + key + '-' + name + '.png', clip: area });
  };
  assert.equal(await loc('#clips button').count(), 12);
  assert.equal(await loc('video').getAttribute('src'), null);
  await loc('#motion-grid').click();
  const anchor = await share.boundingBox();
  const [x, y] = await center(share);
  await page.mouse.move(0, 0);
  await wait(page, 360);
  const region = { x: Math.floor(x) - 68, y: Math.floor(y) - 62, width: 136, height: 124 };
  const rest = await page.screenshot({ clip: region });
  await page.mouse.move(x, y);
  await wait(page, 200);
  assert.deepEqual(
    Buffer.compare(rest, await page.screenshot({ clip: region })),
    0,
    'hover changed the face'
  );
  await page.mouse.down();
  await page.waitForFunction(
    () =>
      Math.abs(
        new DOMMatrix(document.querySelector('#share [data-liquid-glass]').style.transform || undefined)
          .a -
          94 / 78
      ) < 0.00001
  );
  const held = await matrix(share);
  close(held[0], 94 / 78, 0.001);
  close(held[3], 94 / 78, 0.001);
  assert.ok((await light(share)) > 0);
  assert.equal(await light(play), 0);
  await shot('press-share');
  await page.mouse.move(x + 110, y, { steps: 8 });
  await wait(page, 450);
  const pulled = await matrix(share);
  close(pulled[0], 1.3184, 0.01);
  close(pulled[3], 1.1193, 0.01);
  close(pulled[4], 11.634, 0.12);
  assert.deepEqual(await share.boundingBox(), anchor);
  const box = await share.locator('[data-glass-content]').boundingBox();
  close(box.x + box.width / 2 - x, pulled[4], 0.2);
  const ink = await share.locator('[data-glass-content]').evaluate((el) => {
    const { a, b, c, d } = new DOMMatrix(getComputedStyle(el).transform);
    return [a / d, b, c];
  });
  close(ink[0], pulled[0] / pulled[3], 0.001);
  assert.deepEqual(ink.slice(1), [0, 0]);
  await shot('held-share');
  await wait(page, 460);
  assert.deepEqual(await matrix(share), pulled, 'must hold still even when contact stops outside');
  await page.mouse.up();
  await page.waitForFunction(() => {
    const button = document.querySelector('#share');
    return (
      !button.querySelector('[data-liquid-glass]').style.transform &&
      !Number(button.querySelector('[data-glass-light]').style.opacity) &&
      !button.querySelector('[data-lg-glyph]')
    );
  });
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  assert.deepEqual(await matrix(share), [1, 0, 0, 1, 0, 0]);
  assert.equal(await light(share), 0);
  assert.equal(Buffer.compare(rest, await page.screenshot({ clip: region })), 0, 'rest did not recover');
  result.share = { held, pulled };
  await share.focus();
  await page.keyboard.down('Space');
  await wait(page, 210);
  assert.ok((await light(share)) > 0);
  await page.keyboard.up('Space');
  await wait(page, 700);
  await loc('#motion-grid').click();
  const neck = async () =>
    loc('[data-glass-group]').evaluate(async (root) => {
      const pane = Array.from(root.children).find((el) => el.style.backdropFilter);
      const source = pane.style.maskImage.split('"')[1];
      const img = new Image();
      img.src = source;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const l = document.querySelector('#merge-main').getBoundingClientRect(),
        r = document.querySelector('#merge-dot').getBoundingClientRect();
      const rect = root.getBoundingClientRect(),
        x = (((l.right + r.left) / 2 - rect.left) * canvas.width) / rect.width;
      return ctx.getImageData(x, canvas.height / 2, 1, 1).data[3];
    });
  const joined = await neck();
  assert.equal(joined, 255);
  await shot('connected');
  await main.click();
  await wait(page, 690);
  const apart = await neck();
  assert.equal(apart, 0);
  await shot('detached');
  const [dx, dy] = await center(dot);
  await page.mouse.move(dx, dy);
  await page.mouse.down();
  await page.mouse.move(dx - 26, dy, { steps: 10 });
  await wait(page, 220);
  assert.ok((await light(dot)) > 0);
  assert.equal(await light(main), 0);
  await page.mouse.up();
  await wait(page, 600);
  assert.ok(+(await loc('#join-gap').inputValue()) <= 12);
  assert.equal(await neck(), 255);
  result.neck = { joined, apart };
  const buttons = tabs.locator('button');
  const [tx, ty] = await center(buttons.nth(1));
  await page.mouse.move(tx, ty);
  await page.mouse.down();
  await page.waitForFunction(() => {
    const s = document.querySelector('#tabs [data-glass-selector]');
    return +s.style.opacity === 1 && Math.abs(s.getBoundingClientRect().height - 78) < 0.05;
  });
  const bounds = await selector.boundingBox();
  close(bounds.width, 78 + (109 - 64) * 1.054, 0.1);
  close(bounds.height, 78, 0.1);
  await page.mouse.move(tx + 106, ty, { steps: 7 });
  await wait(page, 400);
  assert.equal(await buttons.nth(2).getAttribute('aria-pressed'), 'true');
  close((await center(selector))[0], tx + 106, 2);
  await shot('held-tab');
  await page.mouse.up();
  await page.waitForFunction(
    () => +document.querySelector('#tabs [data-glass-selector]').style.opacity === 0
  );
  assert.equal(await selector.evaluate((el) => +el.style.opacity), 0);
  await buttons.nth(2).focus();
  await page.keyboard.press('Home');
  assert.equal(await buttons.nth(0).getAttribute('aria-pressed'), 'true');
  await selector.evaluate((el) => {
    window.maxSelector = 0;
    window.tapObserver = new MutationObserver(
      () => (window.maxSelector = Math.max(window.maxSelector, +el.style.opacity))
    );
    window.tapObserver.observe(el, { attributes: true, attributeFilter: ['style'] });
  });
  await buttons.nth(1).click();
  await page.waitForFunction(() => window.maxSelector > 0.75);
  await page.evaluate(() => window.tapObserver.disconnect());
  await wait(page, 620);
  result.lens = { width: bounds.width, height: bounds.height };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await wait(page, 120);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 90, y + 32);
  await wait(page, 90);
  assert.deepEqual(await matrix(share), [1, 0, 0, 1, 0, 0]);
  assert.ok((await light(share)) > 0);
  await page.mouse.up();
  assert.equal(await light(share), 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await loc('#motion-reset').click();
  await loc('#code').click();
  assert.match(await loc('#sample').innerText(), /GlassTabs/);
  await loc('#close').click();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 840 });
    await wait(page, 260);
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'mobile overflow'
    );
    if (width === 390 && scale === 1)
      await page.screenshot({ path: dir + key + '-motion-mobile.png', fullPage: true });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  await page.close();
  return result;
}
try {
  await browsers(async (browser, key) => {
    const report = { browser: key, version: browser.version(), runs: [] };
    for (const scale of [1, 2]) {
      const deltas = await stripes(browser, key, scale);
      console.log(key, scale, deltas);
      const ui = await demo(browser, key, scale);
      console.log(key, scale, ui);
      report.runs.push({ scale, deltas, ...ui });
    }
    await writeFile(dir + key + '-motion.json', JSON.stringify(report, null, 2));
  });
} finally {
  server.close();
}
