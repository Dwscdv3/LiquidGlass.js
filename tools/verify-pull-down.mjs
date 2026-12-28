import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { sessions } from '../test/phone-metrics.mjs';
// Derive the held size from the four measured crest peaks in the original
// 3× recording. The stationary press changes local light and row selection.
const { menu: held } = JSON.parse(
  await readFile(new URL('../test/phone-scale.json', import.meta.url), 'utf8')
);
function stationary(frame) {
  for (const [, left, top, right, bottom] of held) {
    assert(
      Math.abs(frame[2] - (right - left + 1) / 3) < 0.05 &&
        Math.abs(frame[3] - (bottom - top + 1) / 3) < 0.05,
      'Stationary menu ' + frame
    );
  }
}
const { url, server } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({
      viewport: { width: 375, height: 812 },
      deviceScaleFactor: 3,
      hasTouch: true,
      colorScheme: 'dark',
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(6500);
    const prefix = '.test-output/' + key + '-pull';
    const shot = async (name) =>
      page.screenshot({
        path: prefix + '-' + name + '.png',
        clip: { x: 0, y: 0, width: 375, height: 244 },
      });
    await page.goto(url + '/test/reference.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.addStyleTag({
      content: `body{margin:0;background:black}main{text-align:center}
   h3{position:fixed;top:48px;left:0;right:0;font:600 17px/1.32 var(--lg-system-font);margin:0}
   small{display:block;font-weight:400;opacity:.53}
   article{position:fixed;top:144px;left:16px;right:16px;line-height:1.4;background:#232323;border-radius:20px;text-align:left;padding:12px}
   #src{color:white;position:fixed;top:50px;right:16px;width:44px;height:44px;background:none;border:0;padding:0;border-radius:50%}
   #src svg{display:block;margin:auto;width:22px;height:22px}
   `,
    });
    await page.evaluate(async () => {
      const { GlassMenu } = await import('/src/liquid-glass.js');
      const dot = `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.84"/><circle cx="12" cy="12" r="1.84"/><circle cx="19" cy="12" r="1.84"/></svg>`;
      const icon = `<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.4" fill="none"><circle cx="12" cy="12" r="10"/><path d="m7 12 3 3 7-7"/></svg>`;
      document.body.innerHTML = `<main class="lg-ui"><h3>所有笔记<small>24 条笔记</small></h3><article>海岸线的颜色从浅蓝变成了深蓝<br>周六 · 个人随笔</article><button aria-label="更多" id="src">${dot}</button><div id="panel" hidden><button id="a">${icon}画廊视图</button><hr><button id="b">${icon}选择笔记</button><button id="c">${icon}查看附件</button></div></main>`;
      window.actions = [];
      window.menu = new GlassMenu(src, panel, { onSelect: ({ item }) => actions.push(item.id) });
      window.s = menu.surface;
      window.render = (open, t) => {
        s.motion.seek(open, t / 1000);
        s.draw();
      };
      window.bounds = (el) => {
        const r = el.getBoundingClientRect();
        return [r.left, r.top, r.width, r.height];
      };
      await document.fonts.ready;
    });
    await page.tap('#src');
    await page.waitForFunction(() => menu.layer.dataset.state === 'open');
    const state = await page.evaluate(() => [s.pull, bounds(s.frame), bounds(a), bounds(b), bounds(c)]);
    console.log('down', state);
    assert(state[0]);
    assert.deepEqual(state[1].map(Math.round), [115, 50, 250, 150]);
    assert.deepEqual(state[2].map(Math.round), [125, 60, 230, 36]);
    await shot('rest');
    // Exercise the real HDR carriers even on the SDR headless machine.
    // Removing the glyph mask must not expose a transitioning white
    // background colour on any of the buttons.
    const ink = await page.evaluate(async () => {
      const { mountInk } = await import('/src/contact-light.js');
      const rows = [a, b, c];
      const colours = () => rows.map((el) => getComputedStyle(el).backgroundColor);
      const before = colours();
      const restore = rows.map((el) => {
        const undo = mountInk(el, false);
        el.style.setProperty('--lg-ink-floor', 'rgba(255,255,255,.5)');
        el.style.setProperty('--lg-ink-lit', 'white');
        return undo;
      });
      await new Promise((r) => setTimeout(r, 150));
      const lit = colours();
      const clipped = rows.every((el) => {
        const m = el.querySelector('[data-lg-glyph]');
        return (
          m &&
          getComputedStyle(m).maskImage !== 'none' &&
          getComputedStyle(el).webkitTextFillColor === 'rgba(0, 0, 0, 0)' &&
          getComputedStyle(el.querySelector('svg')).opacity === '0'
        );
      });
      restore.forEach((undo) => undo());
      const after = colours();
      const fading = rows.some((el) =>
        el.getAnimations().some((a) => a.transitionProperty === 'background-color')
      );
      return { before, lit, clipped, after, fading };
    });
    assert(ink.clipped && !ink.fading);
    assert.deepEqual(ink.lit, ink.before);
    assert.deepEqual(ink.after, ink.before);
    const stats = await page.evaluate((runs) => {
      const errors = [];
      const save = [s.from, s.to];
      const rect = ([l, t, r, b], radius) => ({
        x: l / 3,
        y: t / 3,
        width: (r - l) / 3,
        height: (b - t) / 3,
        radius: radius ?? Math.min(r - l, b - t) / 6,
      });
      for (const run of runs) {
        s.from = rect(run.fromBox);
        s.to = { ...s.to, ...rect(run.end, 28) };
        for (const [dt, ...points] of run.samples) {
          render(run.open, (dt * 1000) / 600);
          const b = s.frame.getBoundingClientRect();
          [b.left, b.top, b.right, b.bottom].forEach((v, i) => errors.push(Math.abs(v - points[i] / 3)));
        }
      }
      [s.from, s.to] = save;
      render(true, 600);
      return {
        edges: errors.length,
        mae: errors.reduce((a, b) => a + b) / errors.length,
        max: Math.max(...errors),
        p95: errors.sort((a, b) => a - b)[Math.round(0.95 * (errors.length - 1))],
      };
    }, sessions);
    console.log('recorded vs DOM', stats);
    assert(stats.edges === 660 && stats.mae < 1.32 && stats.p95 < 5.9);
    for (const [open, t] of [
      [true, 82],
      [true, 128],
      [true, 168],
      [true, 227],
      [false, 35],
      [false, 105],
      [false, 158],
      [false, 202],
      [false, 280],
    ]) {
      const pose = await page.evaluate(
        ([open, t]) => {
          render(open, t);
          return [
            s.frame.style.borderRadius,
            s.back.pane.style.maskImage.startsWith('url('),
            s.symbol.style.display,
            +s.symbol.style.opacity,
          ];
        },
        [open, t]
      );
      await shot((open ? 'in' : 'out') + t);
      if (!open && t === 158) {
        assert.equal(pose[0], '0px');
        assert(pose[1] && pose[2] === 'grid' && pose[3] > 0.25);
      }
    }
    await page.evaluate(() => render(true, 500));
    const press = async (id, mouse = true) => {
      const r = await page.locator('#' + id).boundingBox();
      const xy = [r.x + r.width / 2, r.y + r.height / 2];
      if (mouse) {
        await page.mouse.move(...xy);
        await page.mouse.down();
      }
      return xy;
    };
    const first = await press('a');
    await page.waitForSelector('#a[data-lg-tracked]');
    await page.waitForTimeout(85);
    await shot('first');
    const inspect = () =>
      page.evaluate(() => {
        const p = s.viewport.querySelector('.lg-menu-capsule');
        return {
          box: bounds(p),
          first: bounds(document.querySelector('#a')),
          last: bounds(document.querySelector('#c')),
          radius: getComputedStyle(p).borderRadius,
          opacity: +getComputedStyle(p).opacity,
          frame: bounds(s.frame),
          tracked: panel.querySelector('[data-lg-tracked]')?.id,
          count: panel.querySelectorAll('[data-lg-tracked]').length,
        };
      });
    const top = await inspect();
    assert(Math.abs(top.box[1] - top.first[1]) < 0.2);
    stationary(top.frame);
    assert(
      await page.evaluate(
        () => menu.layer.hasAttribute('data-lg-pressing') && !!s.viewport.dataset.lgSpot
      )
    );
    const dx = ((top.box[0] - top.frame[0]) * 250) / top.frame[2];
    const dy = ((top.box[1] - top.frame[1]) * 150) / top.frame[3];
    assert(Math.abs(dx - 10) < 0.15 && Math.abs(dx - dy) < 0.15);
    assert.equal(top.count, 1);
    assert.equal(top.radius, '18px');
    await page.mouse.move(242, 106.5, { steps: 6 });
    await page.waitForTimeout(270);
    const middle = await inspect();
    console.log('pill at divider', middle);
    assert(!middle.count && middle.opacity === 1 && Math.abs(middle.box[1] - middle.first[1]) < 0.15);
    await shot('divider');
    const last = await press('c', false);
    await page.mouse.move(...last, { steps: 7 });
    await page.waitForTimeout(260);
    const end = await inspect();
    await shot('third');
    console.log('last selection after snap', end);
    assert.equal(end.tracked, 'c');
    assert(Math.abs(end.box[1] + end.box[3] - end.last[1] - end.last[3]) < 0.2);
    await page.mouse.up();
    await page.waitForFunction(() => !menu.visible);
    assert.deepEqual(await page.evaluate(() => actions), ['c']);
    await page.tap('#src');
    await page.waitForFunction(() => menu.layer.dataset.state === 'open');
    const client = await page.context().newCDPSession(page);
    const touch = async (type, xy) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: xy ? [{ id: 41, x: xy[0], y: xy[1] }] : [],
      });
    await touch('touchStart', first);
    await touch('touchMove', last);
    await page.waitForSelector('#c[data-lg-tracked]');
    await touch('touchEnd');
    await page.waitForFunction(() => !menu.visible);
    assert.deepEqual(await page.evaluate(() => actions), ['c', 'c']);
    await page.click('#src');
    await page.waitForFunction(() => menu.layer.dataset.state === 'open');
    await press('b');
    await page.mouse.move(204, 312, { steps: 7 });
    await page.waitForTimeout(240);
    const pulled = await inspect();
    // The divider and last row are both inside the glass. Displacement
    // accumulates from the first row even as the capsule snaps to the next.
    const [w, h] = top.frame.slice(2);
    assert(middle.frame[2] < w - 1 && middle.frame[3] > h + 1);
    assert(end.frame[2] < middle.frame[2] - 1 && end.frame[3] > middle.frame[3] + 1);
    const squeeze = w - pulled.frame[2],
      stretch = pulled.frame[3] - h;
    assert(
      squeeze > 4 && squeeze < 7.5 && stretch > 5 && stretch < 9 && pulled.opacity === 0,
      JSON.stringify(pulled)
    );
    console.log('menu press and pull', middle.frame, pulled.frame);
    await shot('pull');
    await page.mouse.up();
    await page.waitForFunction(
      () => menu.opened && !s.drag && !panel.querySelector('[data-lg-tracked]')
    );
    assert.deepEqual((await inspect()).frame.slice(2), [250, 150]);
    for (const y of [54, 106]) {
      await page.mouse.click(230, y);
      await page.waitForTimeout(100);
      assert(await page.evaluate(() => menu.opened && !menu.layer.hasAttribute('data-lg-pressing')));
    }
    await page.mouse.click(70, 300);
    await page.waitForFunction(() => !menu.visible);
    assert.deepEqual(await page.evaluate(() => actions), ['c', 'c']);
    const continuous = await page.evaluate(() => {
      let jump = 0;
      for (const t of [18, 45, 89, 138, 250, 320]) {
        menu.open();
        cancelAnimationFrame(s.raf);
        s.raf = 0;
        render(true, t);
        const start = bounds(s.frame);
        for (const op of ['close', 'open']) {
          menu[op]();
          cancelAnimationFrame(s.raf);
          s.raf = 0;
          s.motion.step(s.goal, 0);
          s.draw();
          jump = Math.max(jump, ...bounds(s.frame).map((v, i) => Math.abs(v - start[i])));
        }
        menu.close({ immediate: true });
      }
      return jump;
    });
    assert(continuous < 0.018);
    // Reproduce a fast tap delivered entirely between display frames. A
    // frozen compositor clock keeps the exposure test independent of GPU
    // startup and tests the actual contact and click listeners in order.
    await page.clock.install({ time: new Date('2026-12-21T03:21:00Z') });
    await page.clock.pauseAt(new Date('2026-12-21T03:21:05Z'));
    const handoff = await page.evaluate(() => {
      const init = {
        isPrimary: true,
        bubbles: true,
        composed: true,
        cancelable: true,
        pointerType: 'touch',
        pointerId: 17,
        button: 0,
        clientX: 337,
        clientY: 72,
      };
      src.dispatchEvent(new PointerEvent('pointerdown', { ...init, buttons: 1 }));
      src.dispatchEvent(new PointerEvent('pointerup', init));
      src.dispatchEvent(new PointerEvent('click', { ...init, detail: 1 }));
      return [!!s.lift, bounds(src)[2], s.progress.x];
    });
    assert.deepEqual(handoff, [true, 44, 0]);
    await page.clock.runFor(115);
    const raised = await page.evaluate(() => [bounds(menu.glass.root)[2], bounds(src)[2], s.progress.x]);
    assert(raised[0] > 57 && raised[0] < 63 && raised[1] === 44 && !raised[2], JSON.stringify(raised));
    await page.clock.runFor(42);
    const passed = await page.evaluate(() => [s.from.width, s.progress.x, !!s.lift]);
    console.log(key, '44pt pressed and handed off', raised[0], passed[0]);
    assert(
      passed[0] > 53 && passed[0] < raised[0] && passed[1] > 0 && !passed[2],
      JSON.stringify(passed)
    );
    await page.evaluate(() => menu.close({ immediate: true }));
    await page.clock.runFor(950);
    await page.clock.resume();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.focus('#src');
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.activeElement === a);
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.activeElement === b);
    assert(
      await page.locator('#b').evaluate((el) => {
        const s = getComputedStyle(el);
        // Blink can serialize round as its equivalent superellipse(1).
        return (
          ['round', 'superellipse(1)'].includes(s.cornerShape) &&
          // The single-line capsule must also be concentric with the
          // 28-unit outer corner when a label grows to a second line.
          el.offsetHeight === 36 &&
          parseFloat(s.borderRadius) === el.offsetHeight / 2 &&
          parseFloat(s.borderRadius) + parseFloat(getComputedStyle(panel).paddingLeft) === 28
        );
      })
    );
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !menu.visible);
    await page.evaluate(() => menu.destroy());
    assert.equal(
      await page.locator('.lg-menu-capsule,.lg-return-symbol,.lg-menu-layer,[data-glass-light]').count(),
      0
    );
    assert.deepEqual(errors, []);
    await writeFile(
      prefix + '.json',
      JSON.stringify({ stats, state, top, middle, end, pulled, continuous, raised, passed }, null, 2)
    );
    console.log(
      'downward DOM replay, tear, direct tracking, edge pull, touch, keyboard and reversal OK'
    );
    await page.close();
  });
} finally {
  server.close();
}
