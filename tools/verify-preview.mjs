import check from 'node:assert/strict';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
async function verify(browser, key, offline) {
  const p = await browser.newPage({
    viewport: { width: 390, height: 838 },
    deviceScaleFactor: 1,
    hasTouch: true,
    colorScheme: offline ? 'dark' : 'light',
    offline,
  });
  const errors = [];
  p.setDefaultTimeout(6500);
  p.on('pageerror', (e) => errors.push(e.stack));
  p.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(url)) errors.push(r.url().slice(0, 80));
  });
  const cdp = await p.context().newCDPSession(p);
  const touch = (type, points = []) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const prefix = '.test-output/' + key + (offline ? '-offline' : '') + '-context';
  const fill = async (el) => {
    const b = await el.boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 4 };
  };
  try {
    await p.goto(offline ? pathToFileURL('dist/LiquidGlass-album.html').href : url + '/#album');
    await p.waitForFunction(() => document.querySelector('#album-pictures img')?.naturalWidth > 0);
    await p.evaluate(() => document.fonts.ready);
    const tiles = p.locator('#album-pictures [data-lg-photo]');
    const grid = p.locator('#album-pictures');
    const live = p.locator('.lg-menu-layer:popover-open[data-preview-layout]');
    const preview = p.locator('#album-preview');
    const viewer = p.locator('.lg-photo-view[open]');
    const opened = () =>
      p.waitForSelector('.lg-menu-layer:popover-open[data-preview-layout][data-state=open]');
    const closed = () => live.waitFor({ state: 'hidden' });
    const index = 1,
      tile = tiles.nth(index);
    const label = await tile.locator('img').getAttribute('alt');
    await grid.evaluate((el) => {
      const rect = (node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return [x, y, width, height, parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0];
      };
      window.capture = {};
      window.clickLog = [];
      for (const type of [
        'pointerdown',
        'pointerup',
        'click',
        'glasspreview',
        'glassopen',
        'glassclose',
      ])
        document.addEventListener(
          type,
          (e) =>
            clickLog.push(
              [
                e.type,
                e.pointerId,
                e.target.localName,
                e.target.id || e.target.className,
                e.clientX,
                e.clientY,
              ].map((s) => String(s).slice(0, 55))
            ),
          { capture: true }
        );
      el.addEventListener(
        'glasspreview',
        (e) => {
          capture.preview = rect(e.detail.preview);
        },
        { capture: true }
      );
      el.addEventListener('glassopen', (e) => {
        if (!e.detail.panel) capture.viewer = rect(document.querySelector('.lg-photo-current'));
      });
    });
    await touch('touchStart', [await fill(tile)]);
    await opened();
    await touch('touchEnd');
    check.equal(await preview.locator('img').getAttribute('alt'), label);
    check.equal(await viewer.count(), 0, 'long press must not also open the photo viewer');
    check.equal(await live.getAttribute('data-preview-layout'), 'column');
    check.equal(await grid.locator('[data-lg-preview-covered]').count(), 1);
    const checkPositions = async (row = false) => {
      const a = await preview.boundingBox(),
        b = await live.locator('.lg-morph-frame').boundingBox();
      const { width, height } = p.viewportSize();
      for (const el of [a, b])
        check(
          el.x >= 8 && el.y >= 8 && el.x + el.width <= width - 8 && el.y + el.height <= height - 8,
          JSON.stringify({ a, b })
        );
      check(
        row ? a.x + a.width < b.x || b.x + b.width < a.x : a.y + a.height < b.y,
        JSON.stringify({ a, b })
      );
    };
    await checkPositions();
    await p.screenshot({ path: prefix + '-held.png', caret: 'initial' });
    await preview.tap();
    await viewer.waitFor({ state: 'visible' });
    await closed();
    const pose = await p.evaluate(() => capture);
    check.ok(
      pose.preview && pose.viewer && pose.preview.every((n, i) => Math.abs(n - pose.viewer[i]) < 0.1),
      'Popup to viewer continuity ' + JSON.stringify(pose)
    );
    await writeFile(prefix + '.json', JSON.stringify(pose, null, 2));
    await p.waitForSelector('.lg-photo-view[data-state=open]');
    await p.keyboard.press('ArrowRight');
    const third = await tiles.nth(2).locator('img').getAttribute('alt');
    await p.waitForFunction((name) => document.querySelector('.lg-photo-current').alt === name, third);
    await p.keyboard.press('Escape');
    await viewer.waitFor({ state: 'hidden' });
    check.ok(await tiles.nth(2).evaluate((el) => document.activeElement === el));
    await tile.focus();
    await p.keyboard.press('Shift+F10');
    await opened();
    await p.keyboard.press('Tab');
    check.equal(await p.evaluate(() => document.activeElement.id), 'album-preview');
    await p.keyboard.press('Escape');
    await closed();
    check.ok(await tile.evaluate((el) => document.activeElement === el));
    check.equal(await grid.locator('[data-lg-preview-covered]').count(), 0);
    await tile.click({ button: 'right' });
    await opened();
    await p.setViewportSize({ width: 844, height: 380 });
    await p.waitForSelector('.lg-menu-layer:popover-open[data-preview-layout=row]');
    await p.waitForTimeout(610);
    await checkPositions(true);
    await p.screenshot({ path: prefix + '-wide.png', caret: 'initial' });
    await live.locator('[data-value=heart]').click();
    await closed();
    check.equal(await p.locator('#album [data-lg-accessory] strong').textContent(), label);
    await p.setViewportSize({ width: 390, height: 838 });
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await tile.scrollIntoViewIfNeeded();
    await tile.click({ button: 'right' });
    await opened();
    await p.mouse.click(3, 3);
    await closed();
    check.equal(await grid.locator('[data-lg-preview-covered]').count(), 0);
    check.deepEqual(errors, []);
    console.log(
      key,
      offline ? 'offline' : 'module',
      'preview hand-off, touch, selected thumbnail return, keyboard, rotation, actions and outside dismissal OK'
    );
  } catch (e) {
    console.error(
      errors,
      await p.evaluate(() => [
        document.activeElement.id,
        document.querySelector(':popover-open')?.dataset.state,
        window.clickLog,
      ])
    );
    await p.screenshot({ path: prefix + '-error.png' });
    throw e;
  } finally {
    await p.close();
  }
}
async function cleanup(browser) {
  const p = await browser.newPage();
  await p.goto(url + '/test/blank.html');
  await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
  const state = await p.evaluate(async () => {
    const { enhance, GlassMenu } = await import('/src/liquid-glass.js');
    const root = document.createElement('section');
    root.innerHTML =
      '<button data-lg="context" id="item" data-lg-preview="peek" aria-controls="panel">Item</button><div id="panel" hidden><button>Store</button></div><div id="peek" hidden>Content</div>';
    document.body.append(root);
    const original = root.innerHTML;
    const ui = enhance(root);
    const trigger = root.querySelector('#item');
    const ctx = ui.get(trigger);
    ctx.open();
    const mounted = ctx.layer.contains(root.querySelector('#peek'));
    let refused = false;
    try {
      new GlassMenu(document.createElement('button'), root.querySelector('#peek'));
    } catch (error) {
      refused = /already attached/.test(error.message);
    }
    ui.destroy();
    return [mounted, original, root.innerHTML, refused];
  });
  check(state[0]);
  check.equal(state[1], state[2]);
  check(state[3], 'a preview cannot be reused as a second menu');
  await p.evaluate(async () => {
    const { GlassMenu } = await import('/src/liquid-glass.js');
    document.body.innerHTML =
      '<main id="entries"><article><button id="inside">Entry</button></article></main><div hidden id="commands"><button>Action</button></div>';
    window.extra = new GlassMenu(
      document.querySelector('#entries'),
      document.querySelector('#commands'),
      {
        activation: 'context',
        contextTarget: 'article',
        glass: false,
      }
    );
  });
  await p.locator('#inside').focus();
  await p.keyboard.press('Shift+F10');
  await p.waitForSelector('.lg-menu-layer[data-state=open]');
  check.equal(await p.evaluate(() => getComputedStyle(document.querySelector('#entries')).opacity), '1');
  await p.keyboard.press('Escape');
  await p.waitForSelector(':popover-open', { state: 'hidden' });
  check.equal(await p.evaluate(() => document.activeElement.id), 'inside');
  await p.evaluate(() => extra.destroy());
  await p.close();
}
try {
  await browsers(async (browser, key) => {
    await verify(browser, key, false);
    if (!process.env.GLASS_MODULE_ONLY) await verify(browser, key, true);
    await cleanup(browser);
  });
} finally {
  server.close();
}
