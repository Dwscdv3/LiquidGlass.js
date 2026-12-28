// Drag the actual controls in an offline gallery. The hit area stays put
// while the lens moves, so inspect the moving face and every scroll port.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { galleryFixture, galleryOrigin, routeGallery } from './gallery-fixture.mjs';
import { viewSection, waitForStartup } from './gallery-checks.mjs';

const channels = process.argv.slice(2);
if (!channels.length) channels.push('chrome', 'msedge');
await mkdir('.test-output', { recursive: true });
for (const channel of channels) {
  const browser = await chromium.launch({ channel });
  const errors = [];
  try {
    const page = await browser.newPage({
      viewport: { width: 1376, height: 850 },
      offline: true,
      serviceWorkers: 'block',
      colorScheme: 'dark',
    });
    page.setDefaultTimeout(12000);
    page.on('pageerror', (error) => errors.push(error.message));
    const fixture = galleryFixture();
    Object.assign(fixture.data('/api/records').items[0], {
      pages: 6,
      localPages: [0, 1, 2, 3, 4, 5],
      description: '清晨的湖水与云海。',
      desc_trans: 'A lake at dawn.',
    });
    await routeGallery(page, fixture, errors);
    await page.goto(galleryOrigin, { timeout: 30000 });
    await waitForStartup(page);
    await page.evaluate(() => document.fonts.ready);
    const at = (sel) => page.locator(sel).first();
    let checked = 0;
    async function drag(selector, dx, dy, from = 0.5) {
      const target = at(selector);
      const atRest = () =>
        page.waitForFunction(
          (sel) => !document.querySelector(sel)?.hasAttribute('data-lg-lifted'),
          selector
        );
      await target.scrollIntoViewIfNeeded();
      await atRest();
      const b = await target.boundingBox();
      const x = b.x + b.width * from;
      const y = b.y + b.height * 0.5;
      const label = [channel, page.viewportSize().width, selector].join(' ');
      const read = () =>
        target.evaluate((el) => {
          const face =
            el.querySelector(':scope > [data-glass-selector]') ||
            el.querySelector(':scope > [data-liquid-glass]');
          const b = face.getBoundingClientRect();
          const boxes = {};
          for (let host = el.parentElement; host; host = host.parentElement) {
            const s = getComputedStyle(host);
            if (s.overflow === 'visible') continue;
            const label = host.id || host.classList[0] || host.localName;
            const a = host.getBoundingClientRect();
            const x = a.left + host.clientLeft;
            const y = a.top + host.clientTop;
            const bleed = s.overflow === 'clip' ? parseFloat(s.overflowClipMargin) || 0 : 0;
            boxes[label] = {
              x: host.scrollWidth - host.clientWidth,
              y: host.scrollHeight - host.clientHeight,
              left: host.scrollLeft,
              top: host.scrollTop,
              clip:
                Math.max(
                  x - b.left,
                  y - b.top,
                  b.right - x - host.clientWidth,
                  b.bottom - y - host.clientHeight
                ) - bleed,
            };
          }
          return { lift: el.dataset.lgLifted, w: Math.round(b.width), boxes };
        });
      await page.mouse.move(x, y);
      const before = await read();
      await page.mouse.down();
      await page.waitForTimeout(150);
      const press = await read();
      await page.mouse.move(x + dx, y + dy, { steps: 6 });
      await page.waitForTimeout(180);
      const held = await read();
      await page.mouse.up();
      const release = await read();
      await atRest();
      const restored = await read();
      assert.equal(held.lift, 'held', label);
      assert.ok(Math.max(press.w, held.w) > before.w + 2, label + ' did not expand');
      assert.ok(Math.abs(restored.w - before.w) <= 1, label + ' did not return to rest');
      for (const [phase, state] of Object.entries({ press, held, release, restored })) {
        for (const [key, box] of Object.entries(state.boxes)) {
          const original = before.boxes[key] || { x: 0, y: 0, left: 0, top: 0 };
          const message = [label, phase, key, JSON.stringify({ original, box })].join(' ');
          assert.ok(box.clip <= 1, message);
          assert.ok(box.x <= original.x + 1 && box.y <= original.y + 1, message);
          assert.equal(box.left, original.left, message);
          assert.equal(box.top, original.top, message);
        }
      }
      checked++;
    }
    async function checkLabels(selector, count, minWidth, minHeight) {
      const buttons = await page.locator(selector).evaluateAll((nodes) =>
        nodes.map((button) => {
          const text = document.createRange();
          text.selectNodeContents(button);
          return {
            label: button.innerText,
            width: button.clientWidth,
            height: button.clientHeight,
            lines: text.getClientRects().length,
            overflow: button.scrollWidth - button.clientWidth,
          };
        })
      );
      console.log(page.viewportSize().width, selector, JSON.stringify(buttons));
      assert.equal(buttons.length, count);
      for (const b of buttons) {
        assert.ok(b.label && b.lines === 1 && b.overflow <= 1, JSON.stringify(b));
        assert.ok(b.width >= minWidth && b.height >= minHeight, JSON.stringify(b));
      }
    }
    await at('#sideList [data-author]').waitFor();
    await drag('#scopeBar .sc-group', 95, 85);
    await drag('.side-query-row .lg-search', -140, -125);
    await drag('#followsRefresh', 140, 70);
    await drag('#sideTabs', -160, -150, 0.25);
    await at('#sideTabs [data-panel=tags]').click();
    await drag('#tagSettingsToggle', 120, -115);
    await at('#btnView').click();
    await at('#viewPopover .lg-segment').waitFor();
    await page.waitForTimeout(520);
    await viewSection(page, 'viewAppearance');
    await drag('#glassTheme', -180, -80, 0.18);
    await viewSection(page, 'viewCards');
    await drag('#optRatio', 185, 50, 0.85);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(480);
    await at('.card[data-pid="10000"] .frame').click();
    await at('.media-seg').waitFor();
    await page.waitForTimeout(580);
    await drag('.trans-seg', -160, 0, 0.16);
    await drag('.media-seg', 145, 0, 0.75);
    await drag('.media-actions button:last-of-type', 110, 120);
    for (const [width, height] of [
      [390, 844],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(350);
      assert.ok(await at('#lbPages .lb-page-thumb').isVisible());
      await checkLabels('#lbPanel .lg-segment button', 5, 40, 36);
      await drag('.trans-seg', -160, 0, 0.16);
      const panel = at('#lbPanel');
      const shot = (label) =>
        panel.screenshot({
          path: '.test-output/' + channel + '-overflow-' + width + '-' + label + '.png',
        });
      await shot('translation');
      // The entire tray scrolls on phones. Exercise the end stop, where the
      // quality control and the bottom action are both on screen.
      await panel.evaluate((el) => (el.scrollTop = el.scrollHeight));
      await shot('quality');
      await drag('.media-seg', 145, 0, 0.75);
      await drag('.media-actions button:last-of-type', 110, 120);
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(480);
    for (const [width, height] of [
      [820, 390],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(320);
      await drag('#scopeBar .sc-group', 105, 90);
      if (width === 390) {
        assert.ok(await at('#scopeBar').evaluate((el) => el.scrollWidth > el.clientWidth));
      }
      await at('#btnLeft').click();
      await page.waitForTimeout(250);
      await at('#sideTabs [data-panel=tags]').click();
      const settings = at('#tagSettingsToggle');
      if ((await settings.getAttribute('aria-expanded')) !== 'true') await settings.click();
      if (height === 390) {
        assert.ok(
          await at('.glass-side-filters').evaluate((el) => {
            el.scrollTop = el.scrollHeight;
            const moved = el.scrollTop > 0;
            el.scrollTop = 0;
            return moved;
          }),
          'short landscape drawer must still scroll'
        );
      }
      await drag('#tagSettingsToggle', 110, -120);
      await at('#btnLeft').click();
    }
    await at('#btnView').click();
    await at('#viewPopover .lg-segment').waitFor();
    await page.waitForTimeout(520);
    await drag('#optRatio', 145, 40, 0.86);
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(480);
    await drag('#scopeBar .sc-group', 95, 90);
    const scope = await at('#scopeBar').boundingBox();
    assert.ok(scope.x >= -1 && scope.x + scope.width <= 321, JSON.stringify(scope));
    await at('#btnView').click();
    await at('#viewPopover .lg-segment').waitFor();
    await page.waitForTimeout(520);
    await viewSection(page, 'viewAppearance');
    await drag('#glassTheme', -145, 0, 0.18);
    await viewSection(page, 'viewCards');
    await drag('#optRatio', 140, 0, 0.86);
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
    console.log(channel, checked, 'gallery drags, clip margins and native scrolling OK');
    await page.close();
  } finally {
    await browser.close();
  }
}
