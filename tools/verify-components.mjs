import { checkCornerButtons, checkHeaderGradient } from './corner-checks.mjs';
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

async function checkTextSelection(page, field, offline) {
  await field.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await field.boundingBox();
  await page.mouse.move(x + 10, y + height / 4);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.4, y + height / 4, { steps: 6 });
  await page.mouse.up();
  // Cancelable events expose preventDefault without opening an OS menu.
  await field.evaluate(async (field, offline) => {
    const check = (el) => {
      const opts = { bubbles: true, cancelable: true };
      for (const event of [
        new PointerEvent('pointerup', opts),
        new PointerEvent('contextmenu', { ...opts, button: 2 }),
        new KeyboardEvent('keydown', { ...opts, key: 'F10', shiftKey: true }),
        new KeyboardEvent('keydown', { ...opts, key: 'ContextMenu' }),
      ]) {
        if (!el.dispatchEvent(event)) throw Error('Intercepted ' + (event.key || event.type));
        if (document.activeElement !== el || el.selectionStart === el.selectionEnd)
          throw Error('Lost native selection in ' + el.dataset.lg);
        if (document.querySelector('.lg-menu-layer:popover-open')) throw Error('Unexpected menu');
      }
    };
    check(field);
    if (offline) return;
    const { enhance } = await import('/src/liquid-glass.js');
    const legacy = field.cloneNode(true);
    legacy.dataset.lg = 'edit';
    field.after(legacy);
    const ui = enhance(legacy);
    if (legacy.hasAttribute('aria-haspopup') || legacy.hasAttribute('aria-expanded'))
      throw Error('An untouched text field should not announce a popup');
    legacy.focus();
    legacy.setSelectionRange(0, 2);
    check(legacy);
    const edit = ui.get(legacy);
    edit.show();
    if (!edit.menu.opened) throw Error('Explicit edit menu did not open');
    ui.destroy();
    legacy.remove();
  }, offline);
}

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
  await p.goto(offline ? pathToFileURL(resolve('dist/LiquidGlass-components.html')).href : url + '/');
  await p.waitForSelector('#catalog-query');
  const checkPull = async (glass, target, command = false) => {
    const bounds = async () => {
      const { x, width, height } = await glass.boundingBox();
      return { center: x + width / 2, width, height };
    };
    const hit = await target.boundingBox();
    const x = Math.round(hit.x + hit.width * 0.43);
    const y = Math.round(hit.y + hit.height / 2);
    await p.mouse.move(x, y);
    await p.mouse.down();
    const sample = async (dx) => {
      await p.mouse.move(x + dx, y);
      await p.waitForTimeout(390);
      return bounds();
    };
    const pressed = await sample(0);
    // Keep both drags inside the same surface. The selection and the
    // moving edges must not become the reference for the return trip.
    const right = await sample(75);
    const left = await sample(-75);
    const back = await sample(0);
    const details = JSON.stringify({ pressed, right, left, back });
    assert(right.center > pressed.center + 0.5 && left.center < pressed.center - 0.5, details);
    assert(right.width > pressed.width + 0.25 && right.height < pressed.height - 0.15, details);
    assert(
      Math.abs(back.center - pressed.center) < 0.15 && Math.abs(back.width - pressed.width) < 0.15,
      details
    );
    if (command) await p.mouse.move(2, 2);
    await p.mouse.up();
  };
  const labGlass = p.locator('#glass [data-liquid-glass]');
  assert.equal(await labGlass.count(), 0, 'The material lab should not render behind the catalog');
  await p.evaluate(() => document.fonts.ready);
  // Check before any click or locator scroll can bring a buried card into view.
  assert.equal(await p.locator('.ui-landscape').count(), 0);
  assert.equal(await p.evaluate(() => scrollY), 0);
  const menuCard = await area('menus').boundingBox();
  assert(menuCard.y >= 0 && menuCard.y + menuCard.height <= p.viewportSize().height, prefix);
  const menuButtons = q('menus', '.case-body > .case-row > button[data-lg=menu]');
  assert.deepEqual(await menuButtons.evaluateAll((buttons) => buttons.map((b) => b.id)), [
    'menu-source',
    'launch-actions',
    'menu-more',
  ]);
  for (const name of ['toolbars', 'pop-up-buttons', 'pull-down-buttons'])
    assert(await area(name).isVisible(), name + ' missing from the default selection');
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
  const families = await fonts('[data-example=menus] .case-heading h3');
  console.log(
    prefix,
    'fonts',
    families.map((f) => [f.familyName, f.postScriptName, f.isCustomFont])
  );
  assert(
    families.some((f) => f.isCustomFont && /Noto|LG UI|LGUI/i.test(f.familyName + f.postScriptName))
  );
  const speedChoices = p.locator('#ui-speed button');
  await move(speedChoices.nth(1));
  await p.mouse.down();
  await p.waitForFunction(() =>
    Array.from(document.querySelectorAll('#ui-speed button')).every(
      (b) => b.style.webkitTextFillColor === 'transparent'
    )
  );
  await p.mouse.up();
  assert.equal(await speedChoices.nth(1).getAttribute('aria-pressed'), 'true');
  await speedChoices.first().click();
  const launchMenus = async () => {
    const measure = async (id, expected) => {
      const info = await p.locator(id).evaluate((panel) => {
        const font = getComputedStyle(panel.closest('.lg-menu-layer')).fontSize;
        const rows = Array.from(panel.querySelectorAll(':scope > button'), (button) => {
          const label = [...button.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
          const range = new Range();
          range.selectNodeContents(label || button);
          const lines = [...range.getClientRects()].filter((r) => r.width);
          return [getComputedStyle(button).fontSize, lines.length];
        });
        return { font, rows };
      });
      assert.equal(info.rows.length, expected, id);
      assert(
        info.rows.every(([size, n]) => n === 1 && size === info.font),
        id + JSON.stringify(info)
      );
      return info.font;
    };
    await p.click('#menu-source');
    await open();
    const font = await measure('#profile-actions', 4);
    if (p.viewportSize().width > 1000)
      await checkPull(
        active.locator('.lg-morph-frame'),
        p.locator('#profile-actions > button').first(),
        true
      );
    await p.keyboard.press('Escape');
    await closed();
    await p.click('#menu-more');
    await open();
    assert.equal(await measure('#extra-actions', 3), font);
    await active.locator('[data-lg-submenu]').click();
    await p.locator('#choose-album button').last().waitFor();
    assert.equal(await measure('#choose-album', 5), font);
    await p.mouse.click(3, 3);
    await closed();
  };
  await launchMenus();
  await p.locator('#catalog-query').fill('Slider');
  assert.equal(await p.locator('.case-card:visible').count(), 1);
  assert(await area('sliders').isVisible());
  assert(await p.locator('#menu-more').isHidden());
  assert.equal(await p.evaluate(() => scrollY), 0);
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
  const persistent = q('panels', 'aside.lg-panel');
  for (const w of [1280, 920, 720, 390, 320]) {
    await p.setViewportSize({ width: w, height: 830 });
    if (w === 320) await launchMenus();
    const sizes = w === 1280 || w === 320 ? [1, 1.25, 1.5, 1.375] : [1.375];
    for (const size of sizes) {
      await galleryBar.evaluate(
        (el, rtl) => (el.dir = rtl ? 'rtl' : 'ltr'),
        (w === 320 && size !== 1.375) || (w === 1280 && size === 1.25)
      );
      if ((await p.inputValue('#catalog-scale')) !== String(size)) {
        await p.click('.catalog-scale .lg-picker-button');
        await open();
        await active.locator('[data-value="' + size + '"]').click();
        await closed();
      }
      await p.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      const extent = await q('toggles', '.lg-switch')
        .first()
        .evaluate((el) => el.getBoundingClientRect().width);
      assert.equal(extent, 64 * size);
      // The backdrop and its separate rim must follow the same box after
      // category changes, viewport resizing and catalog density changes.
      const alignment = await persistent.evaluate((el) => {
        const layer = el.parentElement.querySelector('.lg-panel-optics');
        const a = el.getBoundingClientRect();
        const b = layer.getBoundingClientRect();
        return {
          overflow: el.scrollWidth - el.clientWidth,
          offset: Math.max(
            ...['left', 'right', 'top', 'bottom'].map((side) => Math.abs(a[side] - b[side]))
          ),
          inert: getComputedStyle(layer).pointerEvents === 'none',
        };
      });
      assert(
        alignment.overflow <= 1 && alignment.offset < 1 && alignment.inert,
        `${w} × ${size} panel ${JSON.stringify(alignment)}`
      );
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
      // Flex can squeeze the centre capsule while its ink still fits in the card.
      const inset = await q('menus', '#launch-actions').evaluate((button) => {
        const box = button.getBoundingClientRect();
        const text = new Range();
        text.selectNodeContents(button.querySelector('[data-glass-content]'));
        const label = text.getBoundingClientRect();
        return Math.min(label.left - box.left, box.right - label.right);
      });
      assert(inset >= 4, `${w} × ${size} menu label inset ${inset}`);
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
  const buttonStyle = (trigger) =>
    trigger.evaluate((el) => {
      const { color, fontSize, backgroundColor } = getComputedStyle(el);
      const surface = getComputedStyle(el.querySelector(':scope > [data-liquid-glass]'));
      // Chromium serializes a transparent color as either rgba() or color(srgb).
      const context = new OffscreenCanvas(1, 1).getContext('2d');
      context.fillStyle = surface.backgroundColor;
      context.fillRect(0, 0, 1, 1);
      return {
        color,
        fontSize,
        backgroundColor,
        fill: Array.from(context.getImageData(0, 0, 1, 1).data),
        height: el.offsetHeight,
      };
    });
  const standard = await buttonStyle(q('pull-down-buttons', '#launch-pull'));
  for (const slug of ['pop-up-buttons', 'calendar'])
    assert.deepEqual(await buttonStyle(q(slug, '.lg-picker-button')), standard, slug);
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
  const watchReveal = () =>
    p.evaluate(() => {
      window.revealFrames = [];
      window.revealObserver = new MutationObserver(() => {
        const viewport = document.querySelector(
          '.lg-menu-layer:popover-open[data-state=opening] .lg-morph-viewport'
        );
        if (!viewport) return;
        const host = viewport.querySelector(':scope > .lg-menu');
        const frame = viewport.parentElement;
        if (!host || !frame.style.transform) return;
        const parent = new DOMMatrix(frame.style.transform);
        const child = new DOMMatrix(host.style.transform || undefined);
        revealFrames.push([parseFloat(frame.style.width) * parent.a, parent.a * child.a]);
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
  const context = q('context-menus', '#options-context');
  const rowSize = () =>
    context.evaluate((panel) => {
      const row = getComputedStyle(panel.querySelector('button'));
      const pill = panel.closest('.lg-morph-viewport').querySelector('.lg-menu-capsule');
      const unit = Number(row.getPropertyValue('--lg-scale'));
      return [
        row.minHeight,
        getComputedStyle(panel).paddingLeft,
        row.borderRadius,
        getComputedStyle(pill).borderRadius,
      ].map((value) => Math.round(parseFloat(value) / unit));
    });
  assert.deepEqual(await rowSize(), [48, 8, 24, 24]);
  await p.keyboard.press('Escape');
  await closed();
  await context.evaluate((panel) => panel.setAttribute('data-lg-compact', ''));
  await watchReveal();
  await q('context-menus', '.case-context').click({ button: 'right' });
  await open();
  await checkReveal('compact context');
  assert.deepEqual(await rowSize(), [36, 10, 18, 18]);
  assert.equal(await active.getAttribute('data-pull-down'), null);
  await active.getByText('收藏', { exact: true }).click();
  await closed();
  await context.evaluate((panel) => panel.removeAttribute('data-lg-compact'));
  assert.match(await q('context-menus', 'output').innerText(), /收藏/);
  await q('sheets', '.case-body [data-lg-open]').click();
  const sheet = q('sheets', 'dialog');
  await sheet.waitFor({ state: 'visible' });
  await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  assert.equal(await sheet.getAttribute('data-detent'), 'medium');
  await checkPull(sheet, sheet.locator('h2'));
  await p.waitForFunction(() => !document.querySelector('#sheet-edit').getAnimations().length);
  await checkCornerButtons(sheet);
  const covers = sheet.locator('.case-covers input');
  await covers.first().check();
  await p.keyboard.press('ArrowRight');
  assert(await covers.nth(1).isChecked());
  await p.keyboard.press('ArrowLeft');
  assert(
    await covers.first().evaluate((input) => {
      const cover = input.nextElementSibling;
      const art = getComputedStyle(cover, '::before');
      return (
        input.checked &&
        input.matches(':focus-visible') &&
        getComputedStyle(cover).outlineStyle === 'solid' &&
        art.backgroundImage.includes('linear-gradient') &&
        art.backgroundImage.includes('radial-gradient') &&
        art.pointerEvents === 'none'
      );
    }),
    'The cover must preserve native selection, keyboard focus and its highlight'
  );
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowRight');
  assert(await covers.nth(2).isChecked());
  await sheet.locator('.lg-sheet-scroll').evaluate((el) => (el.scrollTop = el.scrollHeight));
  await checkCornerButtons(sheet);
  await checkHeaderGradient(sheet);
  await sheet.locator('.lg-sheet-scroll').evaluate((el) => (el.scrollTop = 0));
  const ops = sheet.locator('.lg-sheet-header button.lg-button[data-lg-icon]');
  assert.equal(await ops.locator(':scope > [data-liquid-glass]').count(), 2);
  const heading = await sheet.locator('h2').boundingBox();
  for (const b of await ops.all()) {
    const bounds = await b.boundingBox();
    assert(Math.abs(bounds.height - 60) < 1 && Math.abs(bounds.width - 60) < 1, JSON.stringify(bounds));
    assert(
      Math.abs(heading.y + heading.height / 2 - bounds.y - bounds.height / 2) < 1,
      JSON.stringify({ heading, bounds })
    );
  }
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
  assert(await q('sheets', '.case-body [data-lg-open]').evaluate((b) => b === document.activeElement));
  for (const [index, result] of [
    [0, /已取消/],
    [1, /已保存.*山间小路/],
  ]) {
    await q('sheets', '.case-body [data-lg-open]').click();
    await sheet.waitFor({ state: 'visible' });
    await ops.nth(index).click();
    await sheet.waitFor({ state: 'hidden' });
    assert.match(await q('sheets', 'output').innerText(), result);
  }
  await q('navigation-bar', '[data-lg-push=album]').click();
  const albumFavorite = q('navigation-bar', '.lg-nav-bar [data-lg-tools=album] [data-demo=favorite]');
  await albumFavorite.click();
  assert.equal(await albumFavorite.getAttribute('aria-pressed'), 'true');
  await q('navigation-bar', '[data-lg-push=photo-1]').click();
  assert(await q('navigation-bar', '[data-lg-scene=photo-1]').isVisible());
  assert.equal(await q('navigation-bar', '.lg-nav-bar strong').textContent(), '潮汐海岸');
  await p.keyboard.press('Escape');
  assert(await q('navigation-bar', '[data-lg-scene=album]').isVisible());
  await q('navigation-bar', '.lg-back').click();
  assert(await q('navigation-bar', '[data-lg-scene=root]').isVisible());
  assert.equal(await p.locator('[data-example=loupe],[data-lg=lens]').count(), 0);
  assert.equal(await area('action-sheets').count(), 0);
  await select('selection');
  await watchReveal();
  await q('color-wells', '.lg-color-trigger').click();
  await open();
  await checkReveal('color well');
  await active.locator('.lg-color-done').click();
  await closed();
  await select('navigation');
  const bar = q('toolbars', '[data-lg=toolbar]');
  await bar.locator('[data-lg-tools=album] [data-demo=tools]').click();
  await bar.locator('[data-lg-tools=edit]:not([inert]) #launch-tools').waitFor({ state: 'visible' });
  await p.click('#launch-tools');
  await open();
  await active.getByText('复制', { exact: true }).click();
  await closed();
  await q('toolbars', '.case-row [data-demo=tools]').click();
  await bar.locator('[data-lg-tools=album]:not([inert]) button').first().waitFor({ state: 'visible' });
  await select('menus');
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
  await select('navigation');
  assert(await q('text-fields', 'input.lg-text[data-lg=caret][data-lg-clear]').isVisible());
  await checkTextSelection(p, q('text-fields', 'textarea[data-lg=caret]'), offline);
  const edge = area('scroll-edges');
  const feed = edge.locator('#edge-feed');
  const gradient = edge.locator('.lg-scroll-edge');
  await feed.scrollIntoViewIfNeeded();
  await gradient.waitFor({ state: 'visible' });
  const bounds = await feed.boundingBox(),
    shade = await gradient.boundingBox();
  assert(Math.abs(bounds.x - shade.x) < 1 && Math.abs(bounds.width - shade.width) < 1);
  assert.equal(await edge.locator('#edge-blur').inputValue(), '4');
  assert.equal(await edge.locator('#edge-dim').inputValue(), '40');
  await edge.locator('#edge-blur').press('Home');
  assert.equal(await gradient.locator('span').count(), 0);
  await edge.locator('#edge-dim').press('Home');
  assert.equal(await gradient.isVisible(), false);
  await edge.locator('#edge-blur').press('End');
  assert.equal(await gradient.locator('span').count(), 3);
  assert.equal(await edge.locator('output[for=edge-blur]').textContent(), '48 px');
  await edge.locator('#edge-dim').press('End');
  assert.equal(await edge.locator('output[for=edge-dim]').textContent(), '100%');
  await edge.locator('[data-step="-1"]').click();
  await p.waitForFunction(() => document.querySelector('#edge-feed').scrollTop === 0);
  await gradient.waitFor({ state: 'hidden' });
  await edge.locator('[data-step="1"]').click();
  await gradient.waitFor({ state: 'visible' });
  await p.waitForFunction(() => document.querySelector('.case-edge strong').textContent === '潮汐海岸');
  const search = q('search-fields', 'input');
  await search.fill('散步');
  assert.equal(await q('search-fields', 'li:visible').count(), 1);
  await q('search-fields', '.lg-clear').click();
  assert.equal(await search.inputValue(), '');
  await select('presentation');
  const scene = q('panels', '.case-panel-scene');
  const night = persistent.getByRole('switch', { name: '夜景' });
  const background = () => scene.evaluate((el) => getComputedStyle(el).backgroundImage);
  const sunset = await background();
  await shot('panel-sunset', area('panels'));
  await night.click();
  assert(await night.isChecked());
  assert.notEqual(await background(), sunset);
  await shot('panel-night', area('panels'));
  await night.press('Space');
  assert.equal(await background(), sunset);
  // The snippet is itself a dialog with data-lg="panel". Both forms of
  // the same attribute must coexist and keep their own lifecycle.
  await q('panels', '.case-code').click();
  await p.waitForSelector('#snippet:modal');
  assert.match(await p.locator('#sample').textContent(), /<aside data-lg="panel"/);
  await p.keyboard.press('Escape');
  await p.waitForSelector('#snippet', { state: 'hidden' });
  assert(await persistent.isVisible());
  await watchReveal();
  await p.click('#launch-info');
  await open();
  await checkReveal('callout');
  assert(await active.locator('.lg-callout').isVisible());
  await active.getByText('完成').click();
  await closed();
  await q('alerts', '.case-body [data-lg-open]').click();
  const alert = q('alerts', 'dialog');
  await alert.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await checkPull(alert, alert.locator('h2'));
  await p.keyboard.press('Escape');
  await q('alerts', 'dialog').waitFor({ state: 'hidden' });
  const gallery = q('image-views', '[data-lg-photo]');
  assert.equal(await gallery.count(), 3);
  const pictures = gallery.locator('img[data-landscape]');
  assert.equal(await pictures.count(), 3);
  await pictures.evaluateAll((nodes) => Promise.all(nodes.map((el) => el.decode())));
  assert(await pictures.evaluateAll((nodes) => nodes.every((el) => el.naturalWidth > 1000 && el.alt)));
  await gallery.nth(1).click();
  const photos = p.locator('.lg-photo-view:modal');
  await photos.waitFor({ state: 'visible' });
  await p.waitForFunction(
    () => document.querySelector('.lg-photo-view:modal .lg-photo-current')?.naturalWidth > 1000
  );
  await p.keyboard.press('ArrowRight');
  await p.waitForFunction(
    () =>
      document.querySelector('.lg-photo-view:modal .lg-photo-current')?.src ===
      document.querySelector('[data-example=image-views] [data-lg-photo]:last-child img').src
  );
  await p.keyboard.press('Escape');
  await photos.waitFor({ state: 'hidden' });
  await q('image-views', '.case-code').click();
  const snippet = await p.locator('#sample').textContent();
  assert(snippet.includes('photo-1.webp') && !snippet.includes('base64'));
  await p.keyboard.press('Escape');
  await select('menus');
  if (!offline) await speedChoices.last().evaluate((b) => b.click());
  await q('group', '[aria-label="切换融合"]').click();
  assert.match(await q('group', 'output').innerText(), /分离/);
  if (!offline) {
    // A quarter-speed change in column gap lasts longer than the old
    // refresh timeout. The final map must still sit under both labels.
    const result = await p.locator('#demo-merge').evaluate(async (group) => {
      const { controlFor } = await import('/src/liquid-glass.js');
      const widget = controlFor(group);
      const next = () => new Promise(requestAnimationFrame);
      await next();
      const motion = group.getAnimations().find((a) => a.transitionProperty === 'column-gap');
      if (!motion) throw Error('missing gap transition');
      await motion.finished;
      await next();
      await next();
      const bounds = group.getBoundingClientRect();
      return {
        rate: motion.playbackRate,
        error: Math.max(
          ...widget.shapes.map(([button, shape]) =>
            Math.abs(
              button.getBoundingClientRect().left -
                bounds.left -
                (shape.x * bounds.width) / widget.root.clientWidth
            )
          )
        ),
      };
    });
    assert.equal(result.rate, 0.25);
    assert(result.error < 0.05, JSON.stringify(result));
    await speedChoices.first().evaluate((b) => b.click());
  }
  await select('presentation');
  await q('popovers', '#launch-info').click();
  await open();
  const frame = active.locator('.lg-morph-frame');
  const initial = await frame.boundingBox();
  await p.mouse.move(initial.x + initial.width / 2, initial.y + initial.height / 3);
  await p.mouse.down();
  await p.waitForFunction(
    (w) =>
      document.querySelector('.lg-menu-layer:popover-open .lg-morph-frame').getBoundingClientRect()
        .width >
      w + 2,
    initial.width
  );
  const pressed = await frame.boundingBox();
  await p.mouse.up();
  assert(Math.abs(pressed.x + pressed.width / 2 - initial.x - initial.width / 2) < 0.1);
  assert(Math.abs(pressed.y + pressed.height / 2 - initial.y - initial.height / 2) < 0.1);
  await checkPull(frame, active.locator('p').first());
  await p.keyboard.press('Escape');
  await closed();
  if (!offline) {
    // A control in a popover may move its trigger while the pointer is down.
    const poses = await p.evaluate(async () => {
      const { GlassMenu } = await import('/src/liquid-glass.js');
      const trigger = document.createElement('button');
      const panel = document.createElement('div');
      trigger.style.cssText = 'position:fixed;top:50px;left:80px;--lg-scale:1';
      panel.textContent = 'Scale';
      document.body.append(trigger, panel);
      const menu = new GlassMenu(trigger, panel, { mode: 'popover', glass: false });
      const pose = () => {
        menu.refresh();
        return [+getComputedStyle(panel).getPropertyValue('--lg-scale'), menu.surface.destination.x];
      };
      try {
        menu.open();
        const start = pose();
        menu.setAnchorHeld(true);
        trigger.style.left = '280px';
        trigger.style.setProperty('--lg-scale', '1.5');
        menu.setAnchorHeld(true);
        const held = pose();
        menu.setAnchorHeld(false);
        const released = pose();
        menu.setAnchorHeld(true);
        menu.close({ immediate: true });
        trigger.style.left = '80px';
        trigger.style.setProperty('--lg-scale', '1');
        menu.open();
        return { start, held, released, reopened: pose() };
      } finally {
        menu.destroy();
        panel.remove();
        trigger.remove();
      }
    });
    assert.deepEqual(poses.held, poses.start);
    assert.deepEqual(poses.reopened, poses.start);
    assert.equal(poses.start[0], 1);
    assert.equal(poses.released[0], 1.5);
    assert(poses.released[1] > poses.start[1] + 50, JSON.stringify(poses));
  }
  await q('confirmation', '.case-body [data-lg-open]').click();
  await q('confirmation', '[data-lg-dismiss=confirm]').click();
  await q('confirmation', 'dialog').waitFor({ state: 'hidden' });
  assert.match(await q('confirmation', 'output').innerText(), /已确认/);
  await p.click('header [data-page=lab]');
  await labGlass.waitFor({ state: 'visible' });
  await p.click('header [data-page=motion]');
  await p.locator('#motion').waitFor({ state: 'visible' });
  assert(!(await p.isVisible('#components')));
  await p.click('header [data-page=components]');
  await p.locator('#components').waitFor({ state: 'visible' });
  await select('featured');
  assert.equal(await labGlass.count(), 1);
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
