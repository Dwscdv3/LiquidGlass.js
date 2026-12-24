// Only synthetic covers and synthetic preferences. Resize the same window:
// the temporary drawer must not overwrite either desktop pane preference.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { galleryFixture, galleryOrigin, routeGallery } from './gallery-fixture.mjs';

const channels = process.argv.slice(2);
if (!channels.length) channels.push('chrome', 'msedge');
await mkdir('.test-output', { recursive: true });
for (const channel of channels) {
  const browser = await chromium.launch({ channel });
  const page = await browser.newPage({
    viewport: { width: 1536, height: 900 },
    colorScheme: 'light',
    locale: 'zh-CN',
    hasTouch: true,
    serviceWorkers: 'block',
    offline: true,
    reducedMotion: 'reduce',
  });
  const at = (s) => page.locator(s);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  const fixture = galleryFixture(false);
  Object.assign(fixture.data('/api/settings').settings, { leftOpen: true, rightOpen: true });
  Object.assign(fixture.data('/api/records').items[0], { pages: 6, localPages: [0, 1, 2, 3, 4, 5] });
  const { media } = await routeGallery(page, fixture, errors);
  const prefix = '.test-output/' + channel + '-panes-';
  const shot = (label) => page.screenshot({ path: prefix + label + '.png' });
  const settle = () =>
    page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    );
  const resize = async (width, height) => {
    await page.setViewportSize({ width, height });
    await settle();
  };
  async function pane(selector) {
    await at(selector).waitFor();
    const r = await at(selector).evaluate((node) => {
      const { x, y, right, bottom, width, height } = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return {
        x,
        y,
        right,
        bottom,
        width,
        height,
        radius: parseFloat(style.borderTopLeftRadius),
        overflow: node.scrollWidth - node.clientWidth,
        gap: Math.min(x, y, innerWidth - right, innerHeight - bottom),
      };
    });
    assert.ok(r.gap >= 5 && r.radius >= 22 && r.overflow <= 1, selector + ' ' + JSON.stringify(r));
    return r;
  }
  async function rims(left, right) {
    // A temporary drawer reuses ::before for a scrim without a backdrop filter.
    const state = await at('.app-body').evaluate((body) =>
      ['::before', '::after'].map((pseudo) => {
        const style = getComputedStyle(body, pseudo);
        if (style.content === 'none' || style.backdropFilter === 'none') return null;
        return { pointerEvents: style.pointerEvents, opacity: +style.opacity };
      })
    );
    assert.deepEqual(state.map(Boolean), [left, right], 'desktop rim visibility');
    for (const rim of state.filter(Boolean))
      assert.ok(rim.pointerEvents === 'none' && rim.opacity > 0 && rim.opacity < 1, JSON.stringify(rim));
  }
  async function checkReflection(theme, enabled = true) {
    await page.waitForFunction((v) => document.documentElement.dataset.glassAppearance === v, theme);
    await settle();
    await page.waitForFunction(() => !document.querySelector('.grid-wrap.is-scrolling'));
    await rims(enabled, enabled);
    const left = await pane('#sideLeft'),
      right = await pane('#sideRight');
    const offset = await at('.grid-wrap').evaluate(
      (el) => el.scrollTop - el.getBoundingClientRect().top
    );
    // Cover the visible grid with opposite colours at the four sample sites.
    // Leave the real gap between the artwork and each panel free of ink.
    const probe = await page.addStyleTag({ content: '/* test artwork */' });
    async function capture(a, b, hide = false) {
      const css = `.grid-wrap::before {
        content:"";position:absolute;pointer-events:none;z-index:1;
        top:${offset + left.y}px;height:${left.height}px;left:16px;right:16px;
        background:linear-gradient(${a} 50%,${b} 50%) left / 51% 100% no-repeat,
                   linear-gradient(${b} 50%,${a} 50%) right / 50% 100% no-repeat;
      }`;
      await probe.evaluate(
        (el, value) => (el.textContent = value),
        css + (hide ? '.app-body::before,.app-body::after{content:none!important}' : '')
      );
      await settle();
      return PNG.sync.read(await page.screenshot({ caret: 'initial' }));
    }
    try {
      const normal = await capture('red', 'blue');
      const swapped = await capture('blue', 'red');
      const off = await capture('blue', 'red', true);
      for (const [edge, direction] of [
        [left.right - 1, 1],
        [right.x, -1],
      ]) {
        for (const part of [0.25, 0.75]) {
          const x = Math.round(edge);
          const y = Math.round(left.y + left.height * part);
          const where = `${theme} rim at ${x},${y}`;
          const index = (d) => 4 * (y * off.width + x + d * direction);
          const redBlue = (img, d) => img.data[index(d)] - img.data[index(d) + 2];
          const sign = part < 0.5 ? direction : -direction;
          assert.ok(sign * redBlue(normal, 24) > 220 && sign * redBlue(swapped, 24) < -220, where);
          if (enabled) {
            const first = sign * (redBlue(normal, 0) - redBlue(off, 0));
            const second = sign * (redBlue(swapped, 0) - redBlue(off, 0));
            assert.ok(first > 12 && second < -12, where + ' colour shifts ' + [first, second]);
          }
          // Only the one CSS pixel facing the artwork may respond. Check
          // all channels on both sides, including the adjacent columns.
          for (const d of [-48, -8, -2, -1, 0, 1, 2, 8]) {
            if (enabled && d === 0) continue;
            for (let i = index(d); i < index(d) + 3; i++) {
              assert.ok(
                Math.abs(normal.data[i] - off.data[i]) <= 2 &&
                  Math.abs(swapped.data[i] - off.data[i]) <= 2,
                where + ' colour leaked at offset ' + d
              );
            }
          }
        }
      }
    } finally {
      await probe.evaluate((el) => el.remove());
    }
    return { left, right };
  }
  async function drawer(side) {
    await settle();
    for (const key of ['Left', 'Right']) {
      assert.equal(await at('#side' + key).isVisible(), key === side);
      assert.equal(await at('#btn' + key).getAttribute('aria-expanded'), String(key === side));
    }
    assert.equal(await at('.grid-wrap').evaluate((e) => e.inert), Boolean(side));
    await rims(false, false);
    if (side) {
      await pane('#side' + side);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'side' + side);
    }
  }
  try {
    await page.goto(galleryOrigin);
    await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth);
    await page.evaluate(() => document.fonts.ready);
    const { left, right } = await checkReflection('light');
    const grid = await at('.grid-wrap').boundingBox();
    assert.ok(left.right <= grid.x + 1 && grid.x + grid.width <= right.x + 1);
    await shot('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await at('.grid-wrap').evaluate((el) => {
      el.scrollTop = 2273;
    });
    await page.waitForFunction(() => document.querySelector('.grid-wrap').scrollTop > 1800);
    await checkReflection('dark');
    await shot('dark');
    // A preference change must not download or re-decode any extra images.
    const count = () => media.filter(([, url]) => url.startsWith('/api/thumb/')).length;
    await page.waitForFunction(() => !document.querySelector('.grid-wrap.is-scrolling'));
    const before = count();
    await page.emulateMedia({ contrast: 'more' });
    await checkReflection('dark', false);
    await page.emulateMedia({ contrast: 'no-preference' });
    await rims(true, true);
    assert.equal(count(), before);
    await resize(971, 680);
    await checkReflection('dark');
    // Toggling tag settings below can legitimately flush its own preference
    // if a screenshot spans the debounce interval. Inspect the sent keys.
    const writes = [];
    const record = (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/settings')
        writes.push(request.postDataJSON());
    };
    page.on('request', record);
    for (const [w, h] of [
      [970, 716],
      [390, 844],
      [320, 568],
      [820, 390],
    ]) {
      await resize(w, h);
      await drawer('');
      await at('#btnLeft').tap();
      await drawer('Left');
      await page.waitForSelector('#sideList .side-item');
      assert.ok((await at('#sideList').boundingBox()).height >= 70, 'collapsed list at ' + w);
      if (w === 390 || w === 820) await shot('authors-' + w);
      if (w === 820 || w === 320) {
        await at('#sideTabs [data-panel=tags]').tap();
        await at('#tagSettingsToggle').tap();
        await at('.glass-side-filters').evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        await settle();
        const tabs = await at('#sideTabs').boundingBox(),
          side = await at('#sideLeft').boundingBox();
        assert.ok(tabs.y > side.y && tabs.y + tabs.height < side.y + side.height);
        const list = await at('#sideList').boundingBox();
        assert.ok(list.height >= 70 && list.y + list.height <= side.y + side.height && list.width > 0);
        await shot('tags-' + w);
        await at('#tagSettingsToggle').tap();
        await at('#sideTabs [data-panel=authors]').tap();
      }
      await at('#sideQuery').focus();
      await page.keyboard.press('Escape');
      await drawer('');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'btnLeft');
      await at('#btnLeft').tap();
      await at('#btnRight').tap();
      await drawer('Right');
      await at('#sideRight').evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      assert.ok(await at('#sideRight').evaluate((el) => el.scrollTop > 0));
      await page.touchscreen.tap(10, h - 55);
      await drawer('');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'btnRight');
    }
    await at('#btnLeft').tap();
    await resize(1376, 850);
    await rims(true, true);
    await pane('#sideLeft');
    await pane('#sideRight');
    assert.equal(await at('.grid-wrap').evaluate((e) => e.inert), false);
    page.off('request', record);
    for (const body of writes) {
      assert.equal(typeof body.patch?.tagSettingsOpen, 'boolean', JSON.stringify(body));
      assert.deepEqual(body, { patch: { tagSettingsOpen: body.patch.tagSettingsOpen } });
    }
    // Only desktop toggles are allowed to persist the pane preferences.
    for (const [side, showLeft, showRight] of [
      ['Left', false, true],
      ['Right', false, false],
      ['Left', true, false],
      ['Right', true, true],
    ]) {
      await at('#btn' + side).tap();
      await settle();
      assert.equal(await at('#sideLeft').isVisible(), showLeft);
      assert.equal(await at('#sideRight').isVisible(), showRight);
      await rims(showLeft, showRight);
    }
    await at('.grid-wrap').evaluate((el) => {
      el.scrollTop = 0;
    });
    await at('.card[data-pid="10000"] .frame').click();
    await page.waitForFunction(
      () =>
        document.querySelector('#lbImage').naturalWidth && !document.querySelector('.lg-photo-transfer')
    );
    for (const [w, h] of [
      [1376, 850],
      [761, 700],
      [760, 700],
      [390, 844],
      [320, 568],
      [820, 390],
    ]) {
      await resize(w, h);
      const actions = await page.locator('.lb-share,.lb-copy,.lb-close').evaluateAll((nodes) =>
        nodes
          .map((e) => e.getBoundingClientRect())
          .sort((a, b) => a.left - b.left)
          .map((r) => [r.left, r.right])
      );
      assert.ok(
        actions.length === 3 &&
          actions.every(
            ([x, right], i) => x >= 0 && right <= w && (i === 0 || x >= actions[i - 1][1] + 4)
          ),
        'colliding actions at ' + w + ' ' + JSON.stringify(actions)
      );
      const pages = await pane('#lbPages'),
        info = await pane('#lbPanel');
      assert.ok(
        await at('#lbPanel > #lbPanelBody:not(:empty)').isVisible(),
        'missing or detached viewer details at ' + w
      );
      // CSS can reserve the new panes before the viewer refits the image.
      // Wait for its new centre, especially across the tray breakpoint.
      await page.waitForFunction(
        (center) => {
          const r = document.querySelector('#lbImage').getBoundingClientRect();
          return Math.abs(r.x + r.width / 2 - center) <= 1;
        },
        w > 760 ? (pages.right + info.x) / 2 : w / 2
      );
      const image = await at('#lbImage').boundingBox();
      assert.ok(pages.right < info.x, 'overlapping panes at ' + w);
      const clear =
        w > 760
          ? image.x >= pages.right - 1 && image.x + image.width <= info.x + 1
          : image.y + image.height <= pages.y + 1;
      assert.ok(clear, JSON.stringify({ w, pages, info, image }));
      if (w === 1376 || w === 390 || w === 820) await shot('image-' + w);
    }
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
    console.log(
      channel,
      'gallery panels, reflected borders, temporary drawers, focus, and viewer fit OK'
    );
  } catch (error) {
    await shot('error');
    throw error;
  } finally {
    await browser.close();
  }
}
