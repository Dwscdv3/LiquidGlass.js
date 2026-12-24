import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });

async function checkIdleDetent(page) {
  const result = await page.evaluate(async () => {
    const { GlassDialog, setTheme } = await import('/src/liquid-glass.js');
    if (!window.requestIdleCallback) return null;
    const dialog = document.createElement('dialog');
    document.body.append(dialog);
    const sheet = new GlassDialog(dialog, { detent: 'medium' });
    // Let the first, medium preparation finish before changing the detent.
    // Multiple changes within one task should only prepare the final target.
    const idle = () => new Promise((resolve) => requestIdleCallback(() => resolve()));
    const mask = () => dialog.style.getPropertyValue('--lg-panel-mask');
    const height = () => Number(dialog.querySelector('feImage')?.getAttribute('height'));
    try {
      await idle();
      const medium = height();
      let prepared = 0;
      const prepare = sheet.optics.prepare.bind(sheet.optics);
      sheet.optics.prepare = (...args) => {
        prepared++;
        return prepare(...args);
      };
      for (const detent of ['large', 'medium', 'large']) sheet.detent(detent);
      await idle();
      const pending = [prepared, height(), dialog.open];
      const vector = () => dialog.querySelector('feImage').getAttribute('href');
      const large = vector();
      for (const theme of ['dark', 'light', 'dark']) setTheme(dialog, theme);
      await idle();
      const before = mask();
      const dark = vector();
      const themed = [prepared, dialog.dataset.theme, dark !== large, dialog.open];
      sheet.show(dialog);
      return {
        medium,
        pending,
        themed,
        same: !!before && mask() === before && vector() === dark,
        actual: dialog.clientHeight,
      };
    } finally {
      sheet.destroy();
      dialog.remove();
    }
  });
  if (!result) return;
  assert.deepEqual(result.pending, [1, result.actual, false]);
  assert.deepEqual(result.themed, [2, 'dark', true, false]);
  assert(result.medium > 0 && result.medium < result.actual && result.same);
}

try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({
      viewport: { width: 424, height: 830 },
      hasTouch: true,
      colorScheme: 'light',
    });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.stack));
    p.setDefaultTimeout(6200);
    const d = p.locator('dialog'),
      grip = p.locator('.lg-grip');
    // Avoid Playwright's default temporary caret-color style on native inputs.
    const shot = async (name) => {
      await p.waitForTimeout(100);
      return p.screenshot({ caret: 'initial', path: '.test-output/' + key + '-sheet-' + name + '.png' });
    };
    const rest = async () => {
      await p.waitForFunction(
        () => !sheet.sheet.raf && !sheet.sheet.drag && sheet.animation?.playState !== 'running'
      );
    };
    const height = async () => Math.round((await d.boundingBox()).height);
    const hold = async () => {
      const b = await grip.boundingBox();
      const x = b.x + b.width / 2,
        y = b.y + b.height / 2;
      await p.mouse.move(x, y);
      await p.mouse.down();
      return (dy) => p.mouse.move(x, y + dy, { steps: 6 });
    };
    try {
      await p.goto(url + '/test/blank.html');
      await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
      if (!['webkit', 'firefox'].includes(key)) await checkIdleDetent(p);
      await p.addStyleTag({
        content: `body{margin:0;height:100dvh;background:repeating-linear-gradient(132deg,#c43355 0 37px,#5741aa 37px 101px,#3cb1c7 101px 195px)}
 #launch{position:absolute;bottom:36px;right:35px;background:white;border:none;padding:10px 18px;border-radius:30px}
 .lg-overlay{--lg-paper:light-dark(#ffffff99,#252530c4)}input{font:inherit;width:100%;padding:10px 14px;border:1px solid #8993a530;border-radius:15px;background:var(--lg-fill);margin-bottom:18px}`,
      });
      await p.evaluate(async () => {
        const { GlassDialog } = await import('/src/liquid-glass.js');
        document.body.innerHTML = `<button id="launch">编辑</button><dialog id="edit" aria-labelledby="title"><h2 id="title">编辑相册</h2><p>向上拖动手柄展开，向下拖动收起。</p><form method="dialog"><input aria-label="名称" required value="夏日"><div class="lg-actions"><button id="cancel" type="button" data-lg-dismiss="cancel">取消</button><button value="ok" id="save" data-primary>保存</button></div></form></dialog>`;
        const dialog = document.querySelector('dialog');
        window.template = dialog.cloneNode(true);
        window.events = [];
        window.sheet = new GlassDialog(dialog, { detent: 'medium' });
        dialog.addEventListener(
          'glassopen',
          () => {
            const a = sheet.animation;
            a.pause();
            a.currentTime = 0;
            const duration = a.effect.getTiming().duration;
            const samples = [0, 100, 200, 400, 600, duration].map((ms) => {
              a.currentTime = ms;
              return dialog.getBoundingClientRect().top;
            });
            window.openFrame = { duration, samples, height: innerHeight, keys: a.effect.getKeyframes() };
            a.currentTime = 0;
            a.play();
          },
          { once: true }
        );
        for (const type of ['glassopen', 'glassdetent', 'glassclose'])
          dialog.addEventListener(type, (e) => events.push([type, e.detail.value]));
        document.querySelector('#launch').onclick = (e) => sheet.show(e.currentTarget);
      });
      await p.click('#launch');
      await rest();
      const opening = await p.evaluate(() => openFrame);
      const [start, at100, at200, mid, tail, end] = opening.samples;
      const distance = start - end;
      console.log(
        key,
        'sheet opening progress (%) at 0/100/200/400/600/end ms',
        opening.samples.map((top) => +(((start - top) * 100) / distance).toFixed(2))
      );
      assert(
        start >= opening.height &&
          opening.keys.every((key) => !key.clipPath) &&
          opening.duration === 800 &&
          at100 - end > 0.35 * distance &&
          at100 - end < 0.4 * distance &&
          at200 - end > 0.13 * distance &&
          at200 - end < 0.17 * distance &&
          mid - end > 0.02 * distance &&
          mid - end < 0.04 * distance &&
          tail - end > 1 &&
          tail - end < 0.0055 * distance,
        JSON.stringify(opening)
      );
      const medium = await height();
      assert(Math.abs(medium - 432) <= 2);
      const color = () => d.evaluate((e) => getComputedStyle(e).backgroundColor);
      const smallColor = await color();
      const a = PNG.sync.read(await shot('medium'));
      const filter = await d.evaluate((e) => {
        const f = getComputedStyle(e).backdropFilter;
        e.style.backdropFilter = f.replace(/url\(.*\)/, '');
        return f;
      });
      assert(filter.includes('url('));
      const b = PNG.sync.read(await shot('plain'));
      let pixels = 0;
      for (let i = 0; i < a.data.length; i += 4) if (Math.abs(a.data[i] - b.data[i]) > 5) pixels++;
      console.log(key, 'sheet displacement', pixels);
      assert(pixels > 200, 'No visible glass displacement');
      await d.evaluate((e) => e.style.removeProperty('backdrop-filter'));
      const scrollEdges = async (theme) => {
        // Force overflow and actually move the inner scroller. The rim,
        // optics extent and handle all belong to the stationary frame.
        const info = await d.evaluate((host) => {
          const scroll = host.querySelector('.lg-sheet-scroll');
          const originalWidth = scroll.clientWidth;
          const extra = document.createElement('div');
          extra.id = 'extra';
          extra.style.cssText =
            'height:1450px;background:repeating-linear-gradient(#aaa3 0 10px,transparent 10px 48px)';
          scroll.append(extra);
          const rim = getComputedStyle(host, '::after');
          const grip = host.querySelector('.lg-grip');
          return [
            host.clientWidth,
            host.offsetWidth,
            scroll.scrollHeight,
            scroll.clientHeight,
            parseFloat(rim.width),
            parseFloat(rim.opacity),
            grip.getBoundingClientRect().top,
            host.querySelector('feImage').getAttribute('width'),
            originalWidth,
            scroll.clientWidth,
            scroll.offsetWidth,
          ];
        });
        assert.equal(info[0], info[1], theme + ' outer scrollbar');
        assert.equal(info[8], info[9], theme + ' content width changed');
        assert.equal(info[9], info[10], theme + ' inner scrollbar gutter');
        await d.locator('.lg-scroll-thumb').waitFor({ state: 'visible' });
        const inset = await d.evaluate((host) => {
          const r = host.getBoundingClientRect(),
            grip = host.querySelector('.lg-grip').getBoundingClientRect();
          const b = host.querySelector('.lg-scrollbar').getBoundingClientRect();
          const t = host.querySelector('.lg-scroll-thumb').getBoundingClientRect();
          return { start: b.top - grip.bottom, inset: r.right - t.right, foot: r.bottom - b.bottom };
        });
        assert(
          inset.start >= -0.5 && inset.inset >= 5 && inset.inset <= 7 && inset.foot > 15,
          JSON.stringify(inset)
        );
        assert(info[2] > info[3] + 900);
        assert(Math.abs(info[4] - info[0]) < 1);
        assert.equal(
          info[5],
          theme === 'dark'
            ? 0.97
            : await p.evaluate(() => (matchMedia('(dynamic-range: high)').matches ? 0.48 : 0.9))
        );
        assert.equal(parseFloat(info[7]), info[0]);
        const before = PNG.sync.read(await shot(theme + '-scroll-top'));
        await p.locator('.lg-sheet-scroll').evaluate((s) => {
          s.scrollTop = 579;
        });
        const after = PNG.sync.read(await shot(theme + '-scroll-mid'));
        const moved = await d.evaluate((h) => [
          h.scrollTop,
          h.querySelector('.lg-sheet-scroll').scrollTop,
          h.querySelector('.lg-grip').getBoundingClientRect().top,
        ]);
        assert.deepEqual(moved, [0, 579, info[6]]);
        const b = await d.boundingBox();
        let edge = 0,
          inside = 0;
        for (let j = Math.ceil(b.y) + 2; j < b.y + b.height - 2; j++)
          for (let i = Math.ceil(b.x); i < b.x + b.width; i++) {
            const t = 4 * (j * before.width + i);
            if (Math.abs(before.data[t] - after.data[t]) < 4) continue;
            if (Math.min(i - b.x, b.x + b.width - i, j - b.y, b.y + b.height - j) < 6) edge++;
            else inside++;
          }
        assert(inside > 800 && edge < 12, JSON.stringify({ theme, inside, edge }));
        // Only the first wheel step expands the sheet. The next one must
        // reach the native scrollport, even after collapsing and reopening.
        const port = p.locator('.lg-sheet-scroll');
        await port.evaluate((s) => {
          s.scrollTop = 0;
        });
        await p.mouse.move(b.x + 26, b.y + b.height - 58);
        await p.mouse.wheel(0, 100);
        await p.waitForSelector('dialog[data-detent=large]');
        await rest();
        assert.equal(await port.evaluate((s) => s.scrollTop), 0);
        await p.mouse.wheel(0, 100);
        await p.waitForFunction(() => sheet.sheet.content.scrollTop > 0);
        await p.evaluate(() => sheet.detent('medium'));
        await rest();
        await p.locator('#extra').evaluate((e) => e.remove());
        await p.locator('.lg-sheet-scroll').evaluate((s) => {
          s.scrollTop = 0;
        });
      };
      await scrollEdges('light');
      const move = await hold();
      await move(-123);
      assert((await height()) > medium + 104 && (await height()) < medium + 140);
      await shot('pull');
      assert(
        await d.evaluate(
          (el) =>
            Number(el.querySelector(':scope > svg feImage').getAttribute('height')) === el.clientHeight
        )
      );
      await p.mouse.up();
      await rest();
      assert.equal(await d.getAttribute('data-detent'), 'large');
      assert((await height()) >= 780);
      assert.notEqual(await color(), smallColor);
      await shot('large');
      const lower = await hold();
      await lower(143);
      await p.waitForTimeout(165);
      await p.mouse.up();
      await rest();
      assert.equal(await height(), medium);
      await grip.focus();
      await p.keyboard.press('ArrowUp');
      await rest();
      assert.equal(await d.getAttribute('data-detent'), 'large');
      await p.keyboard.press('ArrowDown');
      await rest();
      await p.emulateMedia({ colorScheme: 'dark' });
      await p.waitForSelector('dialog[data-theme=dark]');
      assert.equal(await d.getAttribute('data-theme'), 'dark');
      await shot('dark');
      await scrollEdges('dark');
      await p.locator('input').focus();
      await p.keyboard.press('Control+a');
      await p.keyboard.press('Backspace');
      await p.click('#save');
      assert(await d.isVisible());
      await p.locator('input').focus();
      await p.keyboard.insertText('夏日海边');
      await p.click('#save');
      await d.waitFor({ state: 'hidden' });
      assert.equal(await d.evaluate((e) => e.returnValue), 'ok');
      assert.equal(await p.evaluate(() => document.activeElement.id), 'launch');
      // Reverse the long entrance twice, then grab the still-moving grip.
      const jumps = await d.evaluate((el) => {
        const top = () => el.getBoundingClientRect().top;
        const pause = (ms) => {
          sheet.animation.pause();
          sheet.animation.currentTime = ms;
          return top();
        };
        sheet.show(launch);
        const opening = pause(160);
        sheet.close();
        const closing = pause(0);
        const returning = pause(76);
        sheet.show(launch);
        const reopened = pause(0);
        const grip = pause(210);
        return [Math.abs(opening - closing), Math.abs(returning - reopened), grip];
      });
      assert(jumps[0] < 0.1 && jumps[1] < 0.1, JSON.stringify(jumps));
      const catchGrip = await hold();
      assert(Math.abs((await d.boundingBox()).y - jumps[2]) < 0.1);
      await catchGrip(-12);
      assert(Math.abs((await d.boundingBox()).y - jumps[2] + 12) < 0.2);
      await p.mouse.up();
      await rest();
      assert.equal(await height(), medium);
      await p.evaluate(() =>
        document
          .querySelector('dialog')
          .addEventListener('glassbeforeclose', (e) => e.preventDefault(), { once: true })
      );
      const prevented = await hold();
      await prevented(169);
      await p.mouse.up();
      await rest();
      assert(await d.isVisible());
      assert.equal(await height(), medium);
      const leave = await hold();
      await leave(175);
      await p.mouse.up();
      await d.waitFor({ state: 'hidden' });
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await p.tap('#launch');
      await p.tap('.lg-grip');
      assert.equal(await d.getAttribute('data-detent'), 'large');
      await p.setViewportSize({ width: 360, height: 640 });
      await p.waitForTimeout(100);
      assert((await height()) < 610);
      // A keyboard or a landscape viewport can leave less room than
      // two full shoulders. The radius must track a short drag within
      // one cache band, in both directions.
      await p.setViewportSize({ width: 780, height: 220 });
      await p.waitForFunction(() => sheet.sheet.medium === 114);
      await p.evaluate(() => sheet.detent('medium'));
      await rest();
      const short = await hold();
      for (const dy of [-10, -28, -10]) {
        await short(dy);
        const [h, r, extent] = await d.evaluate(async (el) => {
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          return [
            el.clientHeight,
            parseFloat(el.style.getPropertyValue('--lg-panel-radius')),
            +el.querySelector(':scope > svg feImage').getAttribute('height'),
          ];
        });
        assert.equal(h, 114 - dy);
        assert(Math.abs(r - h / 3) < 0.01, JSON.stringify({ h, r }));
        assert.equal(extent, h);
      }
      await shot('short');
      await p.mouse.up();
      await rest();
      await p.setViewportSize({ width: 360, height: 640 });
      await p.keyboard.press('Escape');
      await d.waitFor({ state: 'hidden' });
      await p.evaluate(() => sheet.destroy());
      const tree = await d.evaluate((e) => ({
        ok: e.isEqualNode(template),
        current: e.outerHTML,
        before: template.outerHTML,
        events,
      }));
      assert(tree.ok, JSON.stringify(tree).slice(0, 2100));
      // Action sheets remain available to authors but are hidden in the gallery.
      await p.evaluate(async () => {
        const { enhance } = await import('/src/liquid-glass.js');
        document.body.innerHTML =
          '<button data-lg-open="actions">Options</button><dialog id="actions" data-lg="actions"><h2>Photos</h2><div class="lg-actions"><button type="button" data-lg-dismiss="cover">Cover</button></div></dialog>';
        window.actionUI = enhance();
      });
      await p.click('[data-lg-open=actions]');
      await d.waitFor({ state: 'visible' });
      await d.locator('[data-lg-dismiss=cover]').click();
      await d.waitFor({ state: 'hidden' });
      assert.equal(await d.evaluate((el) => el.returnValue), 'cover');
      await p.evaluate(() => actionUI.destroy());
      assert.deepEqual(errors, []);
      console.log(
        key,
        'sheet drag, detents, reverse, cancel, form validation, focus, reduced motion, cleanup OK'
      );
    } catch (error) {
      await shot('error');
      console.log(
        errors,
        await d.evaluateAll((dialogs) =>
          dialogs.map((el) => [el.dataset.state, el.dataset.detent, el.clientHeight, window.events])
        )
      );
      throw error;
    } finally {
      await p.close();
    }
  });
} finally {
  server.close();
}
