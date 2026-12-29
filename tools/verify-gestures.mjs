import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { mkdir } from 'node:fs/promises';
const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({
      viewport: { width: 412, height: 785 },
      deviceScaleFactor: 2,
      hasTouch: true,
      colorScheme: 'light',
    });
    const cdp = await p.context().newCDPSession(p);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.stack));
    p.setDefaultTimeout(4600);
    const shot = (name) => p.screenshot({ path: '.test-output/' + key + '-gesture-' + name + '.png' });
    const point = async (s) => {
      const b = await p.locator(s).boundingBox();
      assert(b, s);
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const touch = (type, pos) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: pos ? [{ id: 6, radiusX: 3, radiusY: 3, ...pos }] : [],
      });
    const active = '.lg-menu-layer:popover-open';
    const opened = () => p.waitForSelector(active + '[data-state=open]');
    const closed = () => p.waitForSelector(active, { state: 'hidden' });
    const selected = () => p.evaluate(() => window.picks.slice());
    const idle = () => p.waitForFunction(() => !window.menu.surface.edges);
    try {
      await p.goto(url + '/test/blank.html');
      await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
      await p.addStyleTag({
        content:
          'body{background:linear-gradient(135deg,#8abef8,#ffe9b3 40%,#b9e5b7 55%,#827bdd);height:100vh;margin:0}#launch,#context{position:absolute;left:130px;top:124px;width:150px;height:55px;border:0;border-radius:36px;background:transparent;font:500 18px sans-serif}#context{top:590px;touch-action:none}',
      });
      await p.evaluate(async () => {
        const { GlassMenu } = await import('/src/liquid-glass.js');
        document.body.innerHTML = `<button id="launch">相册选项</button><div hidden id="actions"><button id="first">设为封面</button><button id="more" data-lg-submenu="album">移入相册</button><div hidden id="album"><button id="back" data-lg-back>相册</button><button>远方</button><button id="last">旅行</button><button>蓝色海岸</button><button>四月</button><button>冬天</button></div><button disabled id="disabled">上传</button><hr><button id="favorite">收藏</button></div><button id="context">长按</button><div id="context-panel" hidden><button>打开</button><button id="context-row">保存副本</button></div>`;
        window.picks = [];
        window.events = [];
        const trigger = document.querySelector('#launch');
        window.originalRows = document.querySelector('#actions').cloneNode(true);
        const receive = ({ value }) => picks.push(value);
        window.menu = new GlassMenu(trigger, document.querySelector('#actions'), {
          side: 'bottom',
          onSelect: receive,
        });
        window.secondary = new GlassMenu(
          document.querySelector('#context'),
          document.querySelector('#context-panel'),
          { activation: 'context', onSelect: receive }
        );
        for (const type of ['glassopen', 'glassclose', 'glassaction'])
          trigger.addEventListener(type, () => events.push(type));
      });
      const anchor = await point('#launch');
      const start = async () => {
        await p.mouse.move(anchor.x, anchor.y);
        await p.mouse.down();
        await opened();
      };
      async function moveTo(s) {
        const t = await point(s);
        await p.mouse.move(t.x, t.y, { steps: 6 });
      }
      await start();
      await p.mouse.up();
      await p.waitForTimeout(100);
      assert.deepEqual(await selected(), []);
      assert.equal(await p.getAttribute('#launch', 'aria-expanded'), 'true');
      await p.keyboard.press('Escape');
      await closed();
      await start();
      await moveTo('#disabled');
      assert.equal(await p.locator('[data-lg-tracked]').count(), 0);
      await moveTo('#favorite');
      await p.waitForSelector('#favorite[data-lg-tracked]');
      await shot('tracked');
      await p.mouse.up();
      await closed();
      assert.deepEqual(await selected(), ['收藏']);
      await start();
      await p.mouse.move(20, 658, { steps: 5 });
      await p.mouse.up();
      await idle();
      assert.equal(await p.getAttribute('#launch', 'aria-expanded'), 'true');
      assert.equal(await p.locator('[data-lg-tracked], [data-lg-pressing]').count(), 0);
      const disabled = await point('#disabled');
      await p.mouse.click(disabled.x, disabled.y);
      assert.equal(await p.getAttribute('#launch', 'aria-expanded'), 'true');
      const origin = await point('#first');
      await touch('touchStart', origin);
      await touch('touchMove', { x: origin.x + 55, y: origin.y });
      await p.waitForFunction(() => menu.surface.drag?.x > 0.3);
      assert.equal(await p.locator('#first[data-lg-tracked]').count(), 1);
      await touch('touchMove', origin);
      await p.waitForFunction(() => !menu.surface.drag);
      await touch('touchMove', { x: 20, y: 658 });
      await p.waitForFunction(() => menu.surface.drag?.y > 0.35);
      await touch('touchEnd');
      await p.waitForFunction(() => !menu.surface.drag);
      assert.equal(await p.getAttribute('#launch', 'aria-expanded'), 'true');
      assert.deepEqual(await selected(), ['收藏']);
      await p.touchscreen.tap(20, 658);
      await closed();
      assert.deepEqual(await selected(), ['收藏']);
      await p.tap('#launch');
      await opened();
      await p.tap('#more');
      await idle();
      assert(!(await p.locator('#first').isVisible()) && (await p.locator('#last').isVisible()));
      await shot('level');
      await p.tap('#back');
      await idle();
      assert(await p.locator('#first').isVisible());
      await p.keyboard.press('ArrowRight');
      await idle();
      assert.equal(await p.evaluate(() => document.activeElement.id), 'back');
      await p.keyboard.press('Escape');
      await idle();
      assert.equal(await p.evaluate(() => document.activeElement.id), 'more');
      await p.keyboard.press('Enter');
      await p.keyboard.press('Escape');
      await idle();
      assert.equal(await p.evaluate(() => document.activeElement.id), 'more');
      await p.keyboard.press('Enter');
      await idle();
      await p.tap('#last');
      await closed();
      assert.deepEqual(await selected(), ['收藏', '旅行']);
      assert.deepEqual(await p.evaluate(() => events.filter((type) => type === 'glassopen').length), 4);
      await touch('touchStart', anchor);
      await opened();
      await touch('touchMove', await point('#favorite'));
      await p.waitForSelector('#favorite[data-lg-tracked]');
      await touch('touchEnd');
      await closed();
      assert.deepEqual(await selected(), ['收藏', '旅行', '收藏']);
      await touch('touchStart', anchor);
      await opened();
      await touch('touchMove', await point('#first'));
      await touch('touchCancel');
      await idle();
      assert.equal(await p.getAttribute('#launch', 'aria-expanded'), 'true');
      assert.equal(await p.locator('[data-lg-tracked], [data-lg-pressing]').count(), 0);
      await p.touchscreen.tap(20, 658);
      await closed();
      assert.equal((await selected()).length, 3);
      await touch('touchStart', await point('#context'));
      await opened();
      await touch('touchMove', await point('#context-row'));
      await p.waitForSelector('#context-row[data-lg-tracked]');
      await touch('touchEnd');
      await closed();
      assert.deepEqual(await selected(), ['收藏', '旅行', '收藏', '保存副本']);
      await p.evaluate(() => {
        secondary.options.slideToSelect = false;
      });
      await touch('touchStart', await point('#context'));
      await opened();
      await touch('touchMove', await point('#context-row'));
      assert.equal(await p.locator('[data-lg-tracked]').count(), 0);
      await touch('touchEnd');
      await p.waitForTimeout(90);
      assert.equal((await selected()).length, 4);
      assert.equal(await p.locator(active).count(), 1);
      // A second, deliberate press lights the original row. Dragging off
      // cancels the click without transferring it to a neighbour.
      const press = await point('#context-row');
      const capsule = p.locator(active + ' .lg-menu-capsule');
      await p.mouse.move(press.x, press.y);
      await p.mouse.down();
      assert.equal(await capsule.evaluate((pill) => getComputedStyle(pill).opacity), '1');
      await p.mouse.move(press.x, press.y - 48);
      assert.equal(await capsule.evaluate((pill) => getComputedStyle(pill).opacity), '0');
      await p.mouse.up();
      assert.equal((await selected()).length, 4);
      assert.equal(await p.locator('[data-lg-tracked],[data-lg-pressing]').count(), 0);
      await p.tap('#context-row');
      await closed();
      assert.equal((await selected()).length, 5);
      // The same menu in a shallow viewport permits a horizontal pull
      // and still yields a vertical swipe to the native scroll port.
      await p.setViewportSize({ width: 412, height: 206 });
      await p.evaluate(() => menu.open());
      await opened();
      const here = await point('#more');
      await touch('touchStart', here);
      await touch('touchMove', { x: here.x - 48, y: here.y });
      await p.waitForFunction(() => menu.surface.drag?.x < -0.25);
      await touch('touchCancel');
      await p.waitForFunction(() => !menu.surface.drag);
      await touch('touchStart', here);
      for (const delta of [15, 34, 58, 86]) await touch('touchMove', { x: here.x, y: here.y - delta });
      await touch('touchEnd');
      await p.waitForFunction(() => menu.panel.scrollTop > 10 && !menu.surface.drag);
      assert.equal((await selected()).length, 5);
      await p.keyboard.press('Escape');
      await closed();
      await p.setViewportSize({ width: 412, height: 785 });
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await p.tap('#launch');
      await opened();
      await p.tap('#more');
      assert.equal(await p.evaluate(() => !!menu.surface.edges), false);
      await p.evaluate(() => {
        menu.destroy();
        secondary.destroy();
      });
      assert.equal(
        await p.evaluate(() => document.querySelector('#actions').isEqualNode(originalRows)),
        true,
        await p.evaluate(() =>
          [originalRows.outerHTML, document.querySelector('#actions').outerHTML].join(' / ')
        )
      );
      assert.equal(await p.locator('[data-lg-menu-track],[data-lg-tracked],.lg-menu-layer').count(), 0);
      await checkCascade(p);
      await checkCascadeFade(p);
      assert.deepEqual(errors, []);
      console.log(
        key,
        'tap, hold, capture, disabled, cancel, touch context, nested, cascade, reverse, cleanup OK'
      );
    } catch (error) {
      await shot('issue');
      console.error(
        errors,
        await p.evaluate(() => ({
          picks: window.picks,
          events: window.events,
          focus: document.activeElement.id,
          layer: document.querySelector(':popover-open')?.dataset.state,
        }))
      );
      throw error;
    } finally {
      await p.close();
    }
  });
} finally {
  server.close();
}

// One captured pointer must be able to cross from the opener to another
// piece of glass without committing the parent or anyone underneath it.
async function checkCascade(page) {
  await page.setViewportSize({ width: 1040, height: 740 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(async () => {
    const { GlassMenu } = await import('/src/liquid-glass.js');
    document.body.innerHTML = `
      <button id="launch">⋯</button><div id="rootMenu" hidden data-lg-compact>
        <button id="parent" data-lg-submenu="child">排序方式</button>
        <div id="child" hidden>
          <button id="firstChoice">按标题</button><button id="byDate">按日期</button>
          <button data-lg-submenu="third" id="nest">更多</button>
          <div id="third" hidden><button id="lastChoice">按位置</button></div>
        </div>
        <button id="other">收藏</button>
      </div>`;
    window.originalRows = rootMenu.cloneNode(true);
    window.picks = [];
    window.menu = new GlassMenu(launch, rootMenu, {
      width: 'auto',
      submenu: 'cascade',
      slideToSelect: 'trigger',
      onSelect({ item, trigger }) {
        picks.push([item.id, trigger.id]);
      },
    });
  });
  const at = (id) => page.locator('#' + id);
  const move = async (id) => {
    const r = await at(id).boundingBox();
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2, { steps: 4 });
  };
  const root = page.locator('.lg-menu-layer:popover-open[data-state=open]');
  const openChild = root.locator('[data-lg-cascade][data-state=open] #child');
  await move('launch');
  await page.mouse.down();
  await root.waitFor();
  const plate = await at('rootMenu').boundingBox();
  await move('parent');
  await openChild.waitFor();
  assert.equal(await at('parent').getAttribute('aria-expanded'), 'true');
  await move('byDate');
  assert.equal(await at('byDate').getAttribute('data-lg-tracked'), '');
  await page.waitForTimeout(230);
  assert.ok(
    Math.abs((await at('firstChoice').boundingBox()).y - (await at('parent').boundingBox()).y) < 1,
    'A captured drag must not displace one pane relative to the other'
  );
  await page.mouse.up();
  await at('rootMenu').waitFor({ state: 'hidden' });
  assert.deepEqual(await page.evaluate(() => picks), [['byDate', 'launch']]);
  await at('launch').click();
  await root.waitFor();
  await move('parent');
  await openChild.waitFor();
  assert.deepEqual(await at('rootMenu').boundingBox(), plate);
  const opener = await at('parent').boundingBox(),
    row = await at('firstChoice').boundingBox();
  assert.ok(Math.abs(opener.y - row.y) < 1 && row.x > opener.x + opener.width);
  await move('other');
  await at('child').waitFor({ state: 'hidden' });
  assert.equal(await at('parent').getAttribute('aria-expanded'), 'false');
  await page.keyboard.press('Escape');
  await at('rootMenu').waitFor({ state: 'hidden' });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => menu.open({ point: { x: 1018, y: 710 }, keyboard: true }));
  await page.keyboard.press('ArrowRight');
  await openChild.waitFor();
  const left = await at('child').boundingBox();
  assert.ok(left.x + left.width <= (await at('parent').boundingBox()).x + 1);
  assert.ok(left.y >= 10 && left.y + left.height <= 730);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'firstChoice');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'lastChoice');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'nest');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'parent');
  await page.keyboard.press('ArrowRight');
  await page.evaluate(() => menu.destroy());
  assert.equal(await page.locator('.lg-menu-layer').count(), 0);
  assert.equal(
    await page.evaluate(() => rootMenu.isEqualNode(originalRows)),
    true,
    await page.evaluate(() => originalRows.outerHTML + ' / ' + rootMenu.outerHTML)
  );
}

// A nearly finished transition should already sample the same background
// as the resting glass. Measure the empty area to the right of the labels.
async function checkCascadeFade(page) {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.mouse.move(1, 1);
  const begin = (open) =>
    page.evaluate((opening) => {
      if (opening) menu.levels.forward(document.getElementById('parent'), false);
      else menu.levels.back();
      const layer = document.querySelector('[data-lg-cascade]');
      window.fade = layer.getAnimations({ subtree: true });
      for (const animation of fade) animation.pause();
      return fade.length;
    }, open);
  const sample = async (fraction) => {
    const clip = await page.evaluate((t) => {
      for (const animation of fade) animation.currentTime = animation.effect.getTiming().duration * t;
      const box = document.getElementById('child').getBoundingClientRect();
      return {
        x: Math.round(box.left + box.width * 0.65),
        y: Math.round(box.top + box.height / 2),
        width: 12,
        height: 12,
      };
    }, fraction);
    const { data } = PNG.sync.read(await page.screenshot({ clip }));
    let total = 0;
    for (let i = 0; i < data.length; i += 4) total += data[i] + data[i + 1] + data[i + 2];
    return Math.round((total * 4) / (data.length * 3));
  };
  for (const theme of ['dark', 'light']) {
    await page.evaluate(async (theme) => {
      const { GlassMenu } = await import('/src/liquid-glass.js');
      document.body.style.background = theme === 'dark' ? '#eee' : '#161616';
      document.getElementById('child').style.minWidth = '260px';
      window.menu = new GlassMenu(launch, rootMenu, { width: 'auto', submenu: 'cascade', theme });
      menu.open();
      menu.surface.play(true, true);
    }, theme);
    assert.ok(await begin(true));
    const start = await sample(0);
    const mid = await sample(0.25);
    const last = await sample(0.995);
    await page.evaluate(() => fade.forEach((a) => a.finish()));
    await page.waitForSelector('[data-lg-cascade][data-state=open]');
    const rest = await sample(1);
    assert.ok(await begin(false));
    const closing = await sample(0);
    const result = JSON.stringify({ theme, start, mid, last, rest, closing });
    assert.ok(Math.abs(start - rest) > 90, result);
    const progress = (mid - start) / (rest - start);
    assert.ok(progress > 0.3 && progress < 0.95, result);
    assert.ok(Math.abs(last - rest) <= 3 && Math.abs(closing - rest) <= 3, result);
    // Reopening cancels the outgoing surface. Reverse this second
    // opening before it settles and check continuity at the turn.
    assert.ok(await begin(true));
    const before = await sample(0.25);
    assert.ok(await begin(false));
    const after = await sample(0);
    assert.ok(Math.abs(after - before) <= 3, JSON.stringify({ theme, before, after }));
    console.log('cascade fade', result, 'reverse', before, after);
    await page.evaluate(() => menu.destroy());
  }
}
