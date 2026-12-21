import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { topics } from '../demo/inventory.js';

const { server, url } = await serve();
const dir = '.test-output/';
await mkdir(dir, { recursive: true });

async function run(browser, key, offline = false) {
  const p = await browser.newPage({
    viewport: { width: 1320, height: 880 },
    deviceScaleFactor: offline ? 2 : 1,
    colorScheme: offline ? 'dark' : 'light',
    locale: 'zh-CN',
    timezoneId: 'America/Los_Angeles',
  });
  const errors = [],
    remote = [];
  p.on('pageerror', (e) => {
    console.error(e.stack);
    errors.push(e.message);
  });
  p.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(url)) remote.push(r.url());
  });
  p.setDefaultTimeout(6200);
  const prefix = key + (offline ? '-offline' : '-module');
  const shot = async (name, el) => {
    await p.waitForTimeout(110);
    await (el || p).screenshot({ path: dir + prefix + '-ui-' + name + '.png' });
  };
  const area = (slug) => p.locator('[data-example="' + slug + '"]');
  const q = (slug, selector) => area(slug).locator(selector);
  const active = p.locator('.lg-menu-layer:popover-open');
  const closed = () => active.waitFor({ state: 'hidden' });
  const open = () => p.waitForSelector('.lg-menu-layer:popover-open[data-state=open]');
  const select = (category) => p.click('[data-category="' + category + '"]');
  const move = async (el, dx = 0, dy = 0) => {
    await el.scrollIntoViewIfNeeded();
    const b = await el.boundingBox();
    const x = b.x + b.width / 2 + dx,
      y = b.y + b.height / 2 + dy;
    await p.mouse.move(x, y);
    return { x, y, b };
  };
  await p.goto(
    offline ? pathToFileURL(resolve('dist/LiquidGlass-components.html')).href : url + '/#components'
  );
  await p.waitForSelector('#catalog-query');
  await p.evaluate(() => document.fonts.ready);
  assert.equal(await p.locator('.case-card:visible').count(), 12);
  const font = await p.evaluate(async () => {
    const faces = await document.fonts.load('500 17px "LiquidGlass SC"', '查看相册');
    return faces.map((f) => [f.family, f.status]);
  });
  assert(font.length && font.every((f) => f[1] === 'loaded'));
  await shot('top');
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument');
  const fonts = async (selector) => {
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    return fonts;
  };
  const families = await fonts('#menu-choice');
  console.log(
    prefix,
    'fonts',
    families.map((f) => [f.familyName, f.postScriptName, f.isCustomFont])
  );
  assert(
    families.some((f) => f.isCustomFont && /Noto|LG UI|LGUI/i.test(f.familyName + f.postScriptName))
  );
  await p.locator('#catalog-query').fill('Slider');
  assert.equal(await p.locator('.case-card:visible').count(), 1);
  await p.locator('#catalog-query').fill('xyz-missing');
  await p.waitForSelector('#catalog-no-results:not([hidden])');
  await p.click('#catalog-no-results button');
  assert.equal(await p.locator('.case-card:visible').count(), topics.length);
  await p.evaluate(() => document.fonts.ready);
  const ids = await p.evaluate(() => Array.from(document.querySelectorAll('[id]'), (n) => n.id));
  assert.deepEqual(
    ids.filter((n, i) => n && ids.indexOf(n) !== i),
    []
  );
  await p.emulateMedia({ reducedMotion: 'reduce' });
  const galleryBar = q('tab-bars', '.lg-tabs');
  for (const w of [1280, 920, 720, 390, 320]) {
    await p.setViewportSize({ width: w, height: 830 });
    const sizes = w === 1280 || w === 320 ? [1, 1.25, 1.5, 1.375] : [1.375];
    for (const size of sizes) {
      await galleryBar.evaluate(
        (el, rtl) => (el.dir = rtl ? 'rtl' : 'ltr'),
        (w === 320 && size !== 1.375) || (w === 1280 && size === 1.25)
      );
      await p.selectOption('#catalog-scale', String(size));
      await p.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      const extent = await q('toggles', '.lg-switch')
        .first()
        .evaluate((el) => el.getBoundingClientRect().width);
      assert.equal(extent, 64 * size);
      // Exercise the real gallery CSS, including a rail too narrow for
      // equal-width circular cells. Compare the two cap centres in CSS px.
      const errors = await galleryBar.evaluate((host) => {
        const buttons = host.querySelectorAll('button');
        const rtl = getComputedStyle(host).direction === 'rtl';
        return ['End', 'Home'].map((key) => {
          const first = key === 'Home';
          const button = buttons[first ? 0 : buttons.length - 1];
          button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
          const b = host.getBoundingClientRect();
          const a = host.querySelector('[data-glass-inset]').getBoundingClientRect();
          const c = button.getBoundingClientRect();
          const cap = (rect) =>
            first !== rtl ? rect.x + rect.height / 2 : rect.right - rect.height / 2;
          if (
            button.getAttribute('aria-pressed') !== 'true' ||
            a.width + 0.02 < a.height ||
            a.height === 0
          )
            throw Error('No circular selection cap for ' + key);
          return Math.max(
            Math.abs(cap(b) - cap(a)),
            Math.abs(a.y + a.height / 2 - b.y - b.height / 2),
            Math.abs(a.x + a.width / 2 - c.x - c.width / 2)
          );
        });
      });
      assert(Math.max(...errors) < 0.055, `${w} × ${size} nonconcentric tabs ${errors}`);
      const overflow = await p.evaluate(() => [
        document.documentElement.scrollWidth > innerWidth ? innerWidth : 0,
        ...Array.from(document.querySelectorAll('.case-card'))
          .filter((el) => el.scrollWidth > el.clientWidth + 2)
          .map((el) => el.dataset.example),
      ]);
      assert.deepEqual(overflow, [0], w + 'px × ' + size + ' ' + JSON.stringify(overflow));
    }
  }
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await galleryBar.evaluate((el) => el.removeAttribute('dir'));
  await p.setViewportSize({ width: 1210, height: 860 });
  await select('featured');
  await p.locator('#component-catalog').evaluate((el) => el.scrollIntoView());
  await shot('gallery');
  await q('buttons', '.case-code').click();
  assert((await p.locator('#sample').textContent()).includes('enhance'));
  await p.keyboard.press('Escape');
  const favorite = q('buttons', 'button[data-demo=favorite]');
  await favorite.click();
  assert.equal(await favorite.getAttribute('aria-pressed'), 'true');
  const toggle = q('toggles', 'input').first();
  assert.equal(await toggle.isChecked(), true);
  await toggle.click();
  assert.equal(await toggle.isChecked(), false);
  const sw = await move(toggle);
  await p.mouse.down();
  await p.mouse.move(sw.x + 25, sw.y, { steps: 6 });
  await p.waitForTimeout(200);
  await shot('switch-held', area('toggles'));
  await p.mouse.up();
  assert.equal(await toggle.isChecked(), true);
  await toggle.focus();
  await p.keyboard.press('Space');
  assert.equal(await toggle.isChecked(), false);
  const slider = q('sliders', 'input');
  const track = await move(slider);
  await p.mouse.down();
  await p.mouse.move(track.x + track.b.width * 0.3, track.y, { steps: 8 });
  await p.waitForTimeout(250);
  const amount = Number(await slider.inputValue());
  assert(amount > 75 && amount < 95, 'Range drag should use the native thumb. Got ' + amount);
  const knob = q('sliders', '.lg-knob');
  const scale = Number(await p.locator('#catalog-scale').inputValue());
  assert.equal(scale, 1.375);
  // The signed recoil may still be visible 250ms after the last rapid move.
  await p.waitForFunction(
    (scale) =>
      Math.abs(
        document.querySelector('[data-example="sliders"] .lg-knob').getBoundingClientRect().width -
          62 * scale
      ) < 1,
    scale
  );
  const held = await knob.boundingBox();
  assert(Math.abs(held.width - 62 * scale) < 1, JSON.stringify({ held, scale }));
  await shot('slider-held', area('sliders'));
  await p.mouse.up();
  await p.waitForTimeout(630);
  const rest = await knob.boundingBox();
  assert(Math.abs(rest.width - 36 * scale) < 1);
  await shot('slider-rest', area('sliders'));
  await slider.focus();
  await p.keyboard.press('ArrowLeft');
  assert.equal(Number(await slider.inputValue()), amount - 1);
  const seg = q('segmented-controls', '.lg-segment button');
  await seg.nth(1).click();
  assert.equal(await seg.nth(1).getAttribute('aria-pressed'), 'true');
  await seg.nth(1).focus();
  await p.keyboard.press('ArrowRight');
  assert.equal(await seg.nth(2).getAttribute('aria-pressed'), 'true');
  const wheel = q('pickers', '.lg-wheel-roll');
  await wheel.focus();
  await p.keyboard.press('ArrowDown');
  await p.waitForTimeout(520);
  assert.equal(await q('pickers', 'select').inputValue(), '暖调');
  await wheel.focus();
  await p.keyboard.press('End');
  await p.waitForTimeout(480);
  assert.equal(await q('pickers', 'select').inputValue(), '黑白');
  const watchReveal = () =>
    p.evaluate(() => {
      window.revealFrames = [];
      window.revealObserver = new MutationObserver(() => {
        const viewport = document.querySelector(
          '.lg-menu-layer:popover-open[data-state=opening] .lg-morph-viewport'
        );
        if (!viewport) return;
        const host = viewport.querySelector(':scope > .lg-menu');
        if (!host?.style.transform) return;
        revealFrames.push([
          parseFloat(viewport.parentElement.style.width),
          new DOMMatrix(host.style.transform).a,
        ]);
      });
      revealObserver.observe(document.body, {
        attributes: true,
        subtree: true,
        attributeFilter: ['style', 'data-state'],
      });
    });
  const checkReveal = async (name) => {
    const frames = await p.evaluate(() => {
      revealObserver.disconnect();
      return revealFrames;
    });
    const widths = frames.map((f) => f[0]);
    assert(
      frames.length >= 2 && Math.max(...widths) - Math.min(...widths) > 25,
      name + ' did not unfold ' + JSON.stringify(frames)
    );
    assert(
      frames.every((f) => Math.abs(f[1] - 1) < 1e-5),
      name + ' content zoomed ' + JSON.stringify(frames)
    );
  };
  const date = q('calendar', '.lg-picker-button');
  await watchReveal();
  await date.click();
  await open();
  await checkReveal('calendar');
  await shot('calendar');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.date), '2026-06-11');
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Enter');
  await closed();
  assert.equal(await q('calendar', 'input').inputValue(), '2026-06-12');
  await watchReveal();
  await q('context-menus', '.case-context').click({ button: 'right' });
  await open();
  await checkReveal('context');
  await active.getByText('收藏', { exact: true }).click();
  await closed();
  assert.match(await q('context-menus', 'output').innerText(), /收藏/);
  await q('sheets', '[data-lg-open]').click();
  const sheet = q('sheets', 'dialog');
  await sheet.waitFor({ state: 'visible' });
  await p.waitForTimeout(420);
  assert.equal(await sheet.getAttribute('data-detent'), 'medium');
  await sheet.locator('.lg-grip').click();
  assert.equal(await sheet.getAttribute('data-detent'), 'large');
  await shot('sheet');
  const grip = await move(sheet.locator('.lg-grip'));
  await p.mouse.down();
  // From the large detent, drag through medium far enough to dismiss
  // even at software-rendering speeds. A slow 160px drag only snaps.
  const pull = Math.max(160, (await sheet.boundingBox()).height - 0.52 * p.viewportSize().height + 155);
  await p.mouse.move(grip.x, grip.y + pull, { steps: 8 });
  await p.mouse.up();
  await sheet.waitFor({ state: 'hidden' });
  assert(await q('sheets', '[data-lg-open]').evaluate((b) => b === document.activeElement));
  await q('navigation-bar', '[data-lg-push=album]').click();
  await q('navigation-bar', '[data-lg-push=photo]').click();
  assert(await q('navigation-bar', '[data-lg-scene=photo]').isVisible());
  await p.keyboard.press('Escape');
  assert(await q('navigation-bar', '[data-lg-scene=album]').isVisible());
  await q('navigation-bar', '.lg-back').click();
  assert(await q('navigation-bar', '[data-lg-scene=root]').isVisible());
  assert.equal(await p.locator('[data-example=loupe],[data-lg=lens]').count(), 0);
  const actions = q('action-sheets', 'dialog');
  await q('action-sheets', '[data-lg-open]').click();
  await actions.waitFor({ state: 'visible' });
  await actions.getByText('设为封面', { exact: true }).click();
  await actions.waitFor({ state: 'hidden' });
  assert.match(await q('action-sheets', 'output').innerText(), /封面/);
  await select('menus');
  const bar = q('toolbars', '[data-lg=toolbar]');
  await bar.locator('[data-lg-tools=album] [data-demo=tools]').click();
  await bar.locator('[data-lg-tools=edit]:not([inert]) #launch-tools').waitFor({ state: 'visible' });
  await p.click('#launch-tools');
  await open();
  await active.getByText('复制', { exact: true }).click();
  await closed();
  await q('toolbars', '.case-row [data-demo=tools]').click();
  await bar.locator('[data-lg-tools=album]:not([inert]) button').first().waitFor({ state: 'visible' });
  await p.click('#launch-actions');
  await open();
  await p.keyboard.press('End');
  assert.equal(await p.evaluate(() => document.activeElement.textContent.trim()), '移除');
  await p.keyboard.press('ArrowUp');
  assert.equal(await p.evaluate(() => document.activeElement.textContent.trim()), '收藏');
  await p.keyboard.press('Escape');
  await closed();
  await watchReveal();
  await q('pop-up-buttons', '.lg-picker-button').click();
  await open();
  await checkReveal('picker');
  await active.getByText('按名称').click();
  await closed();
  assert.equal(await q('pop-up-buttons', 'select').inputValue(), '按名称');
  const field = q('edit-menus', 'textarea');
  await field.focus();
  await field.evaluate((t) => t.setSelectionRange(0, 2));
  await p.keyboard.press('Shift+F10');
  await open();
  await active.getByText('删除').click();
  await closed();
  assert(!(await field.inputValue()).includes('湖面'));
  await select('selection');
  const step = q('steppers', 'input');
  await q('steppers', '.lg-stepper button').last().click();
  assert.equal(await step.inputValue(), '4');
  await q('digit-entry-views', 'input').fill('ab12');
  assert.equal(await q('digit-entry-views', 'input').inputValue(), '12');
  await q('virtual-keyboards', 'button').filter({ hasText: '7' }).click();
  assert.equal(await q('virtual-keyboards', 'input').inputValue(), '7');
  await select('navigation');
  const reveal = q('sidebars', '[data-lg-sidebar-toggle]');
  assert.equal(await reveal.getAttribute('aria-expanded'), 'true');
  await q('sidebars', '.lg-rows button').nth(1).click();
  assert((await q('sidebars', '.case-report').textContent()).includes('收藏'));
  await p.keyboard.press('Escape');
  assert.equal(await reveal.getAttribute('aria-expanded'), 'false');
  await reveal.click();
  assert.equal(await reveal.getAttribute('aria-expanded'), 'true');
  const search = q('search-fields', 'input');
  await search.fill('散步');
  assert.equal(await q('search-fields', 'li:visible').count(), 1);
  await q('search-fields', '.lg-clear').click();
  assert.equal(await search.inputValue(), '');
  const tokens = q('token-fields', 'input');
  await tokens.fill('夏天');
  await tokens.press('Enter');
  assert.equal(await q('token-fields', '.lg-token').count(), 2);
  await tokens.press('Backspace');
  assert.equal(await q('token-fields', '.lg-token').count(), 1);
  await select('presentation');
  await p.click('#launch-info');
  await open();
  assert(await active.locator('.lg-callout').isVisible());
  await active.getByText('完成').click();
  await closed();
  await q('alerts', '[data-lg-open]').click();
  await p.keyboard.press('Escape');
  await q('alerts', 'dialog').waitFor({ state: 'hidden' });
  await q('page-controls', '.lg-page-control button').nth(2).click();
  await p.waitForTimeout(700);
  assert.equal(
    await q('page-controls', '.lg-page-control button').nth(2).getAttribute('aria-pressed'),
    'true'
  );
  await select('layout');
  await q('tab-views', '[aria-controls=pane-b]').click();
  assert(await p.isVisible('#pane-b'));
  assert(!(await p.isVisible('#pane-a')));
  await q('lists-and-tables', '[data-sort]').click();
  assert.match(await q('lists-and-tables', 'tbody tr').first().innerText(), /速写/);
  await select('status');
  const rating = q('rating-indicators', 'input');
  await rating.focus();
  await p.keyboard.press('ArrowRight');
  assert.equal(await rating.inputValue(), '4');
  await select('system');
  await q('notifications', '[data-lg-open]').click();
  assert(await p.isVisible('#inline-notice'));
  await p.click('#inline-notice button');
  assert(!(await p.isVisible('#inline-notice')));
  await select('ios');
  await q('edit-list', '.lg-rows button').nth(0).click();
  await q('edit-list', '.lg-rows button').nth(2).click();
  assert.equal(await q('edit-list', '.lg-rows button[aria-pressed=true]').count(), 2);
  await q('refresh-control', '[data-demo=refresh]').click();
  await p.waitForTimeout(570);
  assert.match(await q('refresh-control', 'output').innerText(), /1 次/);
  await p.click('header [data-page=motion]');
  await p.locator('#motion').waitFor({ state: 'visible' });
  assert(!(await p.isVisible('#components')));
  await p.click('header [data-page=components]');
  await p.locator('#components').waitFor({ state: 'visible' });
  await select('featured');
  assert.deepEqual(remote, []);
  assert.deepEqual(errors, []);
  console.log(
    prefix,
    'OK: layout, all categories, gestures, keyboard, dialogs, forms, no remote requests'
  );
  await p.close();
}
try {
  await browsers(async (browser, key) => {
    for (const standalone of [false, true]) await run(browser, key, standalone);
  });
} finally {
  server.close();
}
