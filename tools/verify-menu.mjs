import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { referenceFrames, menuErrors } from '../test/menu-reference.mjs';

const { server, url } = await serve();
const dir = '.test-output/';
await mkdir(dir, { recursive: true });
function delta(a, b) {
  let total = 0,
    pixels = 0;
  for (let i = 0; i < a.length; i += 4) {
    const d = Math.abs(a[i] - b[i]);
    if (d >= 32) pixels++;
    total += d;
  }
  return { mean: +((total * 4) / a.length).toFixed(4), pixels };
}
async function test(browser, key, scale) {
  const p = await browser.newPage({
    viewport: { width: 1220, height: 855 },
    deviceScaleFactor: scale,
    colorScheme: 'light',
  });
  p.setDefaultTimeout(8500);
  const errors = [],
    remote = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(url)) remote.push(r.url());
  });
  const path = (name) => dir + key + '-menu-' + scale + '-' + name + '.png';
  await p.goto(
    scale === 1 ? url + '/#components' : pathToFileURL(resolve('dist/LiquidGlass-components.html')).href
  );
  await p.waitForSelector('#menu-source');
  await p.evaluate(() => document.fonts.ready);
  const data = {};
  const card = p.locator('[data-example=menus]');
  const trigger = card.locator('#menu-source'),
    active = p.locator('.lg-menu-layer:popover-open');
  const closed = () => active.waitFor({ state: 'hidden' });
  const settled = async () => {
    try {
      await p.waitForSelector('.lg-menu-layer:popover-open[data-state=open]');
    } catch (error) {
      console.error(
        errors,
        await p
          .locator('.lg-menu-layer')
          .evaluateAll((items) => items.map((i) => [i.dataset.state, i.matches(':popover-open')]))
      );
      throw error;
    }
  };
  const focus = () => p.evaluate(() => document.activeElement.textContent.trim());
  const pos = await trigger.boundingBox();
  await trigger.focus();
  await p.keyboard.press('ArrowDown');
  await settled();
  assert.equal(await focus(), '最近查看');
  await p.keyboard.press('ArrowUp');
  assert.equal(await focus(), '离线下载');
  await p.keyboard.press('Home');
  await p.keyboard.press('ArrowDown');
  assert.equal(await focus(), '我的相册');
  await p.keyboard.press('Enter');
  await closed();
  assert(await trigger.evaluate((b) => document.activeElement === b));
  assert.equal(await card.locator('.case-report').textContent(), '已选择「我的相册」');
  assert.equal(await card.locator('#launch-actions > [data-glass-content]').textContent(), '相册选项');
  assert.deepEqual(await trigger.boundingBox(), pos);
  await p.click('#menu-more');
  await settled();
  await p.mouse.click(20, 15);
  await closed();
  assert.equal(await p.getAttribute('#menu-more', 'aria-expanded'), 'false');
  await p.click('[data-speed=".25"]');
  await trigger.click();
  await p.waitForFunction(
    () => document.querySelector('.lg-menu-layer:popover-open .lg-morph-frame')?.clientWidth > 82
  );
  await p.keyboard.press('Escape');
  await p.waitForSelector('.lg-menu-layer:popover-open[data-state=closing]');
  await trigger.evaluate((el) => el.click());
  await settled();
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
  await p.keyboard.press('Escape');
  await closed();
  await p.click('[data-speed="1"]');
  await p.click('#compare-toggle');
  const box = p.locator('.compare-dom');
  const time = p.locator('#compare-time');
  // Replay the measured frames through the actual renderer, including
  // the CSS cascade, actual menu layout and device-dependent rounding.
  await p.locator('[data-step="1"]').click();
  await p.locator('[data-step="-1"]').click();
  const frames = await box.evaluate(
    (el, times) => {
      const time = document.querySelector('#compare-time');
      const origin = el.getBoundingClientRect();
      const scale = 229 / origin.width;
      const shape = el.querySelector('.lg-morph-frame');
      const button = el.querySelector('#compare-source');
      const rows = el.querySelectorAll('.lg-menu button');
      const label = document.createRange();
      label.selectNodeContents(rows[1].lastChild);
      return times.map((t) => {
        time.value = String(Math.round((t - 305.08) * 1000));
        time.dispatchEvent(new Event('input'));
        const r = (shape.style.visibility === 'hidden' ? button : shape).getBoundingClientRect();
        const centers = [1, 2].map((i) => {
          const row = rows[i].getBoundingClientRect();
          return row.top - origin.top + row.height / 2;
        });
        return [
          r.left - origin.left,
          r.top - origin.top,
          r.right - origin.left,
          r.bottom - origin.top,
          ...centers,
          label.getBoundingClientRect().left - origin.left,
        ].map((v) => +(v * scale).toFixed(2));
      });
    },
    referenceFrames.flat().map((row) => row[0])
  );
  const score = menuErrors(frames);
  data.trajectory = { ...score, frames };
  assert(score.outline.mae < 1.9 && score.outline.max < 6.5, JSON.stringify(score));
  assert(score.rows.mae < 1.6 && score.rows.max < 3.8, JSON.stringify(score));
  assert(score.labels.mae < 2.6 && score.labels.max < 5, JSON.stringify(score));
  const capture = async (name) => {
    await p.waitForTimeout(90);
    return PNG.sync.read(await box.screenshot({ path: path(name) })).data;
  };
  const setFilter = async (selector, which) => {
    await box.locator(selector).evaluate((el, kind) => {
      const css = el.style;
      el.dataset.baseline ??= css.backdropFilter;
      const value = el.dataset.baseline;
      css.backdropFilter =
        kind === 'warp-off'
          ? value.replace(/url\([^)]*\)/, '').trim() || 'none'
          : kind === 'off'
            ? 'none'
            : value;
    }, which);
  };
  // The returning glyph is a sibling of the foreground lens. Disable
  // displacement only on the lens to isolate the text refraction.
  const front = '.lg-morph-frame > span:not(.lg-return-symbol)',
    back = '.lg-morph-base > span';
  await time.fill('287');
  const reference = await capture('partial');
  await setFilter(front, 'warp-off');
  data.textWarp = delta(reference, await capture('partial-no-warp'));
  assert(
    data.textWarp.pixels > 40 * scale * scale,
    'Missing foreground displacement ' + JSON.stringify(data)
  );
  await setFilter(front, 'on');
  await time.fill('555');
  const open = await capture('full');
  assert.equal(await box.locator(front).evaluate((el) => getComputedStyle(el).display), 'none');
  await setFilter(back, 'warp-off');
  data.refractedFrost = delta(open, await capture('full-no-warp'));
  assert(
    data.refractedFrost.pixels > 20 * scale * scale,
    'The visible menu still needs refraction with its default frost ' + JSON.stringify(data)
  );
  await setFilter(back, 'on');
  const frost = '.lg-morph-frost';
  await setFilter(frost, 'off');
  data.frostedCenter = delta(open, await capture('full-no-frost'));
  assert(
    data.frostedCenter.pixels > 150 * scale * scale,
    'Missing center frost ' + JSON.stringify(data)
  );
  await setFilter(back, 'off');
  data.backplate = delta(open, await capture('full-no-backdrop'));
  assert(data.backplate.pixels > 150 * scale * scale, 'Missing backdrop ' + JSON.stringify(data));
  await setFilter(back, 'on');
  await setFilter(frost, 'on');
  // High-contrast stripes make background displacement visible independently of blur.
  await box.evaluate((el) => {
    el.querySelector('.demo-planters').hidden = true;
    el.style.background = 'repeating-linear-gradient(90deg,#111 0 6px,#eee 6px 12px)';
    const b = el.querySelector('.lg-morph-base>span');
    el.querySelector('.lg-morph-frost').style.backdropFilter = 'none';
    b.style.setProperty('--lg-blur-scale', '0');
    delete b.dataset.baseline;
  });
  const grid = await capture('grid');
  await setFilter(back, 'warp-off');
  data.backWarp = delta(grid, await capture('grid-no-warp'));
  assert(
    data.backWarp.pixels > 200 * scale * scale,
    'Missing background displacement ' + JSON.stringify(data)
  );
  await setFilter(back, 'on');
  await time.fill('1570');
  await capture('shrinking');
  await time.fill('1860');
  await capture('recovered');
  await p.click('#stop-compare');
  await p.setViewportSize({ width: 320, height: 365 });
  await p.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await p.click('#menu-more');
  await settled();
  const bounds = await active.locator('.lg-morph-frame').boundingBox();
  assert(
    bounds.x >= 9 && bounds.y >= 9 && bounds.x + bounds.width <= 311 && bounds.y + bounds.height <= 356
  );
  await p.keyboard.press('Escape');
  await closed();
  assert.deepEqual(remote, []);
  assert.deepEqual(errors, []);
  await p.close();
  console.log(key, scale, data);
  return data;
}
// Real pointer events with a paused clock distinguish the down frame from
// the first compositor update and the later spread of the contact light.
async function checkSelection(browser) {
  for (const theme of ['dark', 'light']) {
    const p = await browser.newPage({ viewport: { width: 900, height: 740 }, colorScheme: theme });
    await p.goto(url + '/test/blank.html');
    await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await p.clock.install();
    await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now() + 1500)));
    await p.evaluate(async (theme) => {
      const { GlassMenu } = await import('/src/liquid-glass.js');
      document.body.className = 'lg-ui';
      document.body.dataset.lgTheme = theme;
      document.body.innerHTML = `
        <style>.accent {color:rgb(28,155,223)}</style>
        <button id="trigger">Actions</button>
        <div id="commands" hidden>
          <button class="accent"><svg fill="currentColor" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9"/></svg>Save</button>
          <button data-destructive>Delete</button><hr>
          <button disabled>Synced</button>
          <a aria-disabled="true" href="#noop">Locked</a>
        </div>`;
      window.commandsMenu = new GlassMenu(trigger, commands);
      commandsMenu.open();
      await document.fonts.ready;
    }, theme);
    const step = (ms) => p.clock.runFor(ms);
    await step(960);
    const hover = async (selector, edge = false) => {
      const b = await p.locator(selector).boundingBox();
      await p.mouse.move(b.x + b.width / 2, b.y + (edge ? 1 : b.height / 2), { steps: 3 });
    };
    const state = (selector) =>
      p.locator(selector).evaluate((el) => {
        const pill = document.querySelector('.lg-menu-capsule');
        const c = getComputedStyle(el);
        return {
          color: c.color,
          background: c.backgroundColor,
          fill: getComputedStyle(pill).backgroundColor,
          shown: getComputedStyle(pill).opacity === '1',
          marked: el.hasAttribute('data-lg-tracked'),
        };
      });
    const clear = 'rgba(0, 0, 0, 0)';
    const warn = '[data-destructive]';
    const idle = (await state(warn)).color;
    assert.notEqual(idle, await p.locator('#commands').evaluate((el) => getComputedStyle(el).color));
    for (const selector of ['#commands :disabled', '#commands [aria-disabled]']) {
      await hover(selector);
      await p.waitForTimeout(130);
      const row = await state(selector);
      assert.equal(row.background, clear);
      assert(!row.shown && !row.marked);
    }
    await hover(warn);
    await p.waitForTimeout(140);
    const hot = await state(warn);
    assert.equal(hot.color, idle);
    assert.notEqual(hot.background, clear);
    for (const selector of [warn, '.accent']) {
      await hover(selector);
      const ink = selector === warn ? idle : 'rgb(28, 155, 223)';
      assert.equal((await state(selector)).color, ink);
      await p.mouse.down();
      const down = await state(selector);
      assert(down.shown && down.marked && down.fill !== clear, JSON.stringify(down));
      assert.equal(down.color, ink);
      for (const dt of [16, 64, 160, 280]) {
        await step(dt);
        const next = await state(selector);
        assert.equal(next.fill, down.fill);
        assert.equal(next.color, ink);
      }
      // At the very top of a disabled row, the separator's tolerance
      // used to let the last valid selection linger.
      await hover('#commands :disabled', true);
      assert(!(await state(selector)).shown);
      await hover('#commands [aria-disabled]');
      assert(!(await state(selector)).shown);
      await p.mouse.up();
      await step(600);
      assert(await p.evaluate(() => commandsMenu.opened && !location.hash));
    }
    assert.equal(
      await p.locator('.accent svg').evaluate((el) => getComputedStyle(el).fill),
      'rgb(28, 155, 223)'
    );
    await p.keyboard.press('End');
    await step(180);
    assert(await p.locator(warn).evaluate((el) => el === document.activeElement));
    assert.equal((await state(warn)).color, idle);
    await p.close();
  }
}
try {
  await browsers(async (browser, key) => {
    await checkSelection(browser);
    const result = {};
    for (const scale of [1, 2]) result[scale] = await test(browser, key, scale);
    await writeFile(dir + key + '-menu.json', JSON.stringify(result, null, 2));
  });
} finally {
  server.close();
}
