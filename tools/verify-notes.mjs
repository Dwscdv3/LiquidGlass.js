// Exercise the actual embedded Notes screen, including releases outside
// its iframe. Check pixels as well as declarations: an isolated backdrop
// can report a perfectly valid filter while displaying a blank button.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
await browsers(async (browser, key) => {
  const page = await browser.newPage({
    viewport: { width: 1254, height: 843 },
    offline: true,
    hasTouch: true,
    colorScheme: 'dark',
  });
  page.setDefaultTimeout(8500);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(pathToFileURL(resolve('dist/LiquidGlass-phone.html')).href);
  await page.waitForSelector('body[data-ready]');
  const f = page.frames()[1];
  await f.evaluate(async () => {
    await document.fonts.ready;
    window.commands = [];
    document
      .querySelector('#more')
      .addEventListener('glassaction', (e) => commands.push(e.detail.value));
  });
  const live = async (scene) => {
    await page.click('[data-key=' + scene + ']');
    await page.click('#live');
    await page.waitForTimeout(425);
  };
  const point = async (selector) => {
    const b = await f.locator(selector).first().boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const open = () => f.waitForSelector('.lg-menu-layer:popover-open[data-state=open]');
  const closed = () => f.waitForSelector('.lg-menu-layer:popover-open', { state: 'hidden' });
  const frame = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const paused = async (sel) => {
    await f.waitForFunction((sel) => {
      const el = document.querySelector(sel);
      return (
        el &&
        !el.querySelector('[data-liquid-glass]').style.transform &&
        +el.querySelector('[data-glass-light]').style.opacity === 0 &&
        !el.closest('[data-lg-composing]')
      );
    }, sel);
    await frame();
  };
  const capture = async (sel) => {
    const b = await f.locator(sel).first().boundingBox();
    const clip = {
      x: Math.floor(b.x - 5),
      y: Math.floor(b.y - 5),
      width: Math.ceil(b.width + 10),
      height: Math.ceil(b.height + 10),
    };
    return PNG.sync.read(await page.screenshot({ clip })).data;
  };
  const check = async (sel, drags) => {
    await paused(sel);
    const before = await capture(sel);
    const [x, y] = await point(sel);
    let max = 0;
    for (const [dx, dy, menu] of drags) {
      await page.mouse.move(x, y);
      await page.mouse.down();
      if (menu) await open();
      await page.mouse.move(x + dx, y + dy);
      if (!menu) {
        await f.waitForFunction(
          ([sel, dx]) => {
            const face = document.querySelector(sel).querySelector('[data-liquid-glass]');
            const m = new DOMMatrix(getComputedStyle(face).transform);
            return m.a > m.d + 0.035 && Math.sign(dx) * m.e > 3;
          },
          [sel, dx]
        );
        const held = await f
          .locator(sel)
          .first()
          .evaluate((button) => {
            const m = (key) => new DOMMatrix(getComputedStyle(button.querySelector(key)).transform);
            const face = m('[data-liquid-glass]'),
              ink = m('[data-glass-content]');
            return [face.a, face.d, face.e, ink.a, ink.d, ink.e, button.getAttribute('aria-expanded')];
          });
        assert(
          held[0] > held[1] + 0.035 && Math.sign(dx) * held[2] > 3 && held[6] !== 'true',
          JSON.stringify(held)
        );
        assert(
          Math.abs(held[0] / held[1] - held[3] / held[4]) < 0.001 && Math.abs(held[2] - held[5]) < 0.12
        );
      }
      await page.mouse.up();
      if (menu) {
        await page.waitForTimeout(460);
        assert.equal(await f.getAttribute(sel, 'aria-expanded'), 'true');
        assert.equal(await f.locator('[data-lg-tracked],[data-lg-pressing]').count(), 0);
        await page.mouse.click(x - 254, y + 243);
      }
      await closed();
      await paused(sel);
      const after = await capture(sel);
      let changed = 0;
      for (let j = 0; j < before.length; j += 4) if (Math.abs(before[j] - after[j]) > 3) changed++;
      max = Math.max(max, changed);
      assert(changed < before.length * 0.002, sel + ' changed after cancelled press: ' + changed);
    }
    console.log(key, sel, drags.length, 'cancellations, max changed pixels', max);
  };
  await live('menu');
  await check('.lg-back', [
    [136, 62],
    [-90, -28],
    [220, 54],
  ]);
  await check('#more', [
    [-183, 35],
    [144, 18],
    [-158, 277, true],
    [126, 25, true],
  ]);
  assert.deepEqual(await f.evaluate(() => commands), []);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, p) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ id: 41, x: p[0], y: p[1] }] : [] });
  const trigger = await point('#more');
  const rest = await capture('#more');
  const restored = async (reason) => {
    await closed();
    await paused('#more');
    const after = await capture('#more');
    let changed = 0;
    for (let j = 0; j < rest.length; j += 4) if (Math.abs(rest[j] - after[j]) > 3) changed++;
    console.log(key, '#more', reason, 'pixels changed', changed);
    if (changed >= rest.length * 0.002)
      await page.screenshot({ path: '.test-output/' + key + '-notes-missing.png' });
    assert(changed < rest.length * 0.002, reason + ' did not restore the source: ' + changed);
  };
  await page.mouse.click(...trigger);
  await open();
  await page.mouse.click(trigger[0] - 254, trigger[1] + 243);
  await restored('outside tap');
  await touch('touchStart', trigger);
  await open();
  await touch('touchMove', [trigger[0] - 254, trigger[1] + 243]);
  await touch('touchEnd');
  await page.waitForTimeout(460);
  assert.equal(await f.getAttribute('#more', 'aria-expanded'), 'true');
  assert.deepEqual(await f.evaluate(() => commands), []);
  await page.touchscreen.tap(trigger[0] - 254, trigger[1] + 243);
  await restored('outside touch');
  await touch('touchStart', trigger);
  await touch('touchMove', [trigger[0] - 140, trigger[1] + 30]);
  await page.waitForTimeout(380);
  assert.equal(await f.getAttribute('#more', 'aria-expanded'), 'false');
  await touch('touchEnd');
  await paused('#more');
  await closed();
  for (const [i, name] of ['grid', 'select', 'attachments'].entries()) {
    if (i === 1) await touch('touchStart', trigger);
    else {
      await page.mouse.move(...trigger);
      await page.mouse.down();
    }
    await open();
    const selector = '#actions [data-value=' + name + ']';
    const pos = await point(selector);
    if (i === 1) await touch('touchMove', pos);
    else await page.mouse.move(...pos, { steps: 5 });
    await f.waitForSelector(selector + '[data-lg-tracked]');
    await page.waitForTimeout(290);
    const row = await f.locator(selector).boundingBox();
    const pill = await f.locator('.lg-menu-layer:popover-open .lg-menu-capsule').boundingBox();
    assert(Math.abs(row.y - pill.y) < 0.15 && Math.abs(row.height - pill.height) < 0.15);
    if (i === 1) await touch('touchEnd');
    else await page.mouse.up();
    await restored(name);
    assert.deepEqual(
      await f.evaluate(() => commands),
      ['grid', 'select', 'attachments'].slice(0, i + 1)
    );
  }
  await live('toolbar');
  await check('#create', [
    [-164, 50],
    [150, 60],
  ]);
  await check('#edit', [
    [-180, 38],
    [150, 73],
  ]);
  assert.deepEqual(errors, []);
  console.log(
    key,
    'Notes',
    await page.evaluate(() => (matchMedia('(dynamic-range: high)').matches ? 'HDR' : 'SDR')),
    'snap, drag, cancellation and return OK'
  );
  await page.close();
});
