import assert from 'node:assert/strict';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { PNG } from 'pngjs';
const { server, url } = await serve();
try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({ viewport: { width: 680, height: 565 }, reducedMotion: 'reduce' });
    p.setDefaultTimeout(3800);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    try {
      await p.goto(url + '/test/blank.html');
      const contacts = await p.evaluate(async () => {
        const { enhance } = await import('/src/liquid-glass.js');
        const results = [];
        for (const end of ['up', 'cancel', 'destroy', 'replace', 'empty', 'authored', 'edited']) {
          const host = document.createElement('section');
          host.innerHTML = '<button data-lg-open="dialog">确认</button>';
          const button = host.firstElementChild;
          if (end === 'empty') button.setAttribute('style', '');
          if (end === 'authored') button.setAttribute('style', 'color: red;');
          const before = button.cloneNode(true);
          document.body.append(host);
          const ui = enhance(host);
          const send = (type) =>
            button.dispatchEvent(
              new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1 })
            );
          send('pointerdown');
          // Reduced motion paints on the first frame. Reading the style
          // attribute here would flush CSSOM and mask the cleanup bug.
          await new Promise(requestAnimationFrame);
          if (!button.style.getPropertyValue('--lg-spot-mask')) throw Error('Missing contact light');
          if (end === 'edited') {
            button.style.color = 'red';
            before.style.color = 'red';
          }
          if (end === 'replace') send('pointerdown');
          if (end === 'up' || end === 'cancel') send('pointer' + end);
          ui.destroy();
          if (!button.isEqualNode(before)) results.push([end, button.outerHTML, before.outerHTML]);
          host.remove();
        }
        return results;
      });
      assert.deepEqual(contacts, []);
      const rollback = await p.evaluate(async () => {
        const { GlassButton, glassFor } = await import('/src/liquid-glass.js');
        const el = document.createElement('button');
        el.style.cssText = 'width:173px;height:59px';
        el.textContent = 'Retry';
        const label = el.firstChild;
        document.body.append(el);
        const before = el.cloneNode(true);
        const canvas = HTMLCanvasElement.prototype;
        const original = canvas.getContext;
        let signal, failure;
        canvas.getContext = function (type, ...args) {
          if (type !== '2d') return original.call(this, type, ...args);
          signal = glassFor(el)?.events.signal;
          return null;
        };
        try {
          new GlassButton(el);
        } catch (error) {
          failure = error.message;
        } finally {
          canvas.getContext = original;
        }
        const result = {
          failure,
          released: signal?.aborted && !glassFor(el),
          restored: el.isEqualNode(before) && el.firstChild === label,
        };
        const retry = new GlassButton(el);
        retry.destroy();
        el.remove();
        return result;
      });
      assert.deepEqual(rollback, {
        failure: 'Cannot create a 2D canvas for the glass maps',
        released: true,
        restored: true,
      });
      await p.evaluate(async () => {
        const { enhance, setTheme, controlFor } = await import('/src/liquid-glass.js');
        window.setTheme = setTheme;
        window.get = controlFor;
        const shell = (window.shell = document.createElement('article'));
        document.body.append(shell);
        shell.dataset.lgTheme = 'dark';
        const root = (window.part = shell.attachShadow({ mode: 'open' }));
        root.innerHTML = `<link rel="stylesheet" href="/src/liquid-glass.css">
       <style>
        :host{display:block;}
        #list{position:relative;display:block;height:506px;overflow:auto;background:repeating-linear-gradient(107deg,#29216c 0 8px,#f7c0ac 8px 16px)}
        #mark{position:absolute;left:80px;top:70px;width:158px;height:77px;border-radius:35px}
        #toggle{position:absolute;left:349px;top:140px;width:90px;height:50px}
       </style><section id="list" class="lg-ui">
         <button data-lg="button" id="mark">玻璃</button>
         <button data-lg="menu" data-lg-target="panel" id="toggle">菜单</button>
         <div id="panel" hidden>
           <button id="top">收藏</button>
           <button id="more" data-lg-submenu="sets">移动到</button>
           <div id="sets" hidden><button data-lg-back id="back">返回</button><button id="last">归档</button></div>
         </div>
         <div id="left"></div><div id="right"></div>
       </section>`;
        await new Promise((resolve) => {
          const link = root.querySelector('link');
          if (link.sheet) resolve();
          else link.onload = resolve;
        });
        window.list = root.querySelector('#list');
        window.original = list.cloneNode(true);
        window.control = enhance(root, {
          observe: true,
          button: { refraction: 20, blur: 0, saturation: 1 },
        });
        window.mark = root.getElementById('mark');
        window.focused = () => root.activeElement?.id;
        window.g = get(mark).glass;
        window.sample = g.backdrop.pane.style.backdropFilter;
      });
      await p.waitForTimeout(240);
      assert.equal(await p.evaluate(() => g.state.theme), 'dark');
      // Confirm the SVG URL resolves inside this tree scope, not just in the parser.
      const capture = async () =>
        PNG.sync.read(await p.screenshot({ clip: { x: 80, y: 78, width: 172, height: 90 } }));
      const bent = await capture();
      await p.evaluate(() => (g.backdrop.pane.style.backdropFilter = 'none'));
      await p.waitForTimeout(60);
      const plain = await capture();
      let changed = 0;
      for (let i = 0; i < plain.data.length; i += 4)
        if (Math.abs(bent.data[i] - plain.data[i]) > 48) changed++;
      assert.ok(changed > 760, 'Shadow DOM refraction is absent: ' + changed);
      await p.evaluate(() => {
        g.backdrop.pane.style.backdropFilter = sample;
        list.dataset.lgTheme = 'light';
      });
      await p.waitForFunction(() => g.state.theme === 'light');
      await p.evaluate(() => {
        list.removeAttribute('data-lg-theme');
      });
      await p.waitForFunction(() => g.state.theme === 'dark');
      await p.locator('#toggle').focus();
      await p.keyboard.press('ArrowDown');
      await p.waitForFunction(() => focused() === 'top');
      await p.keyboard.press('ArrowDown');
      assert.equal(await p.evaluate(() => focused()), 'more');
      await p.keyboard.press('ArrowRight');
      assert.equal(await p.evaluate(() => focused()), 'back');
      await p.keyboard.press('Escape');
      assert.equal(await p.evaluate(() => focused()), 'more');
      await p.keyboard.press('Escape');
      assert.equal(await p.evaluate(() => focused()), 'toggle');
      const result = await p.evaluate(async () => {
        const tick = () => new Promise(requestAnimationFrame);
        const left = part.getElementById('left'),
          right = part.getElementById('right');
        left.innerHTML =
          '<div><input type="checkbox" data-lg="switch"><button data-lg="button">新建</button></div>';
        const form = left.firstElementChild,
          button = form.querySelector('button'),
          input = form.querySelector('input');
        const model = form.cloneNode(true);
        await tick();
        const first = get(button),
          toggle = get(input);
        if (!first || !toggle || form.querySelectorAll('[data-liquid-glass]').length !== 1)
          return 'mount';
        // This page has no light-DOM stylesheet. The shadow-only sheet
        // must size controls on its own, while honoring outside overrides.
        if (toggle.shell.getBoundingClientRect().width !== 88 || toggle.distance !== 30.25)
          return 'shadow size';
        document.body.style.setProperty('--lg-scale', '1.25');
        await tick();
        await tick();
        if (toggle.shell.getBoundingClientRect().width !== 80 || toggle.distance !== 27.5)
          return 'ancestor scale';
        document.body.style.removeProperty('--lg-scale');
        await tick();
        await tick();
        right.append(form);
        await tick();
        if (get(button) !== first || get(input) !== toggle) return 'move';
        control.unmount(form);
        await tick();
        if (!first.dead || !toggle.dead || get(input) || !form.isEqualNode(model))
          return 'release ' + form.outerHTML;
        control.scan(form);
        const mounted = get(button);
        form.remove();
        await tick();
        if (!mounted.dead || get(button) || !form.isEqualNode(model)) return 'remove ' + form.outerHTML;
        const broken = document.createElement('div');
        broken.innerHTML = '<button data-lg="button">编辑</button><div data-lg="not-a-control"></div>';
        let reported = false;
        broken.addEventListener('glasserror', (e) => {
          reported = /Unknown component/.test(e.detail.error.message);
        });
        right.append(broken);
        await tick();
        if (!reported || get(broken.firstChild) || broken.querySelector('[data-liquid-glass]'))
          return 'transaction';
        broken.remove();
        if (control.get(mark).dead) return 'prior instance';
        control.destroy();
        control.destroy();
        await tick();
        if (!list.isEqualNode(original))
          return list.outerHTML.slice(0, 930) + ' vs ' + original.outerHTML.slice(0, 930);
        if (get(mark) || part.querySelector('[data-liquid-glass],.lg-menu-layer')) return 'leak';
        return true;
      });
      assert.equal(result, true);
      assert.deepEqual(errors, []);
      console.log(
        key,
        'Shadow DOM refraction',
        changed,
        'pixels, scoped theme and menus, mutation, ownership, rollback OK'
      );
    } finally {
      await p.close();
    }
  });
} finally {
  server.close();
}
