import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';
import assert from 'node:assert/strict';
const { url, server } = await serve();
await mkdir('.test-output', { recursive: true });
async function run(browser, key, offline) {
  const p = await browser.newPage({
    viewport: offline ? { width: 390, height: 838 } : { width: 1220, height: 820 },
    colorScheme: offline ? 'dark' : 'light',
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  const errors = [],
    remote = [];
  p.on('pageerror', (e) => {
    errors.push(e.stack);
    console.error(e.stack);
  });
  p.on('request', (req) => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith(url)) remote.push(req.url());
  });
  p.setDefaultTimeout(5900);
  const cdp = await p.context().newCDPSession(p);
  const touch = (type, points = []) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([x, y], i) => ({ x, y, id: i + 2, radiusX: 3, radiusY: 3 })),
    });
  const shot = async (name) => {
    await p.waitForTimeout(140);
    await p.screenshot({
      path: '.test-output/' + key + '-album-' + (offline ? 'offline-' : '') + name + '.png',
      caret: 'initial',
    });
  };
  const v = p.viewportSize(),
    cx = Math.round(v.width / 2),
    cy = Math.round(v.height / 2);
  const home = p.locator('#album'),
    grid = p.locator('#album-pictures'),
    items = grid.locator('[data-lg-photo]');
  const active = '.lg-photo-view[open]',
    current = active + ' .lg-photo-current';
  const waitOpen = () => p.waitForSelector(active + '[data-state=open]');
  // Poll every frame. Locator backoff can let a native fling expire before
  // the first tap on the grid and miss the real interaction failure.
  const waitClose = () => p.waitForFunction(() => !document.querySelector('.lg-photo-view[open]'));
  const bar = home.locator('.lg-tab-bar');
  const chosen = () => bar.locator('[data-lg-accessory] strong').textContent();
  const action = home.locator('.lg-menu-layer:popover-open');
  const waitMenu = () => p.waitForSelector('#album .lg-menu-layer:popover-open[data-state=open]');
  const drag = async (dx, dy, cancel = false) => {
    await touch('touchStart', [[cx, cy]]);
    for (let i = 1; i <= 8; i++) await touch('touchMove', [[cx + (dx * i) / 8, cy + (dy * i) / 8]]);
    await touch(cancel ? 'touchCancel' : 'touchEnd');
  };
  try {
    if (offline) await p.context().setOffline(true);
    await p.goto(offline ? pathToFileURL(resolve('dist/LiquidGlass-album.html')).href : url + '/#album');
    await p.waitForFunction(
      () =>
        document.querySelectorAll('#album-pictures img').length === 16 &&
        Array.from(document.querySelectorAll('#album-pictures img')).every((i) => i.naturalHeight > 0)
    );
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(240);
    await shot('home');
    assert.equal(await p.locator('body>header').isVisible(), false);
    assert.ok(await home.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    assert.equal(await items.count(), 16);
    const first = await items.first().locator('img').getAttribute('alt');
    const second = await items.nth(1).locator('img').getAttribute('alt');
    await items.first().tap();
    await waitOpen();
    assert.equal(await p.getAttribute(current, 'alt'), first);
    await shot('photo');
    const size = () => p.locator(current).boundingBox();
    const orig = await size();
    await touch('touchStart', [
      [cx - 40, cy],
      [cx + 40, cy],
    ]);
    await touch('touchMove', [
      [cx - 84, cy],
      [cx + 84, cy],
    ]);
    await touch('touchEnd');
    assert.ok((await size()).width > orig.width * 1.65, 'pinch magnifies');
    await p.keyboard.press('0');
    assert.ok(Math.abs((await size()).width - orig.width) < 1);
    await p.mouse.dblclick(cx, cy, { delay: 48 });
    await p.waitForTimeout(480);
    assert.ok((await size()).width >= orig.width * 2, 'mouse double click zoom');
    await p.keyboard.press('0');
    for (let n = 0; n < 2; n++) {
      await touch('touchStart', [[cx, cy]]);
      await touch('touchEnd');
    }
    await p.waitForTimeout(480);
    assert.ok((await size()).width >= orig.width * 2, 'touch double tap zoom');
    await p.keyboard.press('0');
    await drag(-cx * 0.66, 3);
    await p.waitForFunction((name) => document.querySelector('.lg-photo-current').alt === name, second);
    assert.equal(await chosen(), second);
    const secondSize = await size();
    // Compare the exact pose within one cancel event. Some browsers
    // report (0,0) on touchCancel, far from the last live contact.
    for (const [dx, dy] of [
      [-88, 0],
      [0, 88],
    ]) {
      await p.evaluate(() => {
        const node = document.querySelector('.lg-photo-stage');
        const img = node.querySelector('.lg-photo-current');
        const sample = () => {
          const { x, y, width, height } = img.getBoundingClientRect();
          const tools = document.querySelector('.lg-photo-tools');
          return [x, y, width, height, parseFloat(img.style.borderRadius) || 0, +tools.style.opacity];
        };
        window.onCancelPose = {};
        node.addEventListener(
          'pointercancel',
          () => {
            onCancelPose.before = sample();
          },
          { capture: true, once: true }
        );
        node.addEventListener(
          'pointercancel',
          () => {
            onCancelPose.after = sample();
          },
          { once: true }
        );
      });
      await drag(dx, dy, true);
      const pose = await p.evaluate(() => onCancelPose);
      assert(pose.before && pose.after);
      assert.ok(
        pose.before.every((n, i) => Math.abs(n - pose.after[i]) < 0.03),
        'Viewer jumped at cancellation ' + JSON.stringify(pose)
      );
      await p.waitForFunction(
        ([left, top]) => {
          const b = document.querySelector('.lg-photo-current').getBoundingClientRect();
          return (
            Math.abs(b.x - left) < 0.1 &&
            Math.abs(b.y - top) < 0.1 &&
            document.querySelector('.lg-photo-peer').hidden
          );
        },
        [secondSize.x, secondSize.y]
      );
      assert.equal(await p.getAttribute(current, 'alt'), second);
    }
    await drag(0, 88, true);
    await p.waitForTimeout(420);
    assert.ok(await p.locator(current).isVisible());
    await drag(1, cy * 0.55);
    await waitClose();
    assert.equal(await items.nth(1).evaluate((el) => document.activeElement === el), true);
    // No delay or retry. A native fling eats the compatibility click even
    // though the button receives both pointerdown and pointerup.
    await home.locator('#album-more').evaluate((button) => {
      window.afterDismiss = [];
      for (const type of ['touchstart', 'touchend', 'click'])
        button.addEventListener(type, (event) => {
          if (event.isTrusted) window.afterDismiss.push(type);
        });
    });
    await home.locator('#album-more').tap();
    await waitMenu();
    assert.deepEqual(await p.evaluate(() => window.afterDismiss), ['touchstart', 'touchend', 'click']);
    await shot('menu');
    await action.getByText('排序', { exact: true }).first().click();
    await action.getByText('按名称', { exact: true }).click();
    await action.waitFor({ state: 'hidden' });
    assert.equal(await items.count(), 16);
    await home.locator('#album-more').tap();
    await waitMenu();
    await action.getByText('外观与布局', { exact: true }).click();
    const options = p.locator('#album-options');
    await options.waitFor({ state: 'visible' });
    await p.waitForTimeout(440);
    await shot('options');
    await options.locator('#album-columns').focus();
    await p.keyboard.press('ArrowRight');
    assert.equal(await options.locator('output').innerText(), (offline ? 3 : 5) + ' 张');
    await options.locator('#album-captions').click();
    assert.equal(await items.first().locator('span').isVisible(), false);
    await options
      .locator('#album-theme button')
      .nth(offline ? 1 : 2)
      .click();
    await p.waitForFunction(
      (mode) => document.documentElement.dataset.appearance === mode,
      offline ? 'light' : 'dark'
    );
    await options.getByRole('button', { name: '完成', exact: true }).click();
    await options.waitFor({ state: 'hidden' });
    const flow = home.locator('.album-flow');
    await flow.evaluate((el) => (el.scrollTop = 270));
    await p.waitForSelector('.album-foot [data-compact]');
    await p.waitForTimeout(560);
    await shot('scrolled');
    await flow.evaluate((el) => (el.scrollTop = 0));
    await p.waitForTimeout(600);
    await bar.locator('.lg-tab-find').tap();
    const search = bar.locator('input');
    await search.fill('海');
    const matches = await items.count();
    assert.ok(matches >= 1 && matches < 16);
    await search.press('Escape');
    await p.waitForTimeout(620);
    assert.equal(await items.count(), 16);
    const file = Buffer.from(
      PNG.sync.write({ width: 64, height: 48, data: Buffer.alloc(64 * 48 * 4, 255) })
    );
    const chooser = p.waitForEvent('filechooser');
    await home.locator('#album-add').tap();
    await (await chooser).setFiles([{ name: '本机小图.png', mimeType: 'image/png', buffer: file }]);
    await p.waitForFunction(() => document.querySelector('#album-pictures img')?.alt === '本机小图');
    assert.equal(await items.count(), 1);
    assert.match(await items.locator('img').getAttribute('src'), /^blob:/);
    await p.waitForTimeout(410);
    await shot('local');
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await items.first().tap();
    await waitOpen();
    await p.keyboard.press('Escape');
    await waitClose();
    await home.locator('#album-back').tap();
    await p.waitForSelector('#components:not([hidden])');
    assert.equal(await home.isVisible(), false);
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    console.log(
      key,
      offline ? 'offline' : 'module',
      'photos, pinch, swipe, cancellation, matched return, menus, settings, import, search, navigation OK'
    );
  } catch (error) {
    await shot('failure');
    console.error(
      errors,
      await p.evaluate(() => ({
        hash: location.hash,
        active: document.activeElement?.id,
        afterDismiss: window.afterDismiss,
        open: document.querySelector('dialog[open]')?.outerHTML.slice(0, 164),
        panel: document.querySelector(':popover-open')?.dataset.state,
      }))
    );
    throw error;
  } finally {
    await p.close();
  }
}
try {
  await browsers(async (b, k) => {
    await run(b, k, true);
    await run(b, k, false);
  });
} finally {
  server.close();
}
