// Real keyboard and pointer events with only synthetic works and media.
// Pause the shared WAAPI track so this also tests frames slower than the CPU.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { waitForStartup } from './gallery-checks.mjs';
import { galleryFixture, galleryOrigin, routeGallery } from './gallery-fixture.mjs';

const channels = process.argv.slice(2);
if (!channels.length) channels.push('chrome', 'msedge');
await mkdir('.test-output', { recursive: true });

// At the edge of a cached API page the next button is temporarily disabled.
// Completing the adjacent request must enable it without reloading the image.
async function pageBoundary(browser) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    reducedMotion: 'reduce',
    offline: true,
    serviceWorkers: 'block',
  });
  const fixture = galleryFixture(true),
    errors = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => errors.push(e.message));
  const { media } = await routeGallery(page, fixture, errors);
  const release = Promise.withResolvers();
  await page.route(
    (url) => url.pathname === '/api/records' && Number(url.searchParams.get('offset')) > 0,
    async (route) => {
      await release.promise;
      await route.fallback();
    }
  );
  try {
    await page.goto(galleryOrigin);
    await waitForStartup(page);
    await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth > 0);
    // Four separate activations in one task, before even a cached image
    // can be presented. Leaving the first work must enable reverse at once.
    assert.deepEqual(
      await page.evaluate(async () => {
        await openLightbox(recordAt(0), null);
        const route = [];
        for (const id of ['lbNext', 'lbNext', 'lbPrev', 'lbPrev']) {
          document.getElementById(id).click();
          route.push(lb.record._idx);
        }
        return route;
      }),
      [1, 2, 1, 0]
    );
    await page.waitForFunction(() =>
      document.getElementById('lbImage').src.includes('/api/full/' + recordAt(0).pid + '/')
    );
    assert.ok(await page.locator('#lbPrev').isDisabled());
    const pid = await page.evaluate(async () => {
      const last = recordAt(PAGE_SIZE - 1);
      await openLightbox(last, null);
      return last.pid;
    });
    const next = page.locator('#lbNext');
    await page.waitForFunction(() => document.getElementById('lbImage').naturalWidth > 0);
    assert.ok(await next.isDisabled());
    const original = await page.locator('#lbImage').getAttribute('src');
    release.resolve();
    await page.waitForFunction(() => recordAt(PAGE_SIZE)?.pid);
    assert.ok(await next.isEnabled(), 'adjacent page loaded but the forward arrow stayed disabled');
    assert.equal(await page.locator('#lbImage').getAttribute('src'), original);
    assert.equal(media.filter(([, path]) => path === '/api/full/' + pid + '/0').length, 1);
    await next.tap();
    await page.waitForFunction(() =>
      document.getElementById('lbImage').src.includes('/api/full/' + recordAt(PAGE_SIZE).pid + '/')
    );
    assert.deepEqual(errors, []);
  } finally {
    release.resolve();
    await page.close();
  }
}
// Keep real controls mounted through a page or work change. Force replies to
// arrive in the wrong order, including an error after leaving the old work.
async function mediaTray(browser, glass) {
  const page = await browser.newPage({
    viewport: { width: 1376, height: 850 },
    offline: true,
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(6000);
  const fixture = galleryFixture(),
    errors = [],
    reads = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const r of fixture.data('/api/records').items.slice(0, 2))
    Object.assign(r, { pages: 3, localPages: [0, 1, 2] });
  const { media } = await routeGallery(page, fixture, errors);
  const desc = Promise.withResolvers();
  const next = Promise.withResolvers();
  const late = Promise.withResolvers();
  const work = Promise.withResolvers();
  await page.route('**/api/description/10000', async (route) => {
    await desc.promise;
    await route.fulfill({ json: { description: '简介延迟到达' } });
  });
  await page.route(/\/api\/media\/\d+\/\d+$/, async (route) => {
    const id = new URL(route.request().url()).pathname.slice('/api/media/'.length);
    reads.push(id);
    if (id === '10000/1') await next.promise;
    if (id === '10000/2') await late.promise;
    if (id === '10001/0') await work.promise;
    if (id === '10000/2' || id === '10001/1')
      return route.fulfill({ status: 500, json: { error: '模拟读取失败' } });
    const original = id !== '10000/1';
    return route.fulfill({ json: { hasOriginal: original, hasCompressed: !original } });
  });
  const box = page.locator('[data-media-box]');
  const check = async (version, action) => {
    await page.waitForSelector('[data-media-box]:not([inert]) [data-media-action="' + action + '"]');
    const selected = box.locator('[data-media-version].on[aria-pressed=true]');
    assert.equal(await selected.getAttribute('data-media-version'), version);
    assert.equal(await box.locator('[data-media-version][aria-pressed=false]:not(.on)').count(), 1);
    assert.equal(
      await box.locator('.media-actions button').innerText(),
      action === 'compress' ? '重新压缩…' : '下载原图'
    );
    assert.equal(await box.locator('[data-media-version].lg-button').count(), 0);
    const segment = box.getByRole('group', { name: '图片版本' });
    assert.equal(await segment.locator('button[data-media-version]').count(), 2);
    assert.equal(await segment.locator('[data-glass-inset]').count(), glass ? 1 : 0);
    if (glass) {
      assert.ok(
        await segment.evaluate((host, version) => {
          const control = LiquidGlassJS.controlFor(host);
          return (
            control instanceof LiquidGlassJS.GlassSegment &&
            control.buttons[control.selected].dataset.mediaVersion === version
          );
        }, version)
      );
    }
  };
  try {
    await page.goto(galleryOrigin + (glass ? '' : '/?glass=off'));
    await waitForStartup(page);
    await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth > 0);
    await page.locator('.card .frame').first().click();
    await check('orig', 'compress');
    assert.equal(await box.locator('[data-media-action=delete-orig]').count(), 1);
    if (glass) {
      // Only the quiet controls on the solid tray can skip their backdrop.
      // A bright photo can show through the inspector. Its top actions
      // still need the local reflection, just like the arrows over the photo.
      if (await page.locator('#lbMore').count()) {
        const group = page.locator('.lb-actions > .lg-tool');
        assert.deepEqual(
          await group.locator('[data-lg-icon]').evaluateAll((nodes) => nodes.map((el) => el.id)),
          ['lbCompare', 'lbCopy', 'lbShare', 'lbMore']
        );
        assert.equal(await group.locator('[data-liquid-glass]').count(), 1);
      }
      const optics = await page.evaluate(() => {
        const buttons = document.querySelectorAll('.media-box .lg-button');
        const idle = [...buttons].every((button) => {
          const rim = getComputedStyle(button.querySelector('[data-glass-rim]'));
          return (
            rim.display !== 'none' &&
            rim.maskImage !== 'none' &&
            getComputedStyle(button.querySelector('[data-glass-pane]')).backdropFilter === 'none'
          );
        });
        const live = ['lbNext', 'lbShare', 'lbCopy', 'lbClose'].filter((id) => {
          const button = document.getElementById(id);
          const host = button.closest('.lg-tool') || button;
          return getComputedStyle(
            host.querySelector(':scope > [data-liquid-glass] > [data-glass-pane]')
          ).backdropFilter.includes('url(');
        });
        return { count: buttons.length, idle, live };
      });
      assert.deepEqual(optics, {
        count: 1,
        idle: true,
        live: ['lbNext', 'lbShare', 'lbCopy', 'lbClose'],
      });
    }
    const orig = await box.locator('[data-media-version=orig]').elementHandle();
    const primary = await box.locator('.media-actions button').elementHandle();
    desc.resolve();
    await page.locator('#lbPanelBody').getByText('简介延迟到达').waitFor();
    const title = await page.locator('#lbPanelBody h3').elementHandle();
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector('[data-media-box][inert]');
    assert.equal(await box.locator('[data-media-action^=delete]').count(), 0);
    // Scripted clicks bypass native inert. Even those must not start a job.
    await box.locator('[data-media-version=compressed]').evaluate((button) => button.click());
    next.resolve();
    await check('compressed', 'original');
    assert.ok(await title.evaluate((el) => el.isConnected));
    assert.equal(await box.locator('[data-media-action=delete-compressed]').count(), 1);
    const failed = page.waitForResponse(/\/api\/media\/10000\/2$/);
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector('[data-media-box][inert]');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => String(lb.record.pid) === '10001' && lb.index === 0);
    late.resolve();
    await (await failed).finished();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.ok(await box.evaluate((node) => node.inert));
    work.resolve();
    await check('orig', 'compress');
    for (const element of [orig, primary]) assert.ok(await element.evaluate((el) => el.isConnected));
    assert.ok(await title.evaluate((el) => !el.isConnected));
    assert.deepEqual(reads, ['10000/0', '10000/1', '10000/2', '10001/0']);
    await page.keyboard.press('ArrowDown');
    await box.getByText('读取失败').waitFor();
    assert.equal(await box.evaluate((node) => node.inert), false);
    await page.keyboard.press('ArrowUp');
    await check('orig', 'compress');
    // A held button shall not become the next page's button on release.
    const button = box.locator('[data-media-version=compressed]');
    const held = await button.elementHandle();
    await button.hover();
    await page.mouse.down();
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => String(lb.record.pid) === '10000');
    await check('orig', 'compress');
    await page.mouse.up();
    assert.equal(await held.evaluate((el) => el.isConnected), false);
    assert.deepEqual(reads.slice(4), ['10001/1', '10001/0', '10000/0']);
    // Same page, but a delayed version read changes the primary action.
    // Pressing "compress" must not activate "download" on release.
    await page.route(
      '**/api/media/10000/0',
      (route) => route.fulfill({ json: { hasOriginal: false, hasCompressed: true } }),
      { times: 1 }
    );
    const action = box.locator('.media-actions button');
    const down = await action.elementHandle();
    await action.hover();
    await page.mouse.down();
    await page.evaluate(() => renderMediaBox(lb.record, lb.index));
    await check('compressed', 'original');
    await page.mouse.up();
    assert.equal(await down.evaluate((el) => el.isConnected), false);
    assert.equal(reads.length, 7);
    assert.equal(
      media.filter(([method, url]) => method !== 'GET' && url.startsWith('/api/media/')).length,
      0
    );
    assert.deepEqual(errors, []);
    console.log('Media tray reuse, late responses, release across pages OK, glass', glass);
  } finally {
    for (const gate of [desc, next, late, work]) gate.resolve();
    await page.close();
  }
}

async function versionSelection(browser, channel, width) {
  const touch = width < 400;
  const page = await browser.newPage({
    viewport: { width, height: 850 },
    offline: true,
    serviceWorkers: 'block',
    hasTouch: touch,
  });
  page.setDefaultTimeout(7000);
  const fixture = galleryFixture(touch);
  const errors = [],
    sources = [],
    writes = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/full/') && url.searchParams.has('v'))
      sources.push(url.searchParams.get('v'));
  });
  await routeGallery(page, fixture, errors);
  const both = { hasOriginal: true, origBytes: 2637921, hasCompressed: true, avifBytes: 461440 };
  let files = both;
  let delayed = false;
  const release = Promise.withResolvers();
  await page.route('**/api/media/10000/0', (route) =>
    files
      ? route.fulfill({ json: files })
      : route.fulfill({ status: 503, json: { error: '模拟媒体离线' } })
  );
  await page.route(/\/api\/media\/(original|compress)$/, async (route) => {
    writes.push(new URL(route.request().url()).pathname);
    if (delayed) await release.promise;
    await route.fulfill({ status: 503, json: { error: '模拟任务失败' } });
  });
  const track = page.getByRole('group', { name: '图片版本' });
  const original = track.locator('[data-media-version=orig]');
  const compressed = track.locator('[data-media-version=compressed]');
  const choose = (button) => (touch ? button.tap() : button.click());
  const settled = async (version) => {
    await page.waitForFunction((version) => {
      const host = document.querySelector('.media-seg');
      const image = document.querySelector('#lbImage');
      if (
        !host ||
        host.dataset.lgLifted ||
        lb.pendingVersion ||
        !image.complete ||
        image.currentSrc !== image.src ||
        !image.naturalWidth
      )
        return false;
      const control = LiquidGlassJS.controlFor(host);
      return (
        control?.buttons[control.selected]?.dataset.mediaVersion === version &&
        host.querySelector('.on[aria-pressed=true]')?.dataset.mediaVersion === version
      );
    }, version);
    assert.equal(await page.evaluate(() => String(lb.record.pid) + '/' + lb.index), '10000/0');
  };
  try {
    await page.goto(galleryOrigin);
    await waitForStartup(page);
    await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth > 0);
    await page.locator('.card .frame').first().click();
    await page.waitForSelector('.lg-photo-transfer', { state: 'detached' });
    await settled('orig');
    await track.scrollIntoViewIfNeeded();
    const host = await track.elementHandle();
    const left = await original.boundingBox(),
      right = await compressed.boundingBox();
    assert.ok(left.height >= (touch ? 44 : 34) && Math.abs(left.width - right.width) < 1);
    await page.screenshot({ path: `.test-output/${channel}-gallery-version-${width}.png` });
    await choose(original);
    await settled('orig');
    assert.deepEqual(sources, []);
    if (touch) {
      await choose(compressed);
    } else {
      // Commit exactly once, on release. Preview and cancellation never load anything.
      await original.hover();
      await page.mouse.down();
      await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2, { steps: 6 });
      assert.equal(await compressed.getAttribute('aria-pressed'), 'true');
      assert.equal(await original.evaluate((button) => button.classList.contains('on')), true);
      assert.deepEqual(sources, []);
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      await page.mouse.up();
      await settled('orig');
      assert.deepEqual(sources, []);
      await original.hover();
      await page.mouse.down();
      await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2, { steps: 6 });
      await page.mouse.up();
    }
    await settled('compressed');
    assert.deepEqual(sources, ['compressed']);
    assert.ok(await host.evaluate((node) => node.isConnected));
    if (touch) {
      await choose(original);
      await settled('orig');
      assert.deepEqual(sources, ['compressed', 'orig']);
    } else {
      assert.equal(await track.locator(':focus').count(), 0);
      await compressed.focus();
      await page.keyboard.press('ArrowLeft');
      await settled('orig');
      assert.ok(await original.evaluate((node) => node.matches(':focus')));
      await page.keyboard.press('End');
      await settled('compressed');
      await page.keyboard.press('Home');
      await settled('orig');
      assert.deepEqual(sources, ['compressed', 'orig', 'compressed', 'orig']);

      files = null;
      await choose(compressed);
      await page.locator('#toast').filter({ hasText: '模拟媒体离线' }).waitFor();
      await settled('orig');
      assert.equal(await track.locator(':focus').count(), 0);
      files = { hasOriginal: true, hasCompressed: false };
      await choose(compressed);
      await page.locator('#toast').filter({ hasText: '模拟任务失败' }).waitFor();
      await settled('orig');
      assert.deepEqual(writes, ['/api/media/compress']);
      assert.equal(await page.locator('.media-progress').count(), 0);
      assert.deepEqual(sources, ['compressed', 'orig', 'compressed', 'orig']);
      // A delayed download cannot undo a newer selection or submit twice.
      files = { hasOriginal: false, hasCompressed: true };
      await choose(compressed);
      await settled('compressed');
      delayed = true;
      const request = page.waitForRequest('**/api/media/original');
      await choose(original);
      await request;
      await choose(original);
      await choose(compressed);
      await settled('compressed');
      const response = page.waitForResponse('**/api/media/original');
      release.resolve();
      await (await response).finished();
      await settled('compressed');
      assert.deepEqual(writes, ['/api/media/compress', '/api/media/original']);
      assert.deepEqual(sources, ['compressed', 'orig', 'compressed', 'orig', 'compressed']);
      assert.equal(await page.locator('.media-progress').count(), 0);
      assert.ok(await host.evaluate((node) => node.isConnected));
    }
    assert.deepEqual(errors, []);
    console.log(channel, width, 'version selection OK');
  } finally {
    release.resolve();
    await page.close();
  }
}

// Real video frames exercise native controls and teardown. Encode a short
// silent test pattern locally so the fixture never needs a codec binary.
async function testMovie(page) {
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1152;
    canvas.height = 648;
    const ctx = canvas.getContext('2d');
    document.body.append(canvas);
    const stream = canvas.captureStream(0);
    const [track] = stream.getVideoTracks();
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
    const chunks = [];
    const movie = new Promise((resolve, reject) => {
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onstop = () => resolve(new Blob(chunks));
      recorder.onerror = (e) => reject(e.error);
    });
    try {
      recorder.start(125);
      // A busy GPU can spend the original four-second wall-clock budget
      // presenting the first frame. Count frames actually submitted and
      // let the encoder flush before ending its input track.
      for (let i = 0; chunks.length < 2 && i < 120; i++) {
        await new Promise(requestAnimationFrame);
        ctx.fillStyle = '#406492';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#43dfa7';
        ctx.fillRect(110 * (i % 10), 80, 120, 460);
        track.requestFrame();
      }
      recorder.stop();
      return [...new Uint8Array(await (await movie).arrayBuffer())];
    } finally {
      track.stop();
      canvas.remove();
    }
  });
  assert.ok(bytes.length > 500, 'Movie bytes: ' + bytes.length);
  return Buffer.from(bytes);
}

for (const channel of channels) {
  const browser = await chromium.launch({ channel });
  try {
    await pageBoundary(browser);
    for (const glass of [true, false]) await mediaTray(browser, glass);
    let movie;
    for (const width of [1376, 390]) {
      await versionSelection(browser, channel, width);
      const page = await browser.newPage({
        viewport: { width, height: 850 },
        serviceWorkers: 'block',
        hasTouch: width < 400,
      });
      const fixture = galleryFixture(width < 400);
      fixture.data('/api/settings').settings.filterTypes.push('ugoira');
      const records = fixture.data('/api/records').items;
      for (const record of records.slice(0, 6)) {
        Object.assign(record, { source: 'illustPublic', pages: 4, localPages: [0, 1, 2, 3] });
      }
      for (const r of records.slice(7, 10))
        Object.assign(r, { type: 'ugoira', source: 'illustPublic', localUgoiraVideo: true, pages: 10 });
      Object.assign(records[10], { hasImage: false, removed: 'yes', localPages: [] });
      records[11].source = 'illustPublic';
      const errors = [];
      page.setDefaultTimeout(6000);
      page.on('pageerror', (e) => errors.push(e.message));
      const { media } = await routeGallery(page, fixture, errors);
      movie ??= await testMovie(page);
      await page.route(/\/api\/ugoira\/poster\/1000[789]/, (route) =>
        route.fulfill({ contentType: 'image/svg+xml', body: fixture.art('/api/thumb/10007') })
      );
      await page.route(/\/api\/video\/1000[789]/, (route) =>
        route.fulfill({
          contentType: 'video/webm',
          body: route.request().url().endsWith('10009') ? Buffer.from('broken') : movie,
        })
      );
      await page.addInitScript(() => {
        const animate = Element.prototype.animate;
        window.pauseSlides = true;
        Element.prototype.animate = function (...args) {
          const animation = animate.apply(this, args);
          if (this.matches('.glass-photo-strip') && window.pauseSlides) {
            animation.pause();
            animation.currentTime = animation.effect.getTiming().duration * 0.16;
          }
          return animation;
        };
      });
      const current = async () =>
        new URL(await page.locator('#lbImage').evaluate((n) => n.src)).pathname;
      const ready = (pid, index = 0) =>
        page.waitForFunction(
          ([pid, index]) => {
            const img = document.getElementById('lbImage');
            return (
              new URL(img.src).pathname === '/api/full/' + pid + '/' + index &&
              img.complete &&
              img.naturalWidth
            );
          },
          [pid, index]
        );
      const steady = () =>
        page.waitForFunction(
          () =>
            document.querySelectorAll('.lb-stage img').length === 1 &&
            document.querySelector('.glass-photo-strip').getAnimations().length === 0
        );
      const finish = async () => {
        // The new image can be loaded while decode() is still pending.
        // Wait until the parked outgoing page actually starts travelling.
        await page.waitForFunction(() => {
          const strip = document.querySelector('.glass-photo-strip');
          return !strip.querySelector('.glass-photo-page[inert]') || strip.getAnimations().length;
        });
        await page.evaluate(() => {
          for (const anim of document.querySelector('#lbStage').getAnimations({ subtree: true }))
            anim.finish();
        });
        await steady();
      };
      const slide = async (axis, sign, { fullStage = false, outgoing = 'img' } = {}) => {
        await page.waitForFunction(
          () => document.querySelector('.glass-photo-strip').getAnimations().length === 1
        );
        const result = await page.evaluate((axis) => {
          const stage = document.getElementById('lbStage').getBoundingClientRect();
          const track = document.querySelector('.glass-photo-strip');
          const [animation] = track.getAnimations();
          const current = document.getElementById('lbImage').parentElement;
          const old = track.querySelector('.glass-photo-page[inert]');
          const duration = animation.effect.getTiming().duration;
          const along = axis ? 'y' : 'x',
            across = axis ? 'x' : 'y';
          const image = (host) => {
            const img = host.querySelector('img:not([hidden])');
            if (!img) return null;
            const rect = img.getBoundingClientRect();
            return { left: rect.left, right: rect.right, center: rect.left + rect.width / 2 };
          };
          const samples = [0, 0.05, 0.16, 0.4, 0.9999, 0.16].map((fraction) => {
            animation.currentTime = duration * fraction;
            const a = current.getBoundingClientRect(),
              b = old.getBoundingClientRect();
            return {
              entering: a[along] - stage[along],
              leaving: b[along] - stage[along],
              next: image(current),
              old: image(old),
              straight: a[across] === stage[across] && b[across] === stage[across],
              opaque: [...track.querySelectorAll('img, .glass-photo-page'), track].every(
                (node) => getComputedStyle(node).opacity === '1'
              ),
            };
          });
          return {
            samples,
            size: axis ? stage.height : stage.width,
            leftEdge: document.getElementById('lbPages').getBoundingClientRect().right,
            rightEdge: document.getElementById('lbPanel').getBoundingClientRect().left,
            pages: track.children.length,
            clip: getComputedStyle(old).overflow,
            viewport: getComputedStyle(track.parentElement).clipPath,
          };
        }, axis);
        const { samples, size } = result;
        const distance = Math.abs(samples[0].entering);
        assert.equal(result.viewport, 'none', 'a panel must not crop the shared strip');
        const [start, , mid, , end] = samples;
        if (axis || fullStage || !start.next || !start.old) {
          assert.ok(Math.abs(distance - size - 16) < 0.25, 'full-stage travel');
        } else {
          // Check the two actual faces, independently of the page transforms.
          // The nearer of the two trailing edges should clear the window by
          // the album gutter. Neither may appear/disappear inside a sidebar.
          const inGap = sign > 0 ? start.next.left - size : -start.next.right;
          const outGap = sign > 0 ? -end.old.right : end.old.left - size;
          assert.ok(Math.abs(Math.min(inGap, outGap) - 16) < 0.25, JSON.stringify({ inGap, outGap }));
          assert.ok(Math.abs(start.old.center - end.next.center) < 1, 'portrait centre jumped');
          if (size > 760 && result.leftEdge) {
            const left = sign > 0 ? mid.old : mid.next;
            const right = sign > 0 ? mid.next : mid.old;
            assert.ok(left.left < result.leftEdge && left.right > result.leftEdge, 'behind page rail');
            assert.ok(
              right.left < result.rightEdge && right.right > result.rightEdge,
              'behind inspector'
            );
          }
        }
        assert.equal(result.pages, 2);
        await page
          .locator('.glass-photo-page[inert] > ' + outgoing + ':not([hidden])')
          .waitFor({ state: 'attached' });
        if (outgoing === 'img') assert.equal(await page.locator('.lb-stage img').count(), 2);
        assert.equal(result.clip, 'clip');
        for (const s of samples) {
          assert.ok(s.straight && s.opaque, JSON.stringify(s));
          assert.ok(Math.abs(s.entering - s.leaving - sign * distance) < 0.25, JSON.stringify(s));
        }
        assert.ok(Math.abs(samples[0].leaving) < 0.25);
        assert.ok(Math.abs(samples[4].entering) < 0.25);
        assert.ok(Math.abs((sign * samples[2].entering) / distance - 0.5) < 0.01);
        for (let i = 1; i < 5; i++)
          assert.ok(sign * (samples[i - 1].entering - samples[i].entering) > 0);
      };
      try {
        await page.goto(galleryOrigin);
        await waitForStartup(page);
        await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth > 0);
        await page.locator('.card .frame').first().click();
        await ready(10000);
        await page.waitForSelector('.lg-photo-transfer', { state: 'detached' });
        const key = page.keyboard;
        const thumbFocused = async (index) => {
          const active = page.locator('#lbPages button[aria-current=page]');
          assert.equal(await active.count(), 1);
          assert.equal(await active.getAttribute('data-page'), String(index));
          assert.equal(await active.getAttribute('aria-label'), '第 ' + (index + 1) + ' 页');
          assert.ok(await active.evaluate((n) => n === document.activeElement));
          assert.equal(await page.locator('#lbPages .lb-page-thumb[tabindex="0"]').count(), 1);
        };
        await key.press('Tab');
        assert.ok(
          await page.locator('#lightbox').evaluate((n) => n.contains(document.activeElement)),
          'Tab left the viewer for the hidden grid'
        );
        await thumbFocused(0);
        await key.press('Shift+Tab');
        assert.ok(await page.locator('#lbNext').evaluate((n) => n === document.activeElement));
        await key.press('Tab');
        await thumbFocused(0);
        await key.down('ArrowRight');
        await ready(10001);
        await thumbFocused(0);
        await key.down('ArrowRight');
        assert.equal(
          await current(),
          '/api/full/10001/0',
          'auto-repeat interrupted a running transition'
        );
        await slide(0, 1);
        await page.screenshot({ path: '.test-output/' + channel + '-gallery-turn-' + width + '.png' });
        await finish();
        // A queue badge can outlast the visible page when another page
        // is still downloading. It must not block a finished animation.
        await page.evaluate(() => {
          lb.record.downloading = true;
        });
        await key.down('ArrowRight');
        await ready(10002);
        await page.evaluate(() => {
          recordAt(1).downloading = false;
        });
        await key.up('ArrowRight');
        // A real second keystroke and a reverse tap must take effect immediately.
        await key.press('ArrowRight');
        await ready(10003);
        await key.press('ArrowLeft');
        await ready(10002);
        await slide(0, -1);
        await key.down('ArrowDown');
        await ready(10002, 1);
        await slide(1, 1);
        await page.screenshot({ path: '.test-output/' + channel + '-gallery-page-' + width + '.png' });
        await thumbFocused(1);
        await key.down('ArrowDown');
        assert.equal(await current(), '/api/full/10002/1');
        await finish();
        await key.down('ArrowDown');
        await ready(10002, 2);
        await key.up('ArrowDown');
        await key.press('PageUp');
        await ready(10002, 1);
        await slide(1, -1);
        await page.locator('.lb-page-thumb').nth(3).click();
        await ready(10002, 3);
        await page.locator('.lb-page-thumb').nth(0).click();
        await ready(10002);
        await finish();
        if (width > 760) {
          // The side panels and their buttons sit above the two hit zones.
          // A real double click can interrupt the first click's paused slide.
          const edge = async (y, arrow, count = 1) => {
            await page.mouse.move(width / 2, y);
            const cursor = await page.evaluate(
              (y) => getComputedStyle(document.elementFromPoint(innerWidth / 2, y)).cursor,
              y
            );
            if (arrow) {
              assert.match(cursor, /image\/svg\+xml/);
              assert.ok(cursor.endsWith(arrow), cursor);
            } else assert.equal(cursor, 'default');
            await page.mouse.click(width / 2, y, { clickCount: count });
          };
          await edge(4, null);
          assert.equal(await current(), '/api/full/10002/0');
          await edge(846, 's-resize', 2);
          await ready(10002, 2);
          await slide(1, 1);
          await edge(846, 's-resize');
          await ready(10002, 3);
          await edge(846, null);
          assert.equal(await current(), '/api/full/10002/3');
          await edge(4, 'n-resize', 2);
          await ready(10002, 1);
          await slide(1, -1);
          await finish();
          await page.mouse.down();
          await page.mouse.move(width / 2 + 18, 7, { steps: 4 });
          await page.mouse.up();
          assert.equal(await current(), '/api/full/10002/1', 'pan must not flip a page');
          await edge(4, 'n-resize');
          await ready(10002);
          await finish();
        } else assert.equal(await page.locator('.glass-page-edge:visible').count(), 0);
        await page.locator('#lbNext').click({ clickCount: 2 });
        await ready(10004);
        await page.locator('#lbNext').focus();
        await key.down('Enter');
        await ready(10005);
        await key.down('Enter');
        await key.up('Enter');
        assert.equal(await current(), '/api/full/10005/0');
        await finish();
        // A slow image can be superseded. A late response must not return to the old page.
        const wait = Promise.withResolvers();
        const arrived = Promise.withResolvers();
        await page.route(/\/api\/full\/10005\/1\?/, async (route) => {
          arrived.resolve();
          await wait.promise;
          await route.fulfill({ contentType: 'image/svg+xml', body: fixture.art('/api/full/10005/1') });
        });
        const slow = page.waitForRequest(/\/api\/full\/10005\/1\?/);
        await key.down('PageDown');
        await slow;
        await arrived.promise;
        await key.down('PageDown');
        assert.equal(await current(), '/api/full/10005/1');
        // A slow replacement cannot leave a blank viewport or slide the old
        // page away by itself. Wait longer than an entire normal transition.
        await page.waitForTimeout(410);
        const waiting = await page.evaluate(() => {
          const stage = document.getElementById('lbStage').getBoundingClientRect();
          const old = document.querySelector('.glass-photo-page[inert] img');
          const next = document.getElementById('lbImage').parentElement;
          return [
            old?.naturalWidth > 0,
            old?.parentElement.getBoundingClientRect().y === stage.y,
            next.getBoundingClientRect().y > stage.bottom,
          ];
        });
        assert.deepEqual(waiting, [true, true, true]);
        await key.up('PageDown');
        await key.press('PageDown');
        await ready(10005, 2);
        await slide(1, 1);
        wait.resolve();
        await finish();
        // The outgoing page can be zoomed far past the clip. Pan/zoom and
        // close must still work while the one shared animation is paused.
        await page.mouse.move(Math.floor(width / 2), 300);
        await page.mouse.wheel(0, -680);
        await page.waitForFunction(() => !lb.fitted);
        await key.press('ArrowRight');
        await ready(10006);
        await slide(0, 1, { fullStage: true });
        await finish();
        assert.ok(await page.locator('#lbPages').isHidden());
        assert.equal(await page.locator('.glass-page-edge:visible').count(), 0);
        // Same aspect ratio, alternating between a single page and four pages.
        // Both directions must pass through the glass when the rail appears.
        await key.press('ArrowLeft');
        await ready(10005);
        await slide(0, -1);
        await finish();
        await key.press('ArrowRight');
        await ready(10006);
        await slide(0, 1);
        await finish();
        // A video without its first frame must not push the previous image
        // out yet. A fresh reverse key must still cancel the pending player.
        const pendingVideo = async () => {
          const release = Promise.withResolvers();
          const requested = page.waitForRequest(/\/api\/video\/10007$/);
          await page.route(
            /\/api\/video\/10007$/,
            async (route) => {
              await release.promise;
              await route.fulfill({ status: 404 });
            },
            { times: 1 }
          );
          await key.down('ArrowRight');
          await requested;
          await key.down('ArrowRight');
          await key.up('ArrowRight');
          assert.equal(await page.locator('#lbVideo').getAttribute('data-pid'), '10007');
          assert.ok(
            await page
              .locator('.glass-photo-page[inert] img')
              .evaluate(
                (image) =>
                  image.naturalWidth > 0 && image.parentElement.getBoundingClientRect().left === 0
              )
          );
          return release.resolve;
        };
        const failFirst = await pendingVideo();
        await key.press('ArrowLeft');
        await ready(10006);
        failFirst();
        await finish();
        assert.equal(await page.locator('#lbEmpty:visible, #lbVideo[src]').count(), 0);
        for (const id of ['10007', '10008']) {
          await key.press('ArrowRight');
          await page.waitForFunction((id) => {
            const el = document.getElementById('lbVideo');
            return el.dataset.pid === id && (el.readyState >= 2 || el.error);
          }, id);
          const failure = await page.locator('#lbVideo').evaluate((el) => el.error?.message || '');
          assert.equal(failure, '', 'Cannot play synthetic test clip: ' + failure);
          await slide(0, 1, { outgoing: id === '10007' ? 'img' : 'video' });
          if (id === '10008')
            assert.ok(await page.locator('.glass-photo-page[inert] video').evaluate((el) => el.paused));
          await finish();
          assert.ok(
            await page.locator('#lbVideo').evaluate((el) => {
              const v = el.getBoundingClientRect();
              const p = document.getElementById('lbPanel').getBoundingClientRect();
              return (
                el.controls &&
                el.muted &&
                !el.paused &&
                v.left >= 0 &&
                (v.right <= p.left + 1 || v.bottom <= p.top + 1)
              );
            })
          );
          assert.equal(await page.locator('.lb-stage video').count(), 1);
        }
        // Broken video, missing media, then a normal still. Each view owns
        // its controls and the old page is inert up to the last frame.
        await key.press('ArrowRight');
        await page.waitForSelector('#lbEmpty [data-encode-ugoira]');
        await slide(0, 1, { outgoing: 'video' });
        await finish();
        await key.press('ArrowRight');
        await page.waitForSelector('#lbEmpty .lb-search');
        await slide(0, 1, { outgoing: '.lb-empty-panel' });
        await finish();
        await key.press('ArrowRight');
        await ready(10011);
        await slide(0, 1, { outgoing: '.lb-empty-panel' });
        await finish();
        assert.equal(await page.locator('#lbEmpty:visible, #lbVideo[src]').count(), 0);
        await page.route(/\/api\/full\/10012\/0\?/, (route) => route.fulfill({ status: 404 }));
        await key.press('ArrowRight');
        await page.waitForFunction(() =>
          document.getElementById('lbEmpty').textContent.includes('载入失败')
        );
        await slide(0, 1);
        await finish();
        await key.press('ArrowLeft');
        await ready(10011);
        await slide(0, -1, { outgoing: '.lb-empty-panel' });
        await finish();
        await page.emulateMedia({ reducedMotion: 'reduce' });
        for (let i = 0; i < 5; i++) await key.press('ArrowLeft');
        await ready(10006);
        await steady();
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await key.press('ArrowLeft');
        await ready(10005);
        await slide(0, -1);
        await page.mouse.wheel(0, -440);
        await page.waitForFunction(() => !lb.fitted);
        await key.press('0');
        assert.ok(await page.evaluate(() => lb.fitted));
        await finish();
        await page.locator('.lb-page-thumb').nth(2).click();
        await ready(10005, 2);
        await finish();
        await page.evaluate(() => {
          window.pauseSlides = false;
        });
        await key.press('PageDown');
        await ready(10005, 3);
        await steady();
        await key.press('ArrowDown');
        assert.equal(await current(), '/api/full/10005/3');
        await page.locator('#lbImage').click({ button: 'right' });
        const actions = page.locator(
          (await page.locator('#lbMore').count()) ? '#glassViewerActions' : '#ctxMenu'
        );
        await actions.waitFor();
        await key.press('Escape');
        await actions.waitFor({ state: 'hidden' });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await key.press('ArrowUp');
        await ready(10005, 2);
        assert.equal(await page.locator('.lb-stage img').count(), 1);
        assert.equal(
          await page.locator('.glass-photo-strip').evaluate((el) => el.getAnimations().length),
          0
        );
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.evaluate(() => {
          window.pauseSlides = true;
        });
        await key.press('ArrowLeft');
        await ready(10004);
        await slide(0, -1);
        await page.setViewportSize({ width: width > 400 ? 390 : 1376, height: 850 });
        await steady();
        assert.equal(
          await page.locator('.glass-photo-viewport').evaluate((el) => getComputedStyle(el).clipPath),
          'none'
        );
        await key.press('ArrowDown');
        await ready(10004, 1);
        await slide(1, 1);
        await key.press('Escape');
        assert.equal(await page.locator('#lightbox').isVisible(), false);
        assert.equal(await page.locator('.lb-stage img').count(), 1);
        await page.evaluate(() => openLightbox(recordAt(6), null));
        await ready(10006);
        const failAfterClose = await pendingVideo();
        await key.press('Escape');
        failAfterClose();
        await steady();
        assert.equal(
          await page.locator('#lightbox:visible, #lbVideo[src], .glass-photo-page[inert]').count(),
          0
        );
        assert.deepEqual(errors, []);
        assert.equal(media.filter(([, path]) => path === '/api/full/10001/0').length, 1);
        console.log(channel, width, 'viewer navigation OK');
      } catch (error) {
        console.error(
          channel,
          width,
          errors,
          await page.evaluate(() => {
            const v = document.querySelector('#lbVideo');
            return {
              pid: lb.record?.pid,
              src: v.currentSrc,
              error: v.error?.message,
              ready: v.readyState,
              image: document.getElementById('lbImage').currentSrc,
              active: document.activeElement.id,
              animations: document.querySelector('.glass-photo-strip').getAnimations().length,
            };
          })
        );
        throw error;
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}
