import {
  watchMenus,
  checkMenus,
  checkToolbar,
  checkScope,
  checkBlur,
  checkGalleryEdge,
  checkSuggestions,
  checkScale,
  checkGridTrack,
  checkSelection,
  viewSection,
  waitForStartup,
} from './gallery-checks.mjs';
import { chromium } from 'playwright';
import { galleryFixture, galleryOrigin as origin, routeGallery } from './gallery-fixture.mjs';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { join } from 'node:path';
const out = '.test-output';
await mkdir(out, { recursive: true });
const desktop = process.argv.includes('--desktop');
const channels = process.argv.slice(2).filter((arg) => arg !== '--desktop');
if (!channels.length) channels.push('chrome', 'msedge');
const debug = channels.includes('inspect');
for (const channel of channels.filter((s) => s !== 'inspect')) {
  const browser = await chromium.launch({ channel, headless: true });
  try {
    for (const [width, height, appearance, off] of [
      [1536, 953, 'light', false],
      [390, 844, 'dark', false],
      [1280, 868, 'dark', false],
      [1200, 800, 'light', true],
    ]) {
      if (desktop && width < 1200) continue;
      const page = await browser.newPage({
        viewport: { width, height },
        colorScheme: appearance,
        hasTouch: width === 390,
        serviceWorkers: 'block',
      });
      const fixture = galleryFixture(width < 550);
      // All eight work commands are available only on a multi-page work.
      Object.assign(fixture.data('/api/records').items[0], { pages: 3, localPages: [0, 1, 2] });
      const errors = [];
      const prefix = join(out, channel + '-gallery-' + width + '-');
      const shot = async (name) => {
        await page.waitForTimeout(500);
        await page.screenshot({ path: prefix + name + '.png', timeout: 18000 });
      };
      page.setDefaultTimeout(4500);
      page.on('pageerror', (error) => errors.push(error.stack));
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text().slice(0, 180));
      });
      const { media, paths } = await routeGallery(page, fixture, errors);
      const at = (selector) => page.locator(selector).first(),
        click = (selector) => at(selector).click();
      try {
        await page.goto(origin + (off ? '/?glass=off' : '/'));
        await waitForStartup(page);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth > 0);
        await page.waitForTimeout(540);
        await shot('grid');
        const metrics = await page.evaluate(() => ({
          theme: document.documentElement.dataset.glassAppearance,
          boxes: [
            '.toolbar',
            '.filters',
            '.meta',
            '#sideLeft',
            '.grid-wrap',
            '.card',
            '.card img',
            '#btnView',
          ].map((s) => {
            const el = document.querySelector(s);
            if (!el) return s + '?';
            const { x, y, width, height } = el.getBoundingClientRect();
            return [s, ...[x, y, width, height].map(Math.round)].join(' ');
          }),
          cards: document.querySelectorAll('.card').length,
          images: [...document.querySelectorAll('.card img')].filter((i) => i.naturalWidth).length,
        }));
        console.log(
          channel,
          width,
          metrics,
          errors.slice(0, 3),
          Object.keys(Object.fromEntries(paths)).join(' ')
        );
        if (debug) {
          if (width > 500) await click('#btnView');
          else await at('#btnView').evaluate((b) => b.click());
          await shot('view');
          await page.keyboard.press('Escape');
          await page.waitForTimeout(500);
          if (!off && width > 500) {
            await click('#btnAccount');
            await shot('account');
            await page.keyboard.press('Escape');
            await page.waitForTimeout(500);
            await click('.toolbar .lg-picker-button');
            await shot('sort');
          }
          console.log('inspect', errors.slice(0, 4));
          continue;
        }
        assert.equal(metrics.theme, off ? undefined : appearance);
        assert.ok(metrics.cards > 0 && metrics.images > 0);
        assert.deepEqual(errors, []);
        const waitOpen = async (selector) =>
          page.waitForFunction(
            (s) => document.querySelector(s)?.closest('.lg-menu-layer')?.dataset.state === 'open',
            selector
          );
        const settle = () =>
          page.waitForFunction(() => !document.querySelector('.lg-menu-layer:popover-open'));
        const esc = async () => {
          await page.keyboard.press('Escape');
          await settle();
        };
        const before = await page.locator('#sortMode').inputValue();
        if (off) {
          assert.equal(await page.locator('[data-liquid-glass]').count(), 0);
          await click('#btnView');
          assert.ok(await at('#viewPopover').isVisible());
          assert.equal(await at('#glassScaleField').isVisible(), false);
          assert.equal(await at('#glassTintField').isVisible(), false);
          assert.equal(await at('#glassBlurField').isVisible(), false);
          assert.equal(await at('#glassEdgeField').isVisible(), false);
          await click('#btnView');
          assert.equal(await at('#viewPopover').isVisible(), false);
          continue;
        }
        if (width >= 1200) {
          await checkToolbar(page);
          await watchMenus(page);
        }
        const checkWidth = async () =>
          assert.deepEqual(
            await page.evaluate(() =>
              [
                '#btnLeft',
                '.scope-bar',
                '#btnConfig',
                '#btnView',
                '#btnAccount',
                '#btnRight',
                '.search-box',
                '.toolbar .lg-picker-button',
                '#filterPill',
              ].filter((s) => {
                const { x, right, width } = document.querySelector(s).getBoundingClientRect();
                return width < 1 || x < -0.5 || right > innerWidth + 0.5;
              })
            ),
            []
          );
        await checkWidth();
        const toolbarSwitch = await at('#filterPill .lg-switch').boundingBox();
        const filterPill = await at('#filterPill').boundingBox();
        assert.equal(toolbarSwitch.width, width <= 570 ? 56 : width <= 970 ? 64 : 88);
        assert.equal(filterPill.height, width <= 970 ? 44 : 60);
        assert(
          toolbarSwitch.x >= filterPill.x &&
            toolbarSwitch.x + toolbarSwitch.width <= filterPill.x + filterPill.width
        );
        const track = await at('#filterPill .lg-switch .lg-track').boundingBox();
        const funnel = await at('#btnFilter svg').boundingBox();
        const radius = filterPill.height / 2;
        assert(
          Math.abs(
            track.x + track.width - track.height / 2 - (filterPill.x + filterPill.width - radius)
          ) < 0.5
        );
        assert(Math.abs(track.y + track.height / 2 - (filterPill.y + radius)) < 0.5);
        assert(Math.abs(funnel.x + funnel.width / 2 - (filterPill.x + radius)) < 0.5);
        const field = at('#search'),
          suggest = at('#searchSuggest');
        const shell = at('.search-box .lg-search');
        const beforeSearch = await shell.boundingBox();
        assert.equal(beforeSearch.height, width <= 970 ? 44 : 60);
        assert.equal(await shell.locator('#searchSuggest').count(), 0);
        // Click the magnifier, outside the actual input. The wrapper
        // forwards focus before the same click reaches the document.
        await page.mouse.click(beforeSearch.x + 18, beforeSearch.y + beforeSearch.height / 2);
        await checkSuggestions(page, 'searchSuggest');
        assert(
          await field.evaluate((el) => {
            const shell = el.closest('.lg-search');
            return (
              document.activeElement === el &&
              [el, shell, shell.querySelector('[data-liquid-glass]')].every(
                (n) => getComputedStyle(n).outlineStyle === 'none'
              )
            );
          }),
          'Unexpected focus outline around the search box'
        );
        const originalSuggest = await suggest.boundingBox();
        assert(
          originalSuggest && originalSuggest.x >= 0 && originalSuggest.x + originalSuggest.width <= width
        );
        assert(await suggest.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        const initialBox = await field.boundingBox();
        assert(initialBox.width > 35);
        await page.mouse.move(initialBox.x + 6, initialBox.y + initialBox.height / 2);
        await page.mouse.down();
        await page.waitForFunction(() => {
          const shell = document.querySelector('.search-box .lg-search');
          const face = shell.querySelector('[data-liquid-glass]').getBoundingClientRect();
          return Math.abs(face.width - shell.getBoundingClientRect().width - 22) < 0.1;
        });
        await shot('search-held');
        assert.deepEqual(await shell.boundingBox(), beforeSearch);
        assert.deepEqual(await suggest.boundingBox(), originalSuggest);
        await page.mouse.up();
        await click('#searchSuggest [data-term="type:novel"]');
        assert.equal(await field.inputValue(), 'type:novel');
        const clearButton = at('.search-box .lg-clear');
        assert(await clearButton.isVisible());
        await page.waitForFunction(
          () => !document.querySelector('.search-box [data-liquid-glass]').style.transform
        );
        await click('.search-box .lg-clear');
        assert.equal(await field.inputValue(), '');
        assert(await field.evaluate((el) => el === document.activeElement));
        assert(!(await clearButton.isVisible()));
        await checkSuggestions(page, 'searchSuggest');
        // A native overflow region is a tab stop in Chromium. It can keep
        // keyboard focus for scrolling, but must not outlive the editor.
        await page.keyboard.press('Tab');
        assert(await suggest.evaluate((el) => el === document.activeElement));
        await page.keyboard.press('ArrowDown');
        await page.waitForFunction(() => document.getElementById('searchSuggest').scrollTop > 0);
        await page.keyboard.press('Escape');
        assert(await suggest.isHidden());
        assert(await field.evaluate((el) => el === document.activeElement));
        await page.keyboard.press('Shift+Tab');
        await field.focus();
        await checkSuggestions(page, 'searchSuggest');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        assert(await suggest.isHidden());
        await field.blur();
        await page.waitForTimeout(630);
        await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth > 0);
        const card = at('.card[data-pid]');
        if (width >= 1200) {
          const originalPid = await card.getAttribute('data-pid');
          await checkSelection(page, '#counter', false);
          await checkSelection(page, '.card .title', true);
          await checkSelection(page, '.card .author-name', true);
          assert.equal(await at('#lightbox').isVisible(), false);
          assert.equal(await card.getAttribute('data-pid'), originalPid);
          await page.evaluate(() => getSelection().removeAllRanges());
        }
        const beforeMenu = media.length;
        const actions = page.locator('#glassCardActions');
        const peek = page.locator('.glass-card-preview');
        await page.evaluate(() => {
          window.previewCommands = [];
          document.addEventListener('glassaction', (event) => {
            if (!event.detail.item.closest('#glassCardActions')) return;
            window.previewCommands.push(event.detail.value);
            // Never execute copy, share or reveal while probing slide release.
            event.preventDefault();
          });
        });
        if (width === 390) {
          const cdp = await page.context().newCDPSession(page);
          const touch = async (type, el) => {
            const r = el && (await el.boundingBox());
            const points = r ? [{ x: r.x + r.width / 2, y: r.y + r.height / 2, id: 1 }] : [];
            return cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
          };
          await touch('touchStart', card.locator('.frame'));
          await waitOpen('#glassCardActions');
          await touch('touchMove', actions.locator('button').first());
          await touch('touchEnd');
          await page.waitForTimeout(180);
          assert.deepEqual(await page.evaluate(() => window.previewCommands), []);
        } else {
          await card.locator('.frame').click({ button: 'right' });
          await waitOpen('#glassCardActions');
        }
        assert.equal(await actions.locator('button').count(), 8);
        assert.equal(await at('#ctxMenu').isVisible(), false);
        assert.equal(await at('#lightbox').isVisible(), false);
        assert.equal(await peek.locator('canvas').isVisible(), true);
        await shot('context');
        assert.equal(await actions.locator('button > svg[aria-hidden=true]').count(), 8);
        const previewLayout = await actions.evaluate((panel) => {
          const scale = Number(
            getComputedStyle(document.querySelector('#sideLeft')).getPropertyValue('--lg-scale')
          );
          const frame = panel.closest('.lg-morph-frame');
          const image = document.querySelector('.glass-card-preview canvas').getBoundingClientRect();
          const menu = frame.getBoundingClientRect();
          const row = image.right < menu.left || menu.right < image.left;
          const middle = (b) => (row ? b.top + b.height / 2 : b.left + b.width / 2);
          const labels = [...panel.querySelectorAll('button > span')];
          return {
            scale,
            font: parseFloat(getComputedStyle(panel.querySelector('button')).fontSize),
            contour: getComputedStyle(frame).cornerTopLeftShape,
            rows: labels.length,
            wrapped: labels
              .filter(
                (el) =>
                  el.offsetHeight > parseFloat(getComputedStyle(el).lineHeight) + 1 ||
                  el.scrollWidth > el.clientWidth + 1
              )
              .map((el) => el.textContent),
            height: image.height,
            separate: row || image.bottom < menu.top || menu.bottom < image.top,
            inView: [image, menu].every(
              (r) => r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
            ),
            centered: Math.abs(middle(image) - middle(menu)) <= 1,
          };
        });
        assert.equal(previewLayout.rows, 8);
        assert.ok(previewLayout.inView, JSON.stringify(previewLayout));
        if (await at('#lbMore').count())
          assert.ok(previewLayout.centered, JSON.stringify(previewLayout));
        assert.deepEqual(previewLayout.wrapped, []);
        assert(
          Math.abs(previewLayout.font - 16 * previewLayout.scale) < 0.01,
          JSON.stringify(previewLayout)
        );
        if (previewLayout.contour) assert.match(previewLayout.contour, /^superellipse/);
        assert(
          previewLayout.separate && previewLayout.height >= (width === 390 ? 350 : 679),
          JSON.stringify(previewLayout)
        );
        assert.deepEqual(media.slice(beforeMenu), []);
        await esc();
        assert.equal(await card.getAttribute('data-lg-preview-covered'), null);
        if (width === 1280) {
          // Recycled cards must not keep access to an earlier account or work.
          const original = await card.getAttribute('data-pid');
          await card.locator('.card-bm').focus();
          await page.keyboard.press('Shift+F10');
          await waitOpen('#glassCardActions');
          await card.evaluate((el) => (el.dataset.pid = 'new'));
          await settle();
          await card.evaluate((el, id) => (el.dataset.pid = id), original);
          assert.equal(await peek.locator('canvas').evaluate((el) => el.width), 0);
        }
        await click('#btnView');
        await waitOpen('#viewPopover');
        await viewSection(page, 'viewAppearance');
        if (width >= 1200) {
          // A single settings section can fit without scrolling. Exercise
          // real overflow in a shorter window before measuring the thumb.
          await page.setViewportSize({ width, height: 390 });
          // The scroll rail can be attached while its glass is still
          // springing to the shorter height.
          await page.waitForFunction(() => {
            const panel = document.getElementById('viewPopover');
            const frame = panel.parentElement;
            const rail = frame.querySelector('.lg-scrollbar');
            return (
              rail &&
              frame.getBoundingClientRect().height === panel.offsetHeight &&
              rail.offsetHeight + rail.offsetTop * 2 === panel.clientHeight
            );
          });
          const spacing = await at('#viewPopover').evaluate((el) => {
            const r = el.getBoundingClientRect();
            const t = el.parentNode.querySelector('.lg-scrollbar').getBoundingClientRect();
            const thumb = el.parentNode.querySelector('.lg-scroll-thumb').getBoundingClientRect();
            return [
              t.top - r.top,
              r.bottom - t.bottom,
              r.right - thumb.right,
              el.offsetWidth - el.clientWidth,
            ].map(Math.round);
          });
          assert.deepEqual(spacing, [39, 39, 6, 0]);
          await page.setViewportSize({ width, height });
          await checkSelection(page, '#viewPopover .pop-title', false);
          await checkSelection(page, '#viewPopover .pop-label', false);
          await page.waitForTimeout(500);
        }
        const chosen = appearance === 'light' ? 'dark' : 'light';
        await click('#glassTheme [data-mode=' + chosen + ']');
        assert.equal(await at('html').getAttribute('data-glass-appearance'), chosen);
        const tint = at('#glassTint');
        const storageKey = 'perview.liquid-glass.tint.v1';
        const state = () =>
          page.evaluate((key) => {
            const el = (selector) => document.querySelector(selector);
            const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
            const alpha = (selector) => {
              ctx.clearRect(0, 0, 1, 1);
              ctx.fillStyle = getComputedStyle(el(selector)).backgroundColor;
              ctx.fillRect(0, 0, 1, 1);
              return ctx.getImageData(0, 0, 1, 1).data[3];
            };
            const menu = '.lg-menu-layer:popover-open';
            const pop = el('#viewPopover');
            const open = !!pop.closest(menu);
            if (!open)
              return {
                open,
                opacity: +getComputedStyle(el('#btnView')).opacity,
                viewAlpha: alpha('#btnView > [data-liquid-glass]'),
              };
            return {
              value: +el('#glassTint').value,
              stored: localStorage.getItem(key),
              open,
              label: el('#glassTint').getAttribute('aria-valuetext'),
              disabled: el('#glassTint').disabled,
              fillAlpha: [
                '#btnLeft > [data-liquid-glass]',
                '.glass-tint-sample > [data-liquid-glass]',
                menu + ' .lg-morph-base > span',
                '.side',
                '.toolbar .search-box .lg-search > [data-liquid-glass]',
                '.toolbar .lg-picker-button > [data-liquid-glass]',
              ].map(alpha),
              ink: getComputedStyle(el('.glass-tint-sample')).color,
              art: getComputedStyle(el('.card img')).opacity,
              overflow: pop.scrollWidth - pop.clientWidth,
              optics: [...pop.querySelectorAll('.glass-tint-sample feDisplacementMap')].map(
                (s) => +s.getAttribute('scale')
              ),
            };
          }, storageKey);
        // While the menu owns the glass the hidden button's coating has
        // zero coverage. Measure the actual button after each return.
        const returnedView = async () => {
          await esc();
          const closed = await state();
          assert(!closed.open && closed.opacity === 1);
          await click('#btnView');
          await waitOpen('#viewPopover');
          await tint.scrollIntoViewIfNeeded();
          return closed.viewAlpha;
        };
        await tint.scrollIntoViewIfNeeded();
        const initial = await state();
        assert.equal(initial.value, 50);
        assert.deepEqual(initial.optics, [40, 40]);
        const initialView = await returnedView();
        const box = await tint.boundingBox();
        // The water lens follows the finger. The storage write is deferred.
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * 0.24, box.y + box.height / 2, { steps: 6 });
        const preview = await state();
        assert(preview.open && preview.value < 40 && preview.stored === null, JSON.stringify(preview));
        await page.mouse.up();
        assert.equal((await state()).stored, String(preview.value));
        await tint.press('Home');
        const clear = await state();
        if (width === 1536) await shot('tint-clear');
        const clearView = await returnedView();
        await tint.press('End');
        const heavy = await state();
        if (width === 1536) await shot('tint-full');
        const heavyView = await returnedView();
        assert(clear.open && heavy.open && clear.value === 0 && heavy.value === 100);
        assert(clear.label.includes('通透') && heavy.label.includes('浓郁'));
        const coatings = initial.fillAlpha.map((_, i) =>
          [clear, initial, heavy].map((s) => s.fillAlpha[i])
        );
        coatings.push([clearView, initialView, heavyView]);
        for (const [i, samples] of coatings.entries()) {
          assert(
            samples[0] + 18 < samples[1] && samples[1] + 18 < samples[2],
            `${width} tint ${i}: ${samples}`
          );
        }
        for (const item of [preview, clear, initial, heavy]) {
          assert.equal(item.ink, initial.ink);
          assert.equal(item.art, '1');
          assert(item.overflow < 2);
          assert.deepEqual(item.optics, initial.optics);
        }
        await click('#glassTintReset');
        assert.deepEqual((await state()).fillAlpha, initial.fillAlpha);
        assert.equal(await at('#optWidth').inputValue(), '210');
        await tint.press('ArrowRight');
        assert.equal((await state()).stored, '51');
        if (width === 390) {
          await page.emulateMedia({ contrast: 'more' });
          await page.waitForFunction(() => document.querySelector('#glassTint').disabled);
          const limited = await state();
          assert.equal(limited.stored, '51');
          assert.equal(limited.value, 100);
          await page.emulateMedia({ contrast: 'no-preference' });
          await page.waitForFunction(() => !document.querySelector('#glassTint').disabled);
          assert.equal((await state()).value, 51);
        }
        if (width >= 1200) {
          await checkBlur(page);
          await checkGalleryEdge(page);
          await checkScale(page);
        }
        console.log('gallery tint', width, coatings);
        await viewSection(page, 'viewCards');
        await click('#optRatio [data-v="1:1"]');
        assert.equal(await at('#optRatio [data-v="1:1"]').getAttribute('aria-pressed'), 'true');
        assert.equal(await at('#optRatio .on').getAttribute('data-v'), '1:1');
        const viewSwitch = await at('#viewPopover .switch:has(#optShowTags) .lg-switch').boundingBox();
        assert.equal(viewSwitch.width, 88);
        assert.equal(viewSwitch.height, 52);
        assert.equal((await at('#optWidth').boundingBox()).height, 52);
        const toggle = await at('#optShowTags').isChecked();
        await click('#viewPopover .switch:has(#optShowTags) .lg-switch');
        assert.notEqual(await at('#optShowTags').isChecked(), toggle);
        await at('#optWidth').focus();
        await page.keyboard.press('ArrowRight');
        assert.equal(await at('#optWidth').inputValue(), '220');
        assert.equal(await at('#optWidthVal').textContent(), '220px');
        await shot('preference');
        await esc();
        assert.equal(await page.evaluate(() => document.activeElement.id), 'btnView');
        await click('.toolbar .lg-picker-button');
        await waitOpen('.toolbar .lg-picker .lg-menu');
        const sortLayer = at('.toolbar .lg-picker .lg-menu-layer');
        assert(await sortLayer.evaluate((node) => node.hasAttribute('data-pull-down')));
        const choice = at('.toolbar .lg-picker [data-value=random]');
        const lastRow = await choice.boundingBox();
        const sortFace = await at('.toolbar .lg-picker .lg-morph-frame').boundingBox();
        assert.equal(lastRow.height, 36 * 1.375);
        assert(Math.abs(sortFace.y + sortFace.height - lastRow.y - lastRow.height - 10 * 1.375) < 1);
        await page.mouse.move(lastRow.x + lastRow.width / 2, lastRow.y + lastRow.height / 2);
        await page.mouse.down();
        await page.waitForSelector('.toolbar .lg-picker [data-value=random][data-lg-tracked]');
        // The panel deforms immediately under contact. Compare the two
        // current DOMRects from each of several frames, including the pull.
        const alignment = await choice.evaluate(async (row) => {
          const pill = row.closest('.lg-menu-layer').querySelector('.lg-menu-capsule');
          const frames = [];
          for (let i = 0; i < 10; ++i) {
            await new Promise(requestAnimationFrame);
            const c = pill.getBoundingClientRect(),
              r = row.getBoundingClientRect();
            frames.push(['left', 'top', 'right', 'bottom'].map((axis) => c[axis] - r[axis]));
          }
          return frames;
        });
        assert(
          alignment.flat().every((delta) => Math.abs(delta) < 1),
          JSON.stringify(alignment)
        );
        assert.equal(await at('#sortMode').inputValue(), before);
        await shot('sort-contact');
        // An abandoned slide outside the panel should leave the sort unchanged.
        await page.mouse.move(sortFace.x + 20, sortFace.y + sortFace.height + 45, { steps: 6 });
        await page.mouse.up();
        assert.equal(await sortLayer.getAttribute('data-state'), 'open');
        assert.equal(await at('#sortMode').inputValue(), before);
        assert.equal(await sortLayer.locator('[data-lg-tracked]').count(), 0);
        await page.mouse.click(5, 5);
        await settle();
        await click('.toolbar .lg-picker-button');
        await waitOpen('.toolbar .lg-picker .lg-menu');
        await click('.toolbar .lg-picker [data-value=pubAsc]');
        await settle();
        assert.equal(await at('#sortMode').inputValue(), 'pubAsc');
        await checkWidth();
        await click('.toolbar .lg-picker-button');
        await waitOpen('.toolbar .lg-picker .lg-menu');
        const longest = at('.toolbar .lg-picker [data-value=pubAsc]');
        assert.equal(await longest.getAttribute('aria-checked'), 'true');
        assert.equal((await longest.boundingBox()).height, lastRow.height);
        await click('.toolbar .lg-picker [data-value=random]');
        await settle();
        assert.equal(await at('#sortMode').inputValue(), 'random');
        assert.ok(await at('#btnReshuffle').isVisible());
        assert.notEqual(before, 'random');
        await checkWidth();
        await click('#btnAccount');
        await waitOpen('#accountPop');
        await click('#accountPop [data-op=cookie]');
        assert.ok(await at('#accountPop textarea').isVisible());
        await click('#accountPop [data-act=edit-cancel]');
        await esc();
        await click('#btnAccount');
        await waitOpen('#accountPop');
        await esc();
        const beforeEdit = await at('.toolbar').boundingBox();
        await click('#btnFilter');
        await page.waitForTimeout(390);
        assert.ok(await at('#filterBox').isVisible());
        const editor = await at('#filterBox .lg-search').boundingBox();
        const pill = await at('#filterPill').boundingBox();
        assert(Math.abs(editor.y - pill.y) < 1 && editor.x >= pill.x + pill.width);
        assert.equal((await at('.toolbar').boundingBox()).height, beforeEdit.height);
        assert(await at('#defaultFilter').evaluate((el) => document.activeElement === el));
        await checkSuggestions(page, 'filterSuggest');
        await page.keyboard.press('Escape');
        await at('#filterSuggest').waitFor({ state: 'hidden' });
        const filter = await at('#filterEnabled').isChecked();
        await click('#filterPill .lg-switch');
        assert.notEqual(await at('#filterEnabled').isChecked(), filter);
        await click('#btnFilter');
        if (!(await at('#sideLeft').isVisible())) await click('#btnLeft');
        const picker = at('#authorFilter .lg-picker-button');
        await picker.waitFor();
        assert.ok(await at('#authorSort').isHidden());
        assert.ok(
          await picker.evaluate((el) => {
            const face = el.querySelector('[data-glass-content]');
            const tool = document.querySelector('.toolbar .lg-picker-button');
            const a = el.getBoundingClientRect(),
              b = face.getBoundingClientRect();
            return (
              getComputedStyle(face).justifyContent ===
                getComputedStyle(tool.querySelector('[data-glass-content]')).justifyContent &&
              getComputedStyle(el).color === getComputedStyle(tool).color &&
              Math.abs(a.left + a.right - b.left - b.right) < 1 &&
              !face.matches(':empty') &&
              face.scrollWidth <= face.clientWidth + 2
            );
          }),
          'The author picker should use the toolbar picker template'
        );
        for (const value of ['score', 'count']) {
          await picker.click();
          await waitOpen('#authorFilter .lg-picker .lg-menu');
          await click('#authorFilter .lg-picker [data-value=' + value + ']');
          await settle();
          assert.equal(await at('#authorSort').inputValue(), value);
        }
        if (width > 970) {
          const row = at('#sideList [data-author]');
          const name = row.locator('.name');
          const slider = row.getByRole('slider');
          const checkAuthorRow = async (trailing) => {
            const metrics = await row.evaluate((el, selector) => {
              const bounds = el.getBoundingClientRect();
              const name = el.querySelector('.name').getBoundingClientRect();
              const right = el.querySelector(selector).getBoundingClientRect();
              return {
                height: bounds.height,
                capsule: parseFloat(getComputedStyle(el).borderTopLeftRadius) >= bounds.height / 2,
                singleLine:
                  Math.abs(name.top + name.bottom - right.top - right.bottom) <= 1 &&
                  name.right < right.left &&
                  right.right <= bounds.right,
                overflow: el.scrollWidth - el.clientWidth,
              };
            }, trailing);
            assert.deepEqual(metrics, { height: 40, capsule: true, singleLine: true, overflow: 0 });
          };
          const ratingState = () =>
            slider.evaluate((el) => [
              +getComputedStyle(el).opacity,
              getComputedStyle(el).pointerEvents,
              getComputedStyle(el.parentElement.querySelector('.cnt')).visibility,
            ]);
          await page.mouse.move(2, 2);
          const before = await name.boundingBox();
          assert.deepEqual(await ratingState(), [0, 'none', 'visible']);
          await checkAuthorRow('.cnt');
          await shot('authors');
          await name.hover();
          assert.deepEqual(await ratingState(), [1, 'auto', 'hidden']);
          assert.deepEqual(await name.boundingBox(), before);
          await checkAuthorRow('.as-stars');
          await shot('author-hover');
          await page.mouse.move(2, 2);
          assert.deepEqual(await ratingState(), [0, 'none', 'visible']);
          await name.focus();
          await page.keyboard.press('Tab');
          assert.ok(await slider.evaluate((el) => document.activeElement === el));
          assert.deepEqual(await ratingState(), [1, 'auto', 'hidden']);
          await page.keyboard.press('Tab');
          assert.deepEqual(await ratingState(), [0, 'none', 'visible']);
        }
        await click('#sideTabs [data-panel=tags]');
        assert.equal(await at('#sideTabs .active').getAttribute('data-panel'), 'tags');
        await at('#sideTabs [data-panel=tags]').focus();
        await page.keyboard.press('ArrowLeft');
        assert.equal(await at('#sideTabs .active').getAttribute('data-panel'), 'authors');
        await click('#btnLeft');
        await click('#btnRight');
        assert.ok(await at('#sideRight').isVisible());
        await shot('right');
        await click('#btnRight');
        const count = paths.get('/api/records');
        if (width >= 1200) {
          await checkMenus(page);
          await checkScope(page);
        } else await click('#scopeBar [data-v=private]');
        await page.waitForTimeout(270);
        assert.equal(await at('#scopeBar [data-v=private]').getAttribute('aria-pressed'), 'true');
        assert.ok(paths.get('/api/records') > count);
        await at('.grid-wrap').evaluate((e) => {
          e.scrollTop = 1800;
        });
        await page.waitForTimeout(360);
        assert.ok(await at('.grid-wrap').evaluate((e) => e.scrollTop > 500));
        await shot('scroll');
        assert.ok(await at('.toolbar').evaluate((e) => e.hasAttribute('data-over-art')));
        assert.equal(
          await at('.toolbar > .lg-scroll-edge').evaluate((el) =>
            el.style.getPropertyValue('--lg-edge-progress')
          ),
          '1'
        );
        assert.equal(
          await at('.toolbar > .lg-scroll-edge').evaluate((el) => getComputedStyle(el).backdropFilter),
          'none'
        );
        assert.ok(
          await at('.grid-wrap').evaluate(
            (e) =>
              e.getBoundingClientRect().top <
              document.querySelector('.toolbar').getBoundingClientRect().bottom - 30
          )
        );
        if (width >= 1200) await checkGridTrack(page);
        await at('.grid-wrap').evaluate((e) => {
          e.scrollTop = 0;
        });
        await page.waitForTimeout(300);
        assert.ok(await at('.toolbar > .lg-scroll-edge').evaluate((el) => el.hidden));
        await page.evaluate(() => {
          Object.assign(document.querySelector('.card')._record, {
            description: '清晨山间的云海。',
            url: 'https://example.invalid/landscape',
          });
          window.fly = [];
          document.addEventListener(
            'click',
            (e) => {
              const el = e.target.closest('.glass-card-preview,.card .frame');
              if (!el) return;
              const { x, y, width, height } = el.getBoundingClientRect();
              window.flyOrigin = { x, y, width, height };
            },
            true
          );
          // Record the visible bounds. The original gallery transfers a
          // canvas, newer versions animate the stage clip and a return mask.
          const watch = (node, live = () => node.isConnected) => {
            const rect = () => {
              const { x, y, width, height } = node.getBoundingClientRect();
              return { x, y, width, height };
            };
            const animation = { from: rect() };
            window.fly.push(animation);
            const follow = () => {
              if (!live()) return;
              animation.last = rect();
              requestAnimationFrame(follow);
            };
            follow();
          };
          const viewer = document.getElementById('lightbox');
          const opening = () => viewer.classList.contains('glass-opening');
          const start = new MutationObserver(() => {
            const clip = viewer.querySelector('.glass-photo-viewport');
            if (opening() && clip?.getAnimations().length) {
              start.disconnect();
              watch(clip, opening);
            }
          });
          start.observe(viewer, { attributeFilter: ['class'] });
          new MutationObserver((mutations) => {
            for (const m of mutations)
              for (const node of m.addedNodes) {
                if (!node.classList?.contains('lg-photo-transfer')) continue;
                watch(node.querySelector('.glass-return-clip,canvas'));
              }
          }).observe(document.body, { childList: true });
        });
        if (width === 390) {
          await at('.card .frame').click({ button: 'right' });
          await waitOpen('#glassCardActions');
          await peek.click();
          await settle();
        } else {
          await click('.card .frame');
        }
        await page.waitForFunction(() => document.getElementById('lbImage').naturalWidth > 0);
        const image = await at('#lbImage').getAttribute('src');
        await page.waitForFunction(
          () => !document.querySelector('.lg-photo-transfer, #lightbox.glass-opening')
        );
        const endBox = await at('#lbImage').boundingBox();
        const verifyBox = (a, b) => {
          assert.ok(a && b, JSON.stringify({ a, b }));
          for (const k of ['x', 'y', 'width', 'height'])
            assert.ok(Math.abs(a[k] - b[k]) < 1, JSON.stringify({ a, b }));
        };
        const [first] = await page.evaluate(() => fly);
        verifyBox(first?.from, await page.evaluate(() => flyOrigin));
        verifyBox(first?.last, endBox);
        await shot('viewer');
        if (width >= 1200) {
          const count = () => media.filter(([, path]) => path.startsWith('/api/open')).length;
          const previous = count();
          await checkSelection(page, '#lbPanel h3', true);
          await checkSelection(page, '#lbPanel .author', true);
          await checkSelection(page, '#lbPanel .tc-orig', true);
          await checkSelection(page, '#lbPanel .section > span', false);
          assert.equal(count(), previous);
          // The isolated route above fulfills this request in memory.
          await Promise.all([
            page.waitForResponse((r) => r.url() === origin + '/api/open-external'),
            click('#lbPanel h3'),
          ]);
          assert.equal(count(), previous + 1);
        }
        if (width === 390) {
          const version = at('.media-seg [data-media-version=orig]');
          assert.ok(
            await at('#lbPanelBody').evaluate(
              (el) =>
                el.scrollHeight <= el.clientHeight + 1 &&
                el.parentElement.scrollHeight > el.parentElement.clientHeight
            )
          );
          await version.scrollIntoViewIfNeeded();
          await shot('media');
          const until = await version.boundingBox();
          assert.ok(until && until.height >= 32);
          assert(
            await version.evaluate((button) => {
              const host = button.parentElement;
              return (
                LiquidGlassJS.controlFor(host) instanceof LiquidGlassJS.GlassSegment &&
                host.querySelectorAll('[data-glass-selector]').length === 1 &&
                host.querySelectorAll('[data-glass-inset]').length === 1 &&
                !host.querySelector('.lg-button')
              );
            })
          );
          await page.mouse.move(until.x + 12, until.y + 12);
          await page.mouse.down();
          await page.waitForFunction(() => {
            const host = document.querySelector('.media-seg');
            return (
              host.dataset.lgLifted === 'held' &&
              parseFloat(getComputedStyle(host.querySelector('[data-glass-selector]')).opacity) > 0 &&
              host.querySelector('[aria-pressed=true]').dataset.mediaVersion === 'orig' &&
              host.querySelector('.on').dataset.mediaVersion === 'compressed'
            );
          });
          await page.mouse.move(until.x + until.width + 20, until.y + 12, { steps: 5 });
          await page.mouse.up();
          await page.waitForFunction(() => {
            const host = document.querySelector('.media-seg');
            return !host.dataset.lgLifted && host.querySelector('[aria-pressed=true].on');
          });
          assert.equal(await at('.media-seg .on').getAttribute('data-media-version'), 'compressed');
          assert.equal(await at('#lbImage').getAttribute('src'), image);
        }
        if (width === 390) {
          await click('#lbClose');
          await page.waitForSelector('.lg-photo-transfer', { state: 'detached' });
          const second = await page.evaluate(() => fly[1]);
          verifyBox(second?.from, endBox);
          verifyBox(second?.last, await at('.card .frame').boundingBox());
          await click('.card .frame');
          await page.waitForFunction(() => document.getElementById('lbImage').naturalWidth > 0);
          assert.equal(await at('#lbPanel').evaluate((el) => el.scrollTop), 0);
        }
        const beforeNext = await at('#lbImage').getAttribute('src');
        await click('#lbNext');
        await page.waitForFunction(
          (old) => document.getElementById('lbImage').getAttribute('src') !== old,
          beforeNext
        );
        assert.equal(await page.locator('[data-lg-transfer-covered]').count(), 0);
        await page.keyboard.press('Escape');
        assert.equal(await at('#lightbox').isVisible(), false);
        await page.reload();
        await page.waitForFunction(() => !!document.querySelector('.card img'));
        assert.equal(await at('html').getAttribute('data-glass-appearance'), chosen);
        assert.equal(await at('#glassTint').inputValue(), '51');
        if (width >= 1200) assert.equal(await at('#glassBlur').inputValue(), '49');
        assert.deepEqual(errors, []);
        console.log('gallery ok', channel, width);
      } catch (error) {
        await shot('problem').catch((e) => console.warn('Diagnostic screenshot failed:', e.message));
        console.error('gallery errors', errors.slice(0, 4));
        if (!debug) throw error;
        console.error(error.message.slice(0, 400));
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}
