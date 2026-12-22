import assert from 'node:assert/strict';
import { checkCornerButtons, checkHeaderGradient } from './corner-checks.mjs';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      colorScheme: 'light',
      hasTouch: true,
    });
    const errors = [];
    p.setDefaultTimeout(5500);
    p.on('pageerror', (e) => errors.push(e.message));
    const page = async (mode) => {
      await p.goto(url + '/test/blank.html');
      await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
      await p.evaluate(async (mode) => {
        const { enhance } = await import('/src/liquid-glass.js');
        document.body.innerHTML =
          '<form class="lg-ui" style="padding:38px;background:linear-gradient(25deg,#cd98b9,#9bd5e9);height:76vh"><label for="c">颜色</label><input type="color" data-lg="color" data-lg-edge="gradient" name="ink" id="c" value="#007aff" data-lg-opacity="a"><input id="a" type="range" min="0" max="100" value="65" name="strength"><button type="reset">重置</button></form>';
        const form = document.querySelector('form');
        form.dataset.lgTheme = mode;
        window.before = form.innerHTML;
        window.formEvents = [];
        for (const type of ['input', 'change', 'submit'])
          form.addEventListener(type, (e) => {
            if (type === 'submit') e.preventDefault();
            formEvents.push([type, e.target.name, e.target.value]);
          });
        window.ui = enhance(form, { observe: true });
      }, mode);
      await p.evaluate(() => document.fonts.ready);
    };
    const trigger = p.locator('.lg-color-trigger');
    const layer = p.locator('.lg-menu-layer');
    const menu = p.locator('.lg-colors');
    const modes = menu.locator('.lg-color-modes button');
    const slider = menu.locator('.lg-color-row input[type=range]');
    const open = async () => p.waitForSelector('.lg-menu-layer[data-state=open]');
    const settle = async () => p.waitForSelector(':popover-open', { state: 'hidden' });
    const shot = async (name) => {
      await p.waitForTimeout(200);
      await p.screenshot({ caret: 'initial', path: '.test-output/' + key + '-colors-' + name + '.png' });
    };
    try {
      await page('light');
      await trigger.click();
      await open();
      assert.equal(await menu.locator('.lg-color-tile').count(), 120);
      await shot('grid');
      const outline = layer.locator('.lg-morph-viewport');
      await checkCornerButtons(outline);
      const chrome = await menu.evaluate((panel) => {
        const rect = (el) => el.getBoundingClientRect();
        const center = (el, inner) => {
          const a = rect(el),
            b = rect(el.querySelector(inner));
          return Math.max(
            Math.abs(a.x + a.width / 2 - b.x - b.width / 2),
            Math.abs(a.y + a.height / 2 - b.y - b.height / 2)
          );
        };
        const disc = document.querySelector('.lg-color-disc');
        const icon = panel.querySelector('.lg-color-add');
        const buttons = [...panel.querySelectorAll('.lg-color-heading button.lg-button[data-lg-icon]')];
        const groups = [
          panel.querySelector('.lg-color-heading'),
          ...panel.querySelector('.lg-color-body').children,
        ]
          .filter((n) => n.offsetHeight)
          .map(rect);
        return {
          disc: Math.abs(rect(disc).width - rect(disc).height),
          chip: center(disc, '.lg-color-chip'),
          plus: center(icon, 'svg path'),
          fit: buttons.map((b) => {
            const glass = rect(b.querySelector(':scope > [data-liquid-glass]'));
            return Math.max(Math.abs(glass.width - 60), Math.abs(glass.height - 60));
          }),
          gaps: groups.slice(1).map((r, i) => r.top - groups[i].bottom),
        };
      });
      assert(Math.max(chrome.disc, chrome.chip, chrome.plus) < 0.6, JSON.stringify(chrome));
      assert(chrome.fit.length === 2 && Math.max(...chrome.fit) < 1, JSON.stringify(chrome));
      assert(
        chrome.gaps.every((n) => n >= 12 && n <= 24),
        JSON.stringify(chrome)
      );
      const tile = menu.locator('.lg-color-grid button').nth(42);
      await tile.tap();
      assert.equal(await p.inputValue('#c'), await tile.getAttribute('value'));
      await tile.focus();
      await p.keyboard.press('ArrowDown');
      assert.equal(
        await p.inputValue('#c'),
        await menu.locator('.lg-color-grid button').nth(54).getAttribute('value')
      );
      await modes.nth(1).click();
      const field = menu.locator('.lg-color-field');
      await field.waitFor();
      const r = await field.boundingBox();
      await p.mouse.move(r.x + 10, r.y + 25);
      await p.mouse.down();
      await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 7 });
      await shot('field');
      await p.mouse.up();
      assert.match(await p.inputValue('#c'), /^#0[0-6]f[6-f]f[6-f]$/);
      const committed = await p.evaluate(() => formEvents.filter((e) => e[0] === 'change'));
      assert.equal(committed.length, 3, JSON.stringify(committed));
      await field.focus();
      await p.keyboard.press('Shift+ArrowUp');
      assert.notEqual(await p.inputValue('#c'), committed.at(-1)[2]);
      await p.evaluate(() => (document.querySelector('form').dataset.lgTheme = 'dark'));
      await modes.last().click();
      await slider.first().waitFor();
      const track = await slider.first().boundingBox();
      const num = await menu.locator('.lg-color-row > input').first().boundingBox();
      assert.ok(
        track.width > 180 && Math.abs(track.y + track.height / 2 - num.y - num.height / 2) < 1,
        JSON.stringify({ track, num })
      );
      const checkThumb = async (raised, right) => {
        await p.waitForFunction(() => !ui.get(document.querySelector('#c')).sliders[0].raf);
        const dims = await menu
          .locator('.lg-color-row')
          .first()
          .evaluate((row) => {
            const rect = (q) => row.querySelector(q).getBoundingClientRect();
            const knob = rect('.lg-knob'),
              rail = rect('.lg-track');
            return {
              x: [knob.left - rail.left, rail.right - knob.right],
              y: [knob.top - rail.top, rail.bottom - knob.bottom],
              gap: rect('input:not([type=range])').left - knob.right,
              width: knob.width,
            };
          });
        const end = dims.x[Number(right)];
        assert(Math.abs(end - 4.125) < 0.3 && dims.gap >= 20, JSON.stringify(dims));
        assert(Math.min(...dims.y) >= 2, JSON.stringify(dims));
        assert(raised ? dims.width > 60 : dims.width < 50, JSON.stringify(dims));
      };
      for (const right of [true, false]) {
        await p.mouse.move(track.x + (right ? track.width - 2 : 2), track.y + track.height / 2);
        await p.mouse.down();
        await checkThumb(true, right);
        await p.mouse.up();
        await checkThumb(false, right);
        assert.equal(await slider.first().inputValue(), right ? '255' : '0');
      }
      const hex = menu.locator('.lg-color-hex input');
      await hex.fill('FEA');
      await hex.press('Enter');
      assert.equal(await p.inputValue('#c'), '#ffeeaa');
      await hex.fill('BADzzz');
      assert.equal(await hex.getAttribute('aria-invalid'), 'true');
      await hex.press('Enter');
      assert.equal(await hex.inputValue(), 'FFEEAA');
      await slider.first().press('Home');
      assert.equal(await p.inputValue('#c'), '#00eeaa');
      const number = menu.locator('.lg-color-row > input').nth(1);
      await number.fill('46');
      await number.press('Enter');
      assert.equal(await p.inputValue('#c'), '#002eaa');
      await slider.last().press('ArrowLeft');
      assert.equal(await p.inputValue('#a'), '64');
      await menu.locator('.lg-color-add').click();
      await slider.last().press('End');
      assert.equal(await p.inputValue('#a'), '100');
      await hex.fill('ff9a03');
      await hex.press('Enter');
      await shot('rgb');
      await menu.locator('.lg-color-saved button').first().click();
      assert.equal(await p.inputValue('#c'), '#002eaa');
      assert.deepEqual(await p.evaluate(() => [...new FormData(document.querySelector('form'))]), [
        ['ink', '#002eaa'],
        ['strength', '64'],
      ]);
      assert.equal(await p.evaluate(() => formEvents.some((e) => !e[1])), false);
      await menu.locator('.lg-color-done').click();
      await settle();
      await p.locator('button[type=reset]').click();
      await p.waitForFunction(() =>
        document.querySelector('.lg-color-trigger').getAttribute('aria-label').includes('#007AFF 65%')
      );
      await p.setViewportSize({ width: 320, height: 354 });
      await p.locator('label[for=c]').click();
      await open();
      await shot('small');
      await checkCornerButtons(outline);
      const body = menu.locator('.lg-color-body');
      assert(
        await body.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
          return el.scrollTop > 0 && el.scrollWidth <= el.clientWidth + 1;
        })
      );
      await checkCornerButtons(outline);
      await shot('small-end');
      await checkHeaderGradient(outline);
      assert.equal(await menu.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true);
      await p.keyboard.press('Escape');
      await settle();
      await p.evaluate(() => (document.querySelector('#c').disabled = true));
      assert.equal(await trigger.isDisabled(), true);
      await p.evaluate(() => {
        document.querySelector('#c').disabled = false;
        ui.destroy();
      });
      const after = await p.evaluate(() => [before, document.querySelector('form').innerHTML]);
      assert.equal(after[0], after[1]);
      assert.equal(await layer.count(), 0);
      await p.evaluate(async () => {
        const { GlassColorWell } = await import('/src/liquid-glass.js');
        window.bare = new GlassColorWell(document.querySelector('#c'), {
          opacity: document.querySelector('#a'),
          eyedropper: false,
        });
      });
      await trigger.click();
      await open();
      assert.equal(await menu.locator('.lg-color-drop').isVisible(), false);
      await p.evaluate(() => bare.destroy());
      await p.evaluate(async () => {
        const { GlassColorWell } = await import('/src/liquid-glass.js');
        document.querySelector('#c').removeAttribute('data-lg-opacity');
        window.bare = new GlassColorWell(document.querySelector('#c'));
      });
      await trigger.click();
      await open();
      assert.equal(await slider.count(), 3);
      await p.evaluate(() => bare.destroy());
      assert.equal(await layer.count(), 0);
      await p.setViewportSize({ width: 390, height: 844 });
      await p.goto(
        pathToFileURL('dist/LiquidGlass-components.html').href + '?component=color-wells#components'
      );
      await trigger.waitFor();
      await trigger.click();
      await open();
      const warm = menu.locator('.lg-color-grid button').nth(67);
      await warm.click();
      assert.equal(await p.inputValue('#demo-ink'), await warm.getAttribute('value'));
      await p.keyboard.press('Escape');
      await settle();
      assert.deepEqual(errors, []);
      console.log(key, 'color grid, spectrum, RGB/hex, opacity, native forms, cleanup and offline OK');
    } catch (error) {
      await shot('error');
      console.log('color error', errors, await p.evaluate(() => window.formEvents?.slice(-5)));
      throw error;
    } finally {
      await p.close();
    }
  });
} finally {
  server.close();
}
