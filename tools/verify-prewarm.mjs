import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { difference } from './rgb-difference.mjs';

await mkdir('.test-output', { recursive: true });
const { server, url } = await serve();
async function verify(browser, key, bundle, deviceScaleFactor) {
  const p = await browser.newPage({
    viewport: { width: 384, height: 620 },
    deviceScaleFactor,
    colorScheme: bundle ? 'dark' : 'light',
  });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(8000);
  await p.goto(url + '/test/blank.html');
  await p.addStyleTag({ url: url + (bundle ? '/dist' : '/src') + '/liquid-glass.css' });
  if (bundle) await p.addScriptTag({ url: url + '/dist/liquid-glass.global.js' });
  const now = Date.UTC(2026, 11, 23);
  await p.clock.install({ time: new Date(now) });
  await p.clock.pauseAt(new Date(now + 4096));
  await p.evaluate(async () => {
    const { prewarmGlass, GlassMenu } = window.LiquidGlassJS || (await import('/src/liquid-glass.js'));
    window.warm = prewarmGlass;
    document.body.style.cssText = 'margin:0;height:170vh';
    const loader = (window.loader = document.createElement('div'));
    // Keep this loader on its own layer. On Windows a first SVG backdrop
    // can switch unrelated text between subpixel and grayscale antialiasing.
    // Align the stripe boundaries to pixels at all tested densities.
    loader.style.cssText =
      'position:fixed;inset:0;z-index:999999;will-change:transform;transform:translateZ(0);background:repeating-linear-gradient(90deg,black 0 8px,white 8px 16px)';
    loader.innerHTML =
      '<button style="width:96px;height:48px">Start</button><div hidden><button>One</button></div>';
    document.body.append(loader);
    window.scrollTo(0, 37);
    const button = loader.firstElementChild;
    window.menu = new GlassMenu(button, button.nextElementSibling, { glass: false });
    button.focus({ preventScroll: true });
    window.fired = [];
    for (const type of ['glasschange', 'glassopen', 'glassclose', 'focusin', 'focusout', 'click'])
      document.addEventListener(type, () => fired.push(type), true);
    window.mounts = 0;
    window.probe = () => loader.querySelector(':scope > [inert][aria-hidden="true"]');
    const observer = new MutationObserver((records) => {
      for (const record of records) for (const el of record.addedNodes) if (el.inert) mounts++;
    });
    observer.observe(loader, { childList: true });
    window.state = () => ({
      focus: document.activeElement === button,
      clickable: document.elementFromPoint(20, 20) === button,
      scroll: [scrollX, scrollY, document.documentElement.scrollWidth],
      opened: menu.opened,
      events: [...fired],
      mounted: !!probe(),
    });
  });
  const baseline = await p.evaluate(() => state());
  assert(baseline.focus && baseline.clickable && !baseline.opened && !baseline.mounted);
  const capture = async () => PNG.sync.read(await p.screenshot()).data;
  const before = await capture();
  const check = async () => {
    assert.deepEqual(await p.evaluate(() => state()), baseline);
    assert.deepEqual(errors, []);
  };
  const result = () => p.evaluate(() => Promise.race([pending, 'pending with a paused clock']));
  const start = (theme = 'light') =>
    p.evaluate((theme) => {
      const c = (window.controller = new AbortController());
      window.pending = warm({ container: loader, theme, signal: c.signal });
    }, theme);
  const step = (ms) => p.clock.runFor(ms);
  const count = () => p.evaluate(() => mounts);

  await assert.rejects(
    p.evaluate(() => warm({ surfaces: ['other'] })),
    /menu or sheet/
  );
  await assert.rejects(
    p.evaluate(() => warm({ theme: 'other' })),
    /theme/
  );
  assert.equal(await p.evaluate(() => warm({ signal: AbortSignal.abort() })), false);
  assert.equal(await p.evaluate(() => warm({ container: document.createElement('div') })), false);
  assert.equal(await count(), 0);
  if (['webkit', 'firefox'].includes(key)) {
    assert.equal(await p.evaluate(() => warm()), false);
    await p.close();
    return;
  }

  await p.emulateMedia({ forcedColors: 'active' });
  await start();
  assert.equal(await result(), false);
  await p.emulateMedia({ forcedColors: 'none' });
  await check();

  // The initial two frames are reserved for painting the real loader.
  await start();
  await step(17);
  assert.equal(await count(), 0);
  await step(36);
  assert.equal(await p.evaluate(() => !!probe() && probe().shadowRoot === null), true);
  await p.evaluate(() => controller.abort());
  assert.equal(await result(), false);
  await check();
  // A container may be attached but still culled while its page is entering.
  for (const css of [
    'opacity: 0',
    'visibility: hidden',
    'display: none',
    'transform: translateX(-200vw)',
  ]) {
    await p.evaluate((css) => {
      const el = document.createElement('div');
      el.style.cssText = css;
      document.body.append(el);
      window.pending = warm({ container: el }).finally(() => el.remove());
    }, css);
    await step(96);
    assert.equal(await result(), false, css);
    await check();
  }
  // A native dialog can close without being removed. Do not complete
  // the remaining poses in its hidden subtree or suppress a later retry.
  await p.evaluate(() => {
    const d = (window.splash = document.createElement('dialog'));
    d.open = true;
    document.body.append(d);
    window.pending = warm({ container: d, theme: 'light' });
  });
  await step(160);
  assert.equal(await p.evaluate(() => !!splash.querySelector('[inert]')), true);
  await p.evaluate(() => splash.close());
  await step(80);
  assert.equal(await result(), false);
  assert.equal(await p.evaluate(() => splash.children.length), 0);
  await p.evaluate(() => splash.remove());
  await check();
  // A material change while sampling must not mark the old profile complete.
  await start();
  await step(96);
  await p.evaluate(() => loader.style.setProperty('--lg-blur-scale', '0.75'));
  await step(832);
  assert.equal(await result(), false);
  await p.evaluate(() => loader.style.removeProperty('--lg-blur-scale'));
  await check();
  // Removing the scratch host, e.g. in a renderer reconciliation, must
  // invalidate the attempt and allow an actual retry on the same profile.
  await start();
  await step(65);
  await p.evaluate(() => probe().remove());
  await step(65);
  assert.equal(await result(), false);
  await check();

  for (const type of ['wheel', 'pointerdown', 'keydown', 'pagehide', 'visibilitychange']) {
    await start();
    await step(65);
    await p.evaluate((name) => {
      const target = name === 'visibilitychange' ? document : window;
      target.dispatchEvent(new Event(name));
    }, type);
    // No more callbacks should be needed after a page is hidden.
    assert.equal(await result(), false, type);
    await check();
  }
  const prior = await count();
  await start();
  await p.evaluate(() => {
    const c = new AbortController();
    window.cancelled = warm({ container: loader, theme: 'light', signal: c.signal });
    window.shared = warm({ container: loader, surfaces: ['menu'], theme: 'light' });
    c.abort();
  });
  assert.equal(await p.evaluate(() => cancelled), false);
  // Sample the header, contact light and menu with the animation clock
  // stopped. A screenshot after the promise resolves would miss leakage.
  for (const ms of [49, 80, 224]) {
    await step(ms);
    assert.deepEqual(await p.evaluate(() => state()), { ...baseline, mounted: true });
    assert.equal(difference(before, await capture()).max, 0);
  }
  await step(640);
  assert.equal(await result(), true);
  assert.equal(await p.evaluate(() => shared), true);
  assert.equal(await count(), prior + 1);
  await check();
  assert.equal(difference(before, await capture()).max, 0);

  await start('dark');
  await step(65);
  await p.evaluate(() => controller.abort());
  assert.equal(await result(), false);
  await start();
  await step(832);
  assert.equal(await result(), true);
  assert.equal(await count(), prior + 2, 'A cancelled profile evicted a completed one');
  await check();
  await p.evaluate(() => {
    loader.style.setProperty('--lg-blur-scale', '0.5');
    window.pending = warm({ container: loader, theme: 'light', surfaces: ['sheet'] });
  });
  // The sheet-only path must also keep its nested scrollport out of
  // the page's scroll/focus chain and out of the loader's pixels.
  await step(49);
  assert.deepEqual(await p.evaluate(() => state()), { ...baseline, mounted: true });
  assert.equal(difference(before, await capture()).max, 0);
  await step(591);
  assert.equal(await result(), true);
  assert.equal(await count(), prior + 3, 'Material blur changed without invalidating the profile');
  await check();

  // Check real input while the loader is preparing an alternate theme.
  await start('dark');
  await step(136);
  await p.mouse.click(20, 20);
  assert.equal(await result(), false);
  await step(1008);
  assert.equal(await p.evaluate(() => menu.opened && !probe()), true);
  await start('dark');
  await step(1024);
  assert.equal(await result(), true);
  assert.equal(await p.evaluate(() => menu.opened && !probe()), true);
  await p.evaluate(() => menu.destroy());
  assert.deepEqual(errors, []);
  console.log(
    key,
    bundle ? 'global' : 'modules',
    deviceScaleFactor + 'x',
    'loading pixels, cancellation, retry and menu ownership OK'
  );
  await p.close();
}
// Verify the opt-in example with an actual top-layer, opaque loading
// dialog. Test normal completion offline and early entry over HTTP.
async function demo(browser, key, skip) {
  const p = await browser.newPage({
    viewport: skip === 'mouse' ? { width: 1100, height: 720 } : { width: 372, height: 734 },
    deviceScaleFactor: skip === 'tap' ? 3 : skip === 'mouse' ? 1.5 : 1,
    isMobile: skip === 'tap',
    hasTouch: skip === 'tap',
    colorScheme: skip ? 'dark' : 'light',
    offline: !skip,
  });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.text().includes('Glass warm-up skipped')) errors.push(m.text());
  });
  const now = Date.UTC(2026, 11, 23);
  await p.clock.install({ time: new Date(now) });
  await p.clock.pauseAt(new Date(now + 4096));
  await p.goto(
    skip ? url + '/?prewarm=1#components' : pathToFileURL('dist/LiquidGlass-loading.html').href
  );
  // Compare the real modal with and without the warm-up subtree. Drawing
  // the page behind the dialog must not expose content or change its text.
  const before = PNG.sync.read(await p.screenshot()).data;
  await p.clock.runFor(96);
  const dialog = p.locator('.loading-screen:modal');
  assert.equal(await dialog.locator(':scope > [inert]').count(), 1, errors.join('\n'));
  const box = await dialog.locator('button').boundingBox();
  assert(box && box.y >= 0 && box.y + box.height <= p.viewportSize().height);
  const during = await p.screenshot({
    path: '.test-output/' + key + '-loading-' + (skip || 'mobile') + '.png',
  });
  assert.equal(difference(before, PNG.sync.read(during).data).max, 0);
  if (skip === 'mouse') {
    const overflow = () =>
      dialog.evaluate((el) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight]);
    await p.setViewportSize({ width: 256, height: 420 });
    assert.deepEqual(await overflow(), [0, 0]);
    await p.setViewportSize({ width: 544, height: 228 });
    assert.deepEqual(await overflow(), [0, 0]);
    const label = await dialog.locator('#loading-label').boundingBox();
    const compact = await dialog.locator('button').boundingBox();
    assert(label && compact && label.y + label.height <= compact.y);
    assert(compact.y + compact.height <= p.viewportSize().height);
    await p.screenshot({ path: '.test-output/' + key + '-loading-compact.png' });
    await p.mouse.move(compact.x + 10, compact.y + 15);
    await p.mouse.down();
    // Even a long press cancels the work immediately. Leave the modal in
    // place while held so the release cannot reach another control.
    await p.clock.runFor(960);
    assert.equal(await dialog.locator(':scope > [inert]').count(), 0);
    assert.equal(await dialog.count(), 1);
    await p.mouse.up();
    await p.setViewportSize({ width: 1100, height: 720 });
  } else if (skip === 'tap') {
    // A modal removed on pointerdown used to deliver the compatibility
    // click to the control underneath, even though warm-up was cancelled.
    await p.evaluate(() => {
      window.targets = [];
      for (const name of ['pointerdown', 'pointerup', 'click'])
        document.addEventListener(
          name,
          (e) => targets.push(e.target.closest('.loading-screen') ? name : 'leaked ' + name),
          { capture: true, once: true }
        );
    });
    await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    assert.deepEqual(await p.evaluate(() => targets), ['pointerdown', 'pointerup', 'click']);
  } else if (skip === 'Escape') {
    await dialog.locator('button').focus();
    await p.keyboard.press('Escape');
  }
  await p.clock.runFor(skip ? 32 : 960);
  assert.equal(await p.locator('.loading-screen').count(), 0);
  assert.equal(await p.locator(':modal,:popover-open').count(), 0);
  await p.clock.resume();
  await p.locator('#menu-more').click({ delay: 62, timeout: 6000 });
  await p.waitForSelector('.lg-menu-layer[data-state=open]', { timeout: 6000 });
  assert.deepEqual(errors, []);
  await p.close();
}

try {
  await browsers(async (browser, key) => {
    await verify(browser, key, false, 1);
    await verify(browser, key, true, 1.5);
    if (!['webkit', 'firefox'].includes(key)) {
      // Verify the masked scrollport and clipped image in both builds.
      await verify(browser, key, true, 2);
      await verify(browser, key, false, 3);
      for (const skip of ['mouse', 'tap', 'Escape', false]) await demo(browser, key, skip);
    }
  });
} finally {
  server.close();
}
