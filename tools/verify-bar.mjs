import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({
      viewport: { width: 412, height: 790 },
      deviceScaleFactor: 2,
      hasTouch: true,
      colorScheme: 'light',
    });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.stack));
    p.setDefaultTimeout(4800);
    const cdp = await p.context().newCDPSession(p);
    const touch = (type, pos) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: pos ? [{ id: 6, radiusX: 3, radiusY: 3, ...pos }] : [],
      });
    const feed = p.locator('.picture-stream');
    const host = feed.locator('.lg-tab-bar');
    const rail = host.locator('[data-lg-rail]');
    const buttons = rail.locator('button');
    const selected = () => rail.locator('button[aria-pressed=true]').innerText();
    const shot = (name) =>
      feed.screenshot({ path: '.test-output/' + key + '-bar-' + name + '.png', caret: 'initial' });
    const point = async (loc, fx = 0.5, fy = 0.5) => {
      const { x, y, width, height } = await loc.boundingBox();
      return { x: x + width * fx, y: y + height * fy };
    };
    // The bar's expansion can finish before the search button's release.
    // Its icon follows the stretched content, not the fixed hit target.
    const wait = () =>
      p.waitForFunction(() => !!window.bar && !bar.raf && !bar.tabs.frame && !searchGlass.face);
    // A locator.tap() can auto-scroll a sticky child into the middle of its
    // scroller. Dispatch touches at its rendered coordinates like a finger.
    const tap = async (locator) => {
      const { x, y } = await point(locator);
      await p.touchscreen.tap(x, y);
    };
    const compact = async (end = true) => {
      await feed.evaluate((el) => (el.scrollTop = 164));
      await p.waitForSelector('.lg-tab-bar[data-compact]');
      if (end) await wait();
    };
    try {
      await p.goto(url + '/?component=auto-toolbar#components');
      await feed.waitFor({ state: 'visible' });
      await p.evaluate(async () => {
        const { controlFor, glassFor } = await import('/src/liquid-glass.js');
        window.bar = controlFor(document.querySelector('.picture-stream .lg-tab-bar'));
        window.searchGlass = glassFor(bar.lookup);
        window.events = [];
        for (const type of ['glasssearch', 'glassselect', 'glasscollapse'])
          bar.host.addEventListener(type, (e) => events.push([type, e.detail]));
      });
      await feed.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await p.evaluate(() => document.fonts.ready);
      await wait();
      await shot('rest');
      const row = async () =>
        host.evaluate((el) => {
          const box = (s) => el.querySelector(s).getBoundingClientRect();
          const field = box('.lg-tab-search');
          const icon = box('.lg-tab-find');
          if (Math.abs(icon.width - field.height) > 0.1)
            throw Error('Off-centre search icon ' + icon.width + ' vs ' + field.height);
          const peer = box(el.hasAttribute('data-searching') ? '.lg-tab-exit' : '.lg-tab-plate');
          return { height: field.height, peer: peer.height, offset: peer.top - field.top };
        });
      const expandedRow = await row();
      assert.equal(expandedRow.height, expandedRow.peer);
      assert.equal(expandedRow.offset, 0);
      assert.equal(await selected(), '最近');
      assert.equal(await rail.evaluate((el) => getComputedStyle(el).position), 'absolute');
      assert.ok(
        (await host.evaluate(
          (el) =>
            [...el.querySelectorAll('[data-liquid-glass] span')].filter((n) =>
              getComputedStyle(n).backdropFilter.includes('url(')
            ).length
        )) >= 3
      );
      const accessory = host.locator('[data-lg-accessory]');
      await tap(accessory.getByLabel('下一本相册'));
      assert.equal(await accessory.locator('strong').textContent(), '山间小路');
      await tap(accessory.getByLabel('收藏相册'));
      assert.equal(await accessory.getByLabel('收藏相册').getAttribute('aria-pressed'), 'false');
      await compact();
      await shot('mini');
      const mini = await row();
      assert(mini.height < expandedRow.height && mini.height === mini.peer && mini.offset === 0);
      const plate = host.locator('.lg-tab-plate');
      const start = await point(plate);
      const hit = await p.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y).closest('button')?.innerText,
        start
      );
      assert.equal(hit, '最近');
      await touch('touchStart', start);
      await p.waitForTimeout(340);
      assert.equal(await host.getAttribute('data-compact'), null);
      const dest = await point(rail, 0.84, 0.5);
      for (let s = 1; s <= 8; s++)
        await touch('touchMove', {
          x: start.x + ((dest.x - start.x) * s) / 8,
          y: start.y + ((dest.y - start.y) * s) / 8,
        });
      await p.waitForTimeout(160);
      await shot('slide');
      await touch('touchEnd');
      await wait();
      assert.equal(await selected(), '相册');
      await compact();
      const again = await point(plate);
      await p.touchscreen.tap(again.x, again.y);
      await wait();
      assert.equal(await selected(), '相册', 'reopening should not change the selection');
      assert.equal(await host.getAttribute('data-compact'), null);
      await tap(host.getByLabel('搜索', { exact: true }));
      await wait();
      const input = host.locator('input');
      assert.equal(await input.evaluate((el) => el === document.activeElement), true);
      await input.fill('海');
      await shot('search');
      assert.deepEqual(await row(), expandedRow, 'search and cancel should match the expanded rail');
      const lookup = host.locator('.lg-tab-search');
      const original = await lookup.boundingBox();
      const face = lookup.locator(':scope > [data-liquid-glass]');
      assert(
        await input.evaluate(
          (el) => document.activeElement === el && getComputedStyle(el).outlineStyle === 'none'
        )
      );
      assert.equal(await face.evaluate((el) => getComputedStyle(el).outlineStyle), 'none');
      const unit = await host.evaluate(() => bar.unit);
      await touch('touchStart', await point(input));
      // The next frame can overshoot even after the first crossing.
      // Compare text and glass in a single layout snapshot.
      const faces = await p.waitForFunction(() => {
        const el = bar.lookup;
        const rects = [':scope > [data-liquid-glass]', '.lg-search-content'].map((q) => {
          const { width, height } = el.querySelector(q).getBoundingClientRect();
          return { width, height };
        });
        const { width, height } = el.getBoundingClientRect();
        if (Math.abs(rects[0].width - width - 16 * bar.unit) >= 0.02) return false;
        return {
          rects,
          iconWidth: bar.find.getBoundingClientRect().width,
          projected: (height * rects[1].width) / width,
        };
      });
      const {
        rects: [expanded, text],
        iconWidth,
        projected,
      } = await faces.jsonValue();
      await faces.dispose();
      assert(Math.abs(expanded.width - original.width - 16 * unit) < 0.08);
      assert(Math.abs(text.width - expanded.width) < 0.02);
      assert(Math.abs(text.height - expanded.height) < 0.02);
      assert(Math.abs(iconWidth - projected) < 0.1, 'The icon must follow the pressed search field');
      await touch('touchEnd');
      await wait();
      assert.deepEqual(await row(), expandedRow, 'the icon must return to its original size');
      assert.equal(await feed.locator('[data-cover]:visible').count(), 2);
      await input.fill('未命名');
      assert.ok(await feed.locator('.picture-empty').isVisible());
      await lookup.locator('.lg-clear').click();
      assert.equal(await input.inputValue(), '');
      assert(await input.evaluate((el) => el === document.activeElement && bar.searching));
      assert(!(await lookup.locator('.lg-clear').isVisible()));
      await p.keyboard.press('Escape');
      await wait();
      assert.equal(await feed.locator('[data-cover]:visible').count(), 12);
      assert.equal(
        await host.locator('.lg-tab-find').evaluate((el) => el === document.activeElement),
        true
      );
      await buttons.nth(2).focus();
      await p.keyboard.press('ArrowLeft');
      await wait();
      assert.equal(await selected(), '收藏');
      await tap(host.locator('.lg-tab-find'));
      await wait();
      await tap(host.locator('.lg-tab-exit'));
      await wait();
      assert.equal(await host.getAttribute('data-searching'), null);
      await p.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
      await p.setViewportSize({ width: 320, height: 708 });
      await host.evaluate((el) => {
        el.dir = 'rtl';
        bar.refresh();
        bar.setCompact(true);
      });
      await shot('small-rtl');
      assert.equal(
        await p.evaluate(
          ({ x, y }) => document.elementFromPoint(x, y).closest('button')?.innerText,
          await point(plate)
        ),
        '收藏'
      );
      const overflow = await host.evaluate((el) => {
        const feed = el.parentNode,
          limit = feed.getBoundingClientRect().right;
        const right = (n) => Math.ceil(n.getBoundingClientRect().right - limit);
        if (feed.scrollWidth <= feed.clientWidth + 1) return null;
        return [
          feed.scrollWidth,
          feed.clientWidth,
          [...el.querySelectorAll('*')]
            .filter((n) => right(n) > 0)
            .map((n) => [
              n.tagName,
              String(n.className),
              n.dataset.glassSelector != null,
              right(n),
              getComputedStyle(n).visibility,
            ])
            .slice(0, 16),
        ];
      });
      assert.equal(overflow, null);
      await host.evaluate((el) => {
        bar.setCompact(false);
        bar.tabs.buttons[2].focus();
      });
      await p.keyboard.press('ArrowRight');
      assert.equal(await selected(), '收藏');
      assert.ok(await p.evaluate(() => events.length >= 8));
      const restored = await p.evaluate(async () => {
        const { GlassTabBar } = await import('/src/liquid-glass.js');
        const host = document.createElement('div');
        host.innerHTML = `<div data-lg-accessory>曲名</div><div data-lg-rail><button>A</button><button>B</button></div><input type="search" hidden>`;
        document.body.append(host);
        const old = host.cloneNode(true);
        const b = new GlassTabBar(host, { selected: 1 });
        b.search(true);
        b.search(false);
        b.setCompact(true);
        b.destroy();
        b.destroy();
        const result = old.isEqualNode(host)
          ? true
          : host.outerHTML + ' vs ' + old.outerHTML + ' style keys ' + Array.from(host.style).join(',');
        host.remove();
        return result;
      });
      assert.equal(restored, true);
      assert.deepEqual(errors, []);
      console.log(
        'Adaptive tab bar, press and slide, search, accessory, reduced motion, RTL and teardown passed'
      );
    } finally {
      if (errors.length) console.error(errors);
      await p.close();
    }
  });
} finally {
  server.close();
}
