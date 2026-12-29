import assert from 'node:assert/strict';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
const { url, server } = await serve();
try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({
      viewport: { width: 812, height: 375 },
      colorScheme: 'dark',
      hasTouch: true,
    });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.stack));
    p.setDefaultTimeout(6200);
    await p.goto(url + '/test/reference.html');
    await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await p.addStyleTag({
      content: `body{margin:0}#split{height:375px;--lg-sidebar-width:40%;background:#1c1c1e}
    #trigger{position:absolute;left:55px;top:196px;width:202px;height:32px;background:none;color:inherit}
    #toggle {position:absolute;inset-block-start:12px;inset-inline-start:12px;z-index:1}
    #screen {background:linear-gradient(20deg,#0058ef,#1b3154)}
    #openDialog {position:fixed;top:10px;right:12px}
    #text {height:18px}
    #content {width:100%}
    #panel {background-image:linear-gradient(90deg,#123,#234)}
    dialog{min-height:142px}`,
    });
    await p.evaluate(async () => {
      const lib = await import('/src/liquid-glass.js');
      document.body.innerHTML = `<div id="content" class="lg-ui" data-lg-theme="dark">
      <div data-lg="sidebar" id="split" style="--lg-sidebar-offset:3px!important">
        <button id="toggle" data-lg-sidebar-toggle>目录</button>
        <aside hidden data-lg-side id="side"><button id="trigger" data-lg="popover" aria-controls="panel">保存设置</button>
          <div id="panel" hidden style="color:inherit"><button data-lg-dismiss id="save">收藏</button></div>
        </aside>
        <div data-lg-main id="screen"></div>
      </div>
      <button id="openDialog" data-lg-open="promptBox">确认</button>
      <dialog data-lg="alert" id="promptBox" aria-labelledby="text">
        <h2 id="text">选择内容</h2><form method="dialog"><div class="lg-actions"><button value="ok">确认</button></div></form>
      </dialog>
    </div>`;
      window.before = content.cloneNode(true);
      window.ui = lib.enhance(content, {
        popover: { glass: false, transition: 'callout', side: 'top' },
      });
      window.drawer = ui.get(split);
      window.tip = ui.get(trigger);
      window.box = ui.get(promptBox);
      window.trace = [];
      for (const name of ['glassopen', 'glassclose'])
        content.addEventListener(name, (e) => trace.push(e.target.id + ':' + name));
      window.paint = lib.setTheme;
    });
    const settled = () => p.waitForFunction(() => !drawer.raf);
    const opened = () => p.waitForFunction(() => tip.layer.dataset.state === 'open');
    const closed = () => p.waitForFunction(() => !tip.visible);
    const active = () => p.evaluate(() => document.activeElement.id);
    const getWidth = () => p.locator('#screen').evaluate((e) => e.offsetWidth);
    assert(await p.locator('#side').evaluate((el) => el.inert));
    await p.evaluate(() =>
      split.addEventListener('glassbeforeopen', (e) => e.preventDefault(), { once: true })
    );
    await p.tap('#toggle');
    assert.equal(await p.getAttribute('#toggle', 'aria-expanded'), 'false');
    await p.tap('#toggle');
    await settled();
    assert.equal(await p.getAttribute('#toggle', 'aria-expanded'), 'true');
    assert(Math.abs((await getWidth()) - 487) <= 1);
    await p.focus('#trigger');
    await p.keyboard.press('Enter');
    await opened();
    assert.equal(await active(), 'save');
    const tipState = () =>
      p.evaluate(() => ({
        w: tip.surface.frame.offsetWidth,
        tip: tip.surface.to.tip,
        theme: tip.layer.dataset.theme,
        matrices: tip.surface.frame.querySelectorAll('feColorMatrix').length,
        reflect: tip.surface.frame.querySelectorAll('feComposite[result=reflection]').length,
        outline: getComputedStyle(save).outlineStyle,
        visible: getComputedStyle(trigger).opacity,
      }));
    const start = await tipState();
    assert.equal(start.w, 240);
    assert.equal(start.tip, 12);
    assert.equal(start.matrices, 2);
    assert.equal(start.reflect, 1);
    assert.notEqual(start.outline, 'none');
    assert.equal(start.visible, '1');
    for (const theme of ['light', 'dark', 'light', 'dark']) {
      await p.evaluate((t) => paint(content, t), theme);
      const s = await tipState();
      assert.equal(s.theme, theme);
      assert.equal(s.reflect, +(theme === 'dark'));
    }
    await p.evaluate(() =>
      tip.panel.append(
        Object.assign(document.createElement('button'), { textContent: '下一项', id: 'extra' })
      )
    );
    await p.waitForFunction(() => tip.surface.to.height > 116);
    await p.evaluate(() => extra.remove());
    await p.waitForFunction(() => tip.surface.to.height === 80);
    await p.keyboard.press('Escape');
    await closed();
    assert.equal(await active(), 'trigger');
    assert.equal(await p.getAttribute('#toggle', 'aria-expanded'), 'true');
    await p.keyboard.press('Escape');
    await settled();
    assert.equal(await active(), 'toggle');
    assert.equal(await getWidth(), 812);
    await p.evaluate(() => {
      split.dir = 'rtl';
      drawer.show(true);
    });
    await p.waitForFunction(() => drawer.position > 0.3);
    const jumps = await p.evaluate(() => {
      const start = drawer.position;
      drawer.show(false);
      const reverse = drawer.position;
      drawer.show(true);
      return [start, reverse, drawer.position];
    });
    assert.equal(new Set(jumps).size, 1);
    await p.setViewportSize({ width: 605, height: 375 });
    await settled();
    const rtl = await p.evaluate(() => [
      side.getBoundingClientRect().right,
      drawer.main.offsetWidth,
      side.offsetWidth,
    ]);
    assert.deepEqual(rtl, [605, 363, 242]);
    await p.evaluate(() => {
      split.removeAttribute('dir');
      tip.open();
    });
    const error = await p.evaluate(() => {
      const s = tip.surface;
      let max = 0;
      for (const time of [23, 132, 208, 246, 331]) {
        cancelAnimationFrame(s.raf);
        s.seek(true, time);
        const from = s.frame.getBoundingClientRect();
        for (const action of ['close', 'open']) {
          tip[action]();
          cancelAnimationFrame(s.raf);
          const r = s.frame.getBoundingClientRect();
          max = Math.max(
            max,
            Math.abs(r.x - from.x),
            Math.abs(r.y - from.y),
            Math.abs(r.width - from.width)
          );
        }
      }
      s.play(true, true);
      return max;
    });
    assert(error < 0.025);
    await p.setViewportSize({ width: 195, height: 265 });
    await p.waitForFunction(() => tip.surface.frame.offsetWidth === 175);
    await p.keyboard.press('Escape');
    await closed();
    await p.setViewportSize({ width: 812, height: 375 });
    await p.click('#openDialog');
    await p.waitForFunction(() => promptBox.matches(':modal') && box.animation);
    const motion = await p.evaluate(async () => {
      const { GlassDialog } = await import('/src/liquid-glass.js');
      function measure(dialog) {
        const { host } = dialog;
        const data = [];
        const color = getComputedStyle(host, '::backdrop').backgroundColor;
        const sample = (ms) => {
          for (const a of [dialog.animation, dialog.veil]) {
            if (!a || a.effect.getTiming().duration !== 350)
              throw Error('Missing standard dialog motion on ' + host.dataset.kind);
            a.pause();
            a.currentTime = ms;
          }
          const { scale, opacity } = getComputedStyle(host);
          const backdrop = getComputedStyle(host, '::backdrop');
          if (backdrop.backgroundColor !== color || backdrop.transitionDuration !== '0s')
            throw Error('Backdrop fading twice on ' + host.dataset.kind);
          data.push([parseFloat(scale) || 1, +opacity, +backdrop.opacity]);
        };
        sample(67);
        dialog.close('first');
        sample(0);
        sample(100);
        dialog.show(openDialog);
        sample(0);
        sample(350);
        dialog.close('second');
        sample(83);
        dialog.show(openDialog);
        sample(0);
        dialog.animation.finish();
        dialog.veil.finish();
        return { data, color };
      }
      const alert = measure(box);
      const panels = [false, true].map((header) => {
        const host = document.createElement('dialog');
        if (header) host.innerHTML = '<header class="lg-sheet-header"><h2>标题</h2></header>';
        document.body.append(host);
        const panel = new GlassDialog(host, { kind: 'panel' });
        panel.show(openDialog);
        const result = measure(panel);
        panel.destroy();
        host.remove();
        return result;
      });
      return { alert, panels };
    });
    const states = motion.alert.data;
    for (const panel of motion.panels) {
      assert.deepEqual(panel.data, states);
      assert.notEqual(panel.color, motion.alert.color);
    }
    for (const row of states) assert(Math.abs(row[1] - row[2]) < 0.01, JSON.stringify(states));
    for (const i of [0, 2, 5]) assert(states[i].every((a, k) => Math.abs(a - states[i + 1][k]) < 0.005));
    assert(Math.abs(states[0][0] - 1.099) < 0.003);
    assert(Math.abs(states[5][0] - 1) < 0.005 && Math.abs(states[5][1] - 0.4) < 0.01);
    await p.waitForTimeout(140);
    assert(await p.locator('dialog').isVisible());
    await p.click('.lg-actions button');
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await p.waitForFunction(() => !promptBox.open);
    assert.equal(await p.evaluate(() => promptBox.returnValue), 'ok');
    assert.equal(await active(), 'openDialog');
    await p.tap('#openDialog');
    await p.keyboard.press('Escape');
    assert.equal(await p.evaluate(() => promptBox.open), false);
    await p.evaluate(() => {
      drawer.show(true);
      tip.open();
    });
    assert.equal(await p.evaluate(() => tip.layer.dataset.state), 'open');
    await p.evaluate(() => {
      ui.destroy();
      ui.destroy();
    });
    const cleaned = await p.evaluate(() => ({
      ok: content.isEqualNode(before),
      out: content.outerHTML,
      old: before.outerHTML,
      trace,
    }));
    assert(cleaned.ok, JSON.stringify(cleaned).slice(0, 3000));
    assert.equal(await p.locator('.lg-menu-layer').count(), 0);
    assert.deepEqual(errors, []);
    await p.close();
    console.log(
      key,
      'landscape alerts, backdrop, anchored popovers, RTL sidebar, resize, retargeting, focus and cleanup OK'
    );
  });
} finally {
  server.close();
}
