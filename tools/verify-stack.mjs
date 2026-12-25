import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const { url, server } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({ viewport: { width: 410, height: 740 }, hasTouch: true });
    const cdp = await p.context().newCDPSession(p),
      errors = [];
    let panelY;
    const touch = (type, x, y = panelY) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: x == null ? [] : [{ x, y, id: 2, radiusX: 3, radiusY: 3 }],
      });
    p.on('pageerror', (e) => errors.push(e.stack));
    p.setDefaultTimeout(4200);
    const depth = () => p.evaluate(() => stack.depth);
    const still = () => p.waitForFunction(() => !stack.front);
    const push = async () => {
      await p.click('#to');
      await still();
      assert.equal(await depth(), 2);
    };
    try {
      await p.goto(url + '/test/blank.html');
      await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
      await p.addStyleTag({
        content: `body{margin:0;height:1600px}#app{margin:16px}section{height:416px;padding:24px}#detail {background:linear-gradient(45deg,#ddddfe,#fad8ff)}#home{background:#d1ffe3}h1{margin-top:0}`,
      });
      await p.evaluate(async () => {
        const { enhance } = await import('/src/liquid-glass.js');
        document.body.innerHTML = `<main id="app" class="lg-ui" data-lg="navigation"><section id="home" data-lg-scene="main" data-title="图库"><button class="lg-action" id="to" data-lg-push="album">查看相册</button></section><section data-lg-scene="album" id="detail" data-title="相册" hidden><h1>春日来信</h1><input type="range" data-lg="slider" value="0"></section></main>`;
        const host = document.querySelector('#app');
        window.before = host.cloneNode(true);
        window.ui = enhance(host);
        window.stack = ui.get(host);
      });
      // Standalone stacks use the same entrance as stacks with a toolbar.
      const reversal = await p.evaluate(() => {
        stack.push('album');
        const back = stack.back;
        stack.backAnim.pause();
        stack.backAnim.currentTime = 95;
        const before = +getComputedStyle(back).opacity;
        stack.pop();
        const after = +getComputedStyle(back).opacity;
        const leaving = !back.hidden && back.inert;
        stack.backAnim.finish();
        return { before, after, leaving };
      });
      assert(reversal.before > 0 && reversal.before < 1 && reversal.leaving);
      assert(Math.abs(reversal.after - reversal.before) < 0.01);
      await still();
      assert(await p.locator('.lg-back').isHidden());
      await push();
      const box = await p.locator('#detail').boundingBox();
      const w = box.width;
      panelY = box.y + box.height - 66;
      // The old fixed point can land on the larger slider. Both native
      // range ownership and a free swipe on the panel are checked below.
      assert.equal(await p.evaluate((y) => document.elementFromPoint(83, y).id, panelY), 'detail');
      // A CDP touchMove may return while Chromium is still showing the
      // previous sample. Measure during delivery of the requested move,
      // after the stack handler, without polling for a passing position.
      const targetX = 207;
      await p.evaluate((target) => {
        function sample(event) {
          if (event.pointerType !== 'touch' || event.clientX !== target) return;
          window.removeEventListener('pointermove', sample);
          window.liveDrag = { x: document.getElementById('detail').getBoundingClientRect().left };
        }
        window.addEventListener('pointermove', sample);
      }, targetX);
      await touch('touchStart', 83);
      await touch('touchMove', 126);
      await touch('touchMove', targetX);
      const { x } = await (await p.waitForFunction(() => window.liveDrag)).jsonValue();
      assert.ok(
        Math.abs(x - 140) < 3,
        'live drag x ' +
          x +
          ' ' +
          JSON.stringify(await p.evaluate(() => ({ contact: stack.contact, amount: stack.slide.x })))
      );
      await p.screenshot({ path: '.test-output/' + key + '-navigation.png', caret: 'initial' });
      await touch('touchCancel');
      await still();
      assert.equal(await depth(), 2);
      await touch('touchStart', 60);
      await touch('touchMove', 225);
      await touch('touchMove', 146);
      await p.waitForTimeout(50);
      await touch('touchEnd');
      await still();
      assert.equal(await depth(), 2, 'reversing at release cancels');
      const r = await p.locator('input').boundingBox();
      await touch('touchStart', r.x + 20, r.y + 16);
      await touch('touchMove', r.x + 200, r.y + 16);
      await touch('touchEnd');
      assert.equal(await depth(), 2, 'horizontal control keeps gesture');
      await touch('touchStart', 50);
      for (let i = 1; i <= 6; i++) await touch('touchMove', 50 + i * w * 0.11);
      await touch('touchEnd');
      await still();
      assert.equal(await depth(), 1);
      assert.equal(await p.evaluate(() => document.activeElement.id), 'to');
      await p.evaluate(() => {
        stack.push('album');
        stack.pop();
        stack.push('album');
      });
      await still();
      assert.equal(await depth(), 2);
      await p.evaluate(() => (stack.host.dir = 'rtl'));
      await touch('touchStart', 340);
      await touch('touchMove', 256);
      await touch('touchMove', 90);
      await touch('touchEnd');
      await still();
      assert.equal(await depth(), 1);
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await push();
      await p.keyboard.press('Escape');
      assert.equal(await depth(), 1);
      await p.evaluate(() => {
        stack.host.removeAttribute('dir');
        ui.destroy();
      });
      const restored = await p.evaluate(() =>
        before.isEqualNode(document.getElementById('app'))
          ? true
          : document.getElementById('app').outerHTML
      );
      assert.equal(restored, true);
      // A fixed-height navigation stack scrolls the active page beneath
      // its pinned controls. Each entry must retain its own position.
      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await p.evaluate(async () => {
        const { enhance } = await import('/src/liquid-glass.js');
        const host = document.querySelector('#app');
        host.style.height = '396px';
        host.dataset.lgEdge = 'gradient';
        for (const scene of host.children) scene.style.height = '1200px';
        window.before = host.cloneNode(true);
        window.ui = enhance(host);
        window.stack = ui.get(host);
        window.scrollTo(0, 0);
        host.scrollTop = 410;
      });
      const position = () =>
        p.evaluate(() => [
          stack.host.scrollTop,
          stack.bar.getBoundingClientRect().top - stack.host.getBoundingClientRect().top,
          stack.edge.veil.hidden,
        ]);
      await p.waitForFunction(() => stack.edge.progress === 1);
      const app = p.locator('#app');
      await app.locator(':scope > .lg-scrollbar').waitFor();
      assert.deepEqual(await position(), [410, 0, false]);
      await p.evaluate(() => stack.push('album'));
      assert.equal((await position())[1], 0);
      await still();
      assert.deepEqual(await position(), [0, 0, true]);
      await app.evaluate((el) => (el.scrollTop = 130));
      await p.waitForFunction(() => stack.edge.progress === 1);
      await touch('touchStart', 46, 266);
      await touch('touchMove', 142, 266);
      await p.waitForFunction(() => !!stack.front);
      assert.equal((await position())[1], 0);
      await touch('touchCancel');
      await still();
      assert.deepEqual(await position(), [130, 0, false]);
      await p.locator('#app .lg-back').click();
      assert.equal((await position())[1], 0);
      await still();
      assert.deepEqual(await position(), [410, 0, false]);
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await p.evaluate(() => stack.push('album'));
      assert.deepEqual(await position(), [0, 0, true]);
      await p.evaluate(() => stack.pop());
      assert.deepEqual(await position(), [410, 0, false]);
      assert(
        await p.evaluate(() => {
          ui.destroy();
          return before.isEqualNode(document.getElementById('app'));
        })
      );
      assert.deepEqual(errors, []);
      console.log(
        key,
        'interactive navigation: touch, cancel, reverse, RTL, native range and teardown OK'
      );
    } finally {
      if (errors.length) console.error(errors);
      await p.close();
    }
  });
} finally {
  server.close();
}
