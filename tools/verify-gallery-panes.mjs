// Only synthetic covers and synthetic preferences. Resize the same window:
// the temporary drawer must not overwrite either desktop pane preference.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import {
  checkGlassPanel,
  checkPanelCorner,
  checkSuggestions,
  waitForStartup,
} from './gallery-checks.mjs';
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
  Object.assign(fixture.data('/api/records').items[0], {
    pages: 6,
    localPages: [0, 1, 2, 3, 4, 5],
    description: '清晨的湖水与云海。',
    desc_trans: 'A lake at dawn.',
  });
  fixture.data('/api/records').items[1].type = 'manga';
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
  const pane = (selector) => checkGlassPanel(page, selector);
  async function rims(left, right) {
    const state = await at('.app-body').evaluate((body) =>
      ['Left', 'Right'].map((side) => {
        const anchor = getComputedStyle(document.getElementById('side' + side)).anchorName;
        const shell = [...body.querySelectorAll(':scope > .lg-panel-optics')].find((s) =>
          anchor.split(', ').includes(s.style.positionAnchor)
        );
        if (!shell.clientWidth || !shell.clientHeight) return null;
        const style = getComputedStyle(shell, '::before');
        if (style.content === 'none' || style.backdropFilter === 'none') return null;
        return { pointerEvents: style.pointerEvents, opacity: +style.opacity };
      })
    );
    assert.deepEqual(state.map(Boolean), [left, right], 'panel rim visibility');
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
        css + (hide ? '.lg-panel-optics::before{content:none!important}' : '')
      );
      await settle();
      return PNG.sync.read(await page.screenshot({ caret: 'initial' }));
    }
    try {
      const normal = await capture('red', 'blue');
      const swapped = await capture('blue', 'red');
      // A blue primary button near the right edge also reflects. Keep the
      // panel contents and its lens unchanged for the neutral reference.
      const neutral = await capture('gray', 'gray');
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
            const first = sign * (redBlue(normal, 0) - redBlue(neutral, 0));
            const second = sign * (redBlue(swapped, 0) - redBlue(neutral, 0));
            assert.ok(first > 12 && second < -12, where + ' colour shifts ' + [first, second]);
            assert.ok(first - second >= 34, where + ' insufficient response to adjacent colours');
            assert.ok(sign * (redBlue(normal, 0) - redBlue(off, 0)) > 0, where + ' wrong hue');
            assert.ok(sign * (redBlue(swapped, 0) - redBlue(off, 0)) < 0, where + ' wrong hue');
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
    assert.equal(
      await page.evaluate(() => document.body.hasAttribute('data-glass-drawer')),
      Boolean(side)
    );
    await rims(side === 'Left', side === 'Right');
    if (side) {
      await pane('#side' + side);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'side' + side);
    }
  }
  // Inspect both independent animations at the same instants. A second
  // translation on the anchored shell would make it lag behind the list.
  async function checkEntrance(side) {
    const frames = await page.evaluate(async (side) => {
      const pane = document.getElementById('side' + side);
      const layer = [...document.querySelectorAll('.app-body > .lg-panel-optics')].find((node) =>
        getComputedStyle(pane).anchorName.split(', ').includes(node.style.positionAnchor)
      );
      document.getElementById('btn' + side).click();
      const next = () =>
        new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await next();
      const animations = [pane, layer].map((node) =>
        node.getAnimations().find((a) => a.animationName?.startsWith('glass-'))
      );
      animations.forEach((a) => a.pause());
      const frames = [];
      for (const at of [0, 0.25, 0.55, 1]) {
        for (const a of animations) a.currentTime = at * a.effect.getTiming().duration;
        await next();
        frames.push([
          +getComputedStyle(pane).opacity,
          +getComputedStyle(layer).opacity,
          pane.getBoundingClientRect().left - layer.getBoundingClientRect().left,
        ]);
      }
      animations.forEach((a) => a.finish());
      return frames;
    }, side);
    for (const [fg, bg, dx] of frames) {
      assert.ok(Math.abs(fg - bg) < 0.005 && Math.abs(dx) < 0.1, side + JSON.stringify(frames));
    }
    assert.equal(frames[0][0], 0);
    assert.equal(frames.at(-1)[0], 1);
  }
  try {
    await page.goto(galleryOrigin);
    await waitForStartup(page);
    await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth);
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(
      await at('.lg-panel').evaluateAll((nodes) => {
        const lib = window.LiquidGlassJS;
        return nodes
          .filter((el) => lib.controlFor(el) instanceof lib.GlassPanel)
          .map((el) => el.id)
          .sort();
      }),
      [
        'filterSuggest',
        'gridNotices',
        'lbPages',
        'lbPanel',
        'rdShelf',
        'rdSide',
        'searchSuggest',
        'sideLeft',
        'sideRight',
      ]
    );
    assert.equal(await at('.lg-panel-optics').count(), 9);
    for (const zoom of [1, 1.5, 1.375]) {
      await page.evaluate((z) => document.documentElement.style.setProperty('--lg-scale', z), zoom);
      await settle();
      await checkPanelCorner(page, '#sideLeft', '#sideTabs', 'tl');
      await checkPanelCorner(page, '#sideLeft', '#addAuthor', 'br');
    }
    const searchLens = () =>
      at('.glass-side-filters .lg-search [data-glass-pane]').evaluate(
        (el) => getComputedStyle(el).backdropFilter
      );
    assert.equal(await searchLens(), 'none');
    await at('#sideQuery').focus();
    assert.match(await searchLens(), /url\(/);
    await at('#sideQuery').blur();
    assert.equal(await searchLens(), 'none');
    assert.equal(await at('#addAuthor.lg-action, #dlAll.lg-action[data-primary]').count(), 2);
    for (const id of ['addAuthor', 'dlAll']) {
      const button = at('#' + id);
      assert.ok((await button.boundingBox()).height >= 44);
      assert.equal(await button.locator('svg[aria-hidden=true]').count(), 1);
    }
    await at('#sideRight [role=progressbar][aria-valuenow="100"]').waitFor();
    assert.match(await at('#dlScope').innerText(), /137 个作品/);
    const firstAuthor = at('#sideList [data-author]').first();
    assert.equal(await firstAuthor.locator('.cnt').innerText(), '9');
    assert.match(await firstAuthor.getAttribute('title'), /^10 件作品/);
    const rating = firstAuthor.getByRole('slider');
    const stars = firstAuthor.locator('.stars');
    assert.ok(await stars.isHidden());
    const score = await rating.getAttribute('aria-valuenow');
    await rating.tap();
    assert.ok(await stars.isVisible());
    assert.equal(await rating.getAttribute('aria-valuenow'), score);
    assert.ok(!media.some(([, path]) => path === '/api/artist-ratings'));
    await at('#sideQuery').focus();
    assert.ok(await stars.isHidden());
    await at('#sideQuery').blur();
    // Showing a floating notice must never move a virtual row, shrink the
    // scroller or turn off the soft edge behind the toolbar.
    await at('.grid-wrap').evaluate((el) => (el.scrollTop = 320));
    await page.waitForSelector('.toolbar > .lg-scroll-edge:not([hidden])');
    for (const id of ['guardBanner', 'pacerBanner', 'convertBanner']) {
      const [normal, shown, restored, reachable] = await page.evaluate(async (id) => {
        const banner = document.getElementById(id);
        const grid = document.querySelector('.grid-wrap');
        const edge = document.querySelector('.toolbar > .lg-scroll-edge');
        const state = () => [
          parseFloat(getComputedStyle(grid).getPropertyValue('--overlap')),
          getComputedStyle(edge).display === 'none',
          grid.getBoundingClientRect().top,
          grid.clientHeight,
          grid.scrollTop,
          grid.querySelector('.card').getBoundingClientRect().top,
          document.querySelector('#sideLeft').getBoundingClientRect().top,
          document.querySelector('#sideRight').getBoundingClientRect().top,
        ];
        const normal = state();
        banner.hidden = false;
        await Promise.resolve();
        const shown = state();
        const action = banner.querySelector('button');
        const r = action.getBoundingClientRect();
        const reachable = action.contains(
          document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        );
        banner.hidden = true;
        await Promise.resolve();
        return [normal, shown, state(), reachable];
      }, id);
      assert.ok(normal[0] > 0 && !normal[1], id + ' default edge');
      assert.ok(Math.abs(normal[2]) <= 1, 'grid must reach the top of the viewport');
      assert.deepEqual(shown, normal, id);
      assert.deepEqual(restored, normal, id);
      assert.ok(reachable, id + ' action is obstructed');
    }
    await at('.grid-wrap').evaluate((el) => (el.scrollTop = 0));
    await settle();
    assert.match(await at('#sideRight .glass-totals').textContent(), /142\s*\/ 142 页/);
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
    // Opening the filter dispatches a bubbling click after focus. It must
    // not dismiss its own results. Test both sides of the compact breakpoint.
    for (const [w, h] of [
      [820, 390],
      [571, 480],
      [390, 844],
    ]) {
      await resize(w, h);
      await at('#btnFilter').tap();
      await settle();
      await checkSuggestions(page, 'filterSuggest');
      await at('#defaultFilter').fill('-ty');
      await settle();
      const filterWidth = (await at('#defaultFilter').boundingBox())?.width;
      assert.ok(filterWidth >= 35, 'no room for filter text at ' + w + ': ' + filterWidth);
      await checkSuggestions(page, 'filterSuggest');
      await page.keyboard.press('Escape');
      assert.equal(await at('#defaultFilter').inputValue(), '-ty');
      await at('#filterSuggest').waitFor({ state: 'hidden' });
      await at('#defaultFilter').fill('-type:n');
      await at('#filterSuggest [data-term="type:novel"]').tap();
      assert.equal(await at('#defaultFilter').inputValue(), '-type:novel');
      await at('#filterSuggest').waitFor({ state: 'hidden' });
      assert.ok(await at('#defaultFilter').evaluate((el) => document.activeElement === el));
      await at('#defaultFilter').fill('');
      if (w > 570) {
        await at('#search').focus();
        await settle();
        await checkSuggestions(page, 'searchSuggest');
        if (w === 820) await shot('suggestions-' + w);
      }
      await at('#btnFilter').tap();
      await at('#search').focus();
      await settle();
      await checkSuggestions(page, 'searchSuggest');
      await page.keyboard.press('Escape');
      await at('#searchSuggest').waitFor({ state: 'hidden' });
    }
    await resize(971, 680);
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
      await checkPanelCorner(page, '#sideRight', '#dlRebuildIndex', 'bl');
      await checkPanelCorner(page, '#sideRight', '#dlRebuildIndex', 'br');
      if (w === 390 || w === 820) await shot('downloads-' + w);
      await page.touchscreen.tap(10, h - 55);
      await drawer('');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'btnRight');
    }
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await checkEntrance('Left');
    assert.match(await searchLens(), /url\(/);
    await checkEntrance('Right');
    await checkEntrance('Left');
    await page.emulateMedia({ reducedMotion: 'reduce' });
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
      await checkPanelCorner(page, '#lbPages', '.lb-page-thumb', 'tl', true);
      if (w > 760) {
        await checkPanelCorner(page, '#lbPanel', '#lbClose', 'tr');
        await checkPanelCorner(page, '#lbPanel', '.media-actions .lg-button', 'br');
      }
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
      const actionsFit = await at('#lbPanelBody').evaluate((body) => {
        const row = body.querySelector('.trans-tools');
        return (
          !!row &&
          row.scrollWidth <= row.clientWidth + 1 &&
          body.scrollWidth <= body.clientWidth + 1 &&
          [...body.querySelectorAll('.trans-tools button,.section-btn')].every(
            (button) => button.offsetHeight >= 30 && button.scrollWidth <= button.clientWidth + 1
          )
        );
      });
      assert.ok(actionsFit, 'clipped or undersized translation controls at ' + w);
      if (w === 320 || w === 390) {
        await at('.trans-tools').scrollIntoViewIfNeeded();
        await shot('translation-' + w);
        const choice = w === 390 ? 'orig' : 'both';
        const control = at('[data-trans-mode=' + choice + ']');
        await control.focus();
        await page.keyboard.press('Enter');
        await settle();
        assert.equal(await control.getAttribute('aria-pressed'), 'true');
        assert.ok(await control.evaluate((el) => el === document.activeElement));
        assert.equal(await at('#lbPanel .trans-seg > [data-glass-inset]').count(), 1);
        await at('#lbPanel').evaluate((e) => (e.scrollTop = 0));
      }
    }
    // The manga tab switcher is created for one work and its two buttons
    // must disappear along with the strip on return to a single page.
    await resize(320, 568);
    await at('#lbNext').click();
    const tabs = at('#lbPages .lb-tabs .lg-segment');
    await tabs.waitFor();
    await pane('#lbPages');
    await checkPanelCorner(page, '#lbPages', '.glass-series-tabs', 'tl');
    assert.equal(await tabs.locator('button').count(), 2);
    assert.ok(
      await tabs.evaluate((el) =>
        [...el.querySelectorAll('button')].every(
          (button) => button.clientWidth + 1 >= button.scrollWidth
        )
      )
    );
    await tabs.getByText('系列').tap();
    await at('#lbPages .series-list').waitFor();
    assert.equal(await tabs.getByText('系列').getAttribute('aria-pressed'), 'true');
    await tabs.getByText('目录').tap();
    await at('#lbPages .lb-page-thumb').first().waitFor();
    await shot('manga');
    await at('#lbNext').click();
    await at('#lbPages:empty').waitFor({ state: 'attached' });
    assert.equal(await at('#lbPages').isVisible(), false);
    assert.equal(await at('#lbPanel .trans-seg').count(), 0);
    assert.equal(await at('.lg-panel-optics').count(), 9);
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
