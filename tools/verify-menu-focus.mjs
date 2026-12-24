// Keep the original CSS focus filter and actually render it. A change in
// compositing can also make a menu faster by losing blur or clipping ink.
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { difference } from './rgb-difference.mjs';

async function keyboardFocus(browser, url, reducedMotion) {
  const page = await browser.newPage({ viewport: { width: 432, height: 740 }, reducedMotion });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + '/test/blank.html');
  await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
  await page.evaluate(async () => {
    const { GlassMenu } = await import('/src/liquid-glass.js');
    document.body.style.cssText = 'height:1600px;padding-top:380px';
    document.body.innerHTML = `
      <button id="account">账号</button><div id="form" hidden>
        <div hidden><textarea></textarea><button>保存</button></div>
        <input type="hidden"><fieldset disabled><button>不可用</button></fieldset>
        <button inert>不可用</button><button aria-disabled="true">不可用</button>
        <div aria-hidden="true"><button>隐藏</button></div>
        <button style="visibility:hidden">隐藏</button><button tabindex="-1">跳过</button>
        <button id="add">添加账号</button><button id="cancel">取消</button>
        <button style="visibility:hidden">隐藏</button>
      </div>
      <button id="more">相册</button><div id="list" hidden>
        ${Array.from({ length: 37 }, (_, i) => `<button id="row${i}">相册 ${i + 1}</button>`).join('')}
        <button id="sub" data-lg-submenu="nested">排序</button>
        <div id="nested" hidden><button disabled>不可用</button><button id="child">名称</button></div>
        <button id="last" value="38">相册 38</button>
      </div>`;
    window.pop = new GlassMenu(account, form, { mode: 'popover', activation: 'manual' });
    window.menu = new GlassMenu(more, list);
    window.actions = [];
    more.addEventListener('glassaction', (e) => actions.push(e.detail.value));
    window.scrollTo(0, 200);
    account.focus({ preventScroll: true });
    pop.open();
  });
  const press = (key) => page.keyboard.press(key);
  const opened = () => page.waitForSelector('.lg-menu-layer[data-state="open"]');
  const active = () => page.evaluate(() => document.activeElement.id);
  const row = () =>
    page.evaluate(() => {
      const item = document.activeElement;
      const r = item.getBoundingClientRect();
      const p = list.getBoundingClientRect();
      const clip = menu.surface.viewport.getBoundingClientRect();
      return {
        id: item.id,
        visible:
          r.top >= Math.max(p.top, clip.top) - 1 && r.bottom <= Math.min(p.bottom, clip.bottom) + 1,
        y: [scrollY, menu.layer.scrollTop, menu.surface.viewport.scrollTop],
      };
    });
  await opened();
  const initial = await active();
  await page.evaluate(() => {
    pop.close({ immediate: true });
    more.focus({ preventScroll: true });
  });
  await press('ArrowUp');
  await opened();
  assert.deepEqual(
    { initial, ...(await row()) },
    { initial: 'add', id: 'last', visible: true, y: [200, 0, 0] },
    reducedMotion
  );
  await press('Enter');
  await page.waitForFunction(() => !menu.visible);
  assert.deepEqual(await page.evaluate(() => actions), ['38']);
  assert.equal(await active(), 'more');
  await page.evaluate(() => {
    for (let i = 0; i < 18; i++) list.children[i].disabled = true;
    list.children[18].style.visibility = 'hidden';
    list.lastElementChild.insertAdjacentHTML('afterend', '<button inert>不可用</button>');
  });
  for (const [key, id] of [
    ['ArrowDown', 'row19'],
    ['ArrowUp', 'last'],
    ['ArrowDown', 'row19'],
    ['End', 'last'],
    ['ArrowUp', 'sub'],
    ['ArrowRight', 'child'],
    ['Escape', 'sub'],
    ['Home', 'row19'],
  ]) {
    await press(key);
    await opened();
    if (key === 'ArrowRight' || key === 'Escape') await page.waitForFunction(() => !menu.surface.edges);
    assert.deepEqual(await row(), { id, visible: true, y: [200, 0, 0] }, key);
  }
  await page.evaluate(() => {
    menu.close({ immediate: true });
    form.insertAdjacentHTML('afterbegin', '<span data-lg-autofocus>账号</span>');
    pop.open();
  });
  await opened();
  assert.equal(await active(), 'add');
  await press('Shift+Tab');
  assert.equal(await active(), 'cancel');
  await press('Tab');
  assert.equal(await active(), 'add');
  await page.evaluate(() => {
    pop.close({ immediate: true });
    cancel.dataset.lgAutofocus = '';
    cancel.tabIndex = -1;
    pop.open();
  });
  await opened();
  assert.equal(await active(), 'cancel');
  await page.evaluate(() => {
    pop.close({ immediate: true });
    form.innerHTML = '<input hidden><button disabled>不可用</button>';
    pop.open();
  });
  await opened();
  assert.equal(await active(), 'form');
  assert.deepEqual(errors, []);
  await page.close();
}

const { server, url } = await serve();
try {
  await browsers(async (browser, key) => {
    for (const motion of ['reduce', 'no-preference']) await keyboardFocus(browser, url, motion);
    for (const dpr of [1, 1.5, 2, 3]) {
      const page = await browser.newPage({
        viewport: { width: 412, height: 812 },
        deviceScaleFactor: dpr,
        colorScheme: dpr === 3 || dpr === 1.5 ? 'dark' : 'light',
      });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(url + '/test/blank.html');
      await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
      await page.addStyleTag({
        content: `
        body{margin:0;height:100vh;background:repeating-linear-gradient(125deg,#46157e,#fc916e 120px,#004a75 260px,#46157e 400px)}
        #source{margin:44px 24px;border-radius:50%;border:none;width:52px;height:52px;background:#ffffff50}`,
      });
      await page.evaluate(async () => {
        const { GlassMenu } = await import('/src/liquid-glass.js');
        document.body.innerHTML =
          '<button id="source">•••</button><div hidden id="panel"><button>复制</button><button>收藏</button><button>另存为</button><hr><button>删除</button></div>';
        window.menu = new GlassMenu(source, panel, { width: 186 });
        window.surface = menu.surface;
        menu.open();
        cancelAnimationFrame(surface.raf);
        surface.raf = 0;
        await document.fonts.ready;
      });
      // The row clip used to switch back to a circle just for the
      // capsule-shaped poses on a fast open. Leave the actual glass and
      // maps circular. A reversal must immediately release the override.
      const poses = await page.evaluate(() => {
        const pose = (open, ms) => {
          surface.motion.seek(open, ms / 1000);
          surface.draw();
          return [surface.frame.style.cornerShape, surface.viewport.style.cornerShape];
        };
        return [pose(true, 23), pose(false, 192), pose(true, 32), pose(true, 112)];
      });
      for (const i of [0, 2]) {
        assert.equal(poses[i][0], 'round');
        assert.match(poses[i][1], /^superellipse\(/);
      }
      assert.equal(poses[1][1], '');
      assert.equal(poses[3][1], '');
      for (const t of [143, 200, 216]) {
        const pose = await page.evaluate((t) => {
          panel.style.overflowY = '';
          surface.motion.seek(true, t / 1000);
          surface.draw();
          const { x, y, width, height } = surface.frame.getBoundingClientRect();
          return {
            filter: panel.style.filter,
            clip: { x, y, width, height },
            overflow: getComputedStyle(panel).overflowY,
          };
        }, t);
        assert.equal(pose.overflow, 'hidden');
        assert.match(pose.filter, /^blur\(/);
        const shot = async (variant) => {
          await page.evaluate(async (variant) => {
            if (variant === 'auto') panel.style.overflowY = 'auto';
            if (variant === 'sharp') panel.style.filter = 'none';
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          }, variant);
          return PNG.sync.read(
            await page.screenshot({
              clip: pose.clip,
              path: '.test-output/' + [key, 'menu-focus', dpr, t, variant].join('-') + '.png',
            })
          ).data;
        };
        const current = await shot('hidden');
        const old = await shot('auto');
        const sharp = await shot('sharp');
        const diff = difference(current, old);
        const signal = difference(old, sharp);
        console.log(key, dpr, t, pose.filter, diff, 'focus', signal);
        assert(diff.p99 <= 2 && diff.mean <= 0.22);
        assert(signal.mean > 0 && diff.mean < signal.mean);
      }
      await page.evaluate(() => {
        panel.style.overflowY = '';
        surface.play(true, true);
      });
      const overflow = () => page.evaluate(() => getComputedStyle(panel).overflowY);
      assert.equal(await overflow(), 'auto');
      await page.evaluate(() => {
        menu.close({ immediate: true });
        for (let i = 0; i < 25; i++) panel.append(panel.firstElementChild.cloneNode(true));
        menu.open();
      });
      assert.equal(await overflow(), 'auto');
      await page.waitForFunction(() => menu.layer.dataset.state === 'open');
      await page.keyboard.press('End');
      await page.waitForFunction(() => panel.scrollTop > 0, null, { timeout: 2500 });
      await page.evaluate(() => menu.destroy());
      assert.deepEqual(errors, []);
      await page.close();
    }
  });
} finally {
  server.close();
}
