import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';

const { server, url } = await serve();
try {
  await mkdir('.test-output', { recursive: true });
  await browsers(async (browser, key) => {
    const page = await browser.newPage({ viewport: { width: 860, height: 650 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '/test/blank.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.addStyleTag({
      content: `
    body {margin:0;color:#112;padding:50px;background:repeating-linear-gradient(60deg,#9fd 4px,#bcf 16px)}
    nav {display:flex;gap:14px;align-items:center;flex-wrap:wrap;width:max-content;--lg-fusion-fill:#fff3}
    button {display:grid;width:60px;height:60px;place-items:center;border:0;box-sizing:border-box;padding:0;background:none;border-radius:50%;font:20px/1.3 system-ui}
    button[hidden] {display:none}
    #row {width:260px}
    #column {position:absolute;left:420px;top:50px;flex-direction:column;gap:5px}
    #range {margin-top:100px}
    #range .lg-control{position:relative}
    `,
    });
    await page.clock.install();
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1800)));
    await page.evaluate(async () => {
      const { GlassButton, GlassGroup, GlassSwitch, GlassSlider, GlassSegment } = await import(
        '/src/liquid-glass.js'
      );
      document.body.innerHTML = `<nav id="row"><button id="a">1</button><span><button id="b">2</button></span><button id="c">3</button><button id="d">4</button></nav>
      <nav id="column"><button>5</button><button>6</button></nav>
      <section id="range"><input type="checkbox"><input type="range"><div id="segments"><button>A</button><button>B</button></div></section>`;
      const row = document.querySelector('#row');
      const column = document.querySelector('#column');
      const baseline = document.body.cloneNode(true);
      const main = GlassGroup.connect(row, { contactOnly: true, spacing: 9 });
      const buttons = [...document.querySelectorAll('nav button')].map(
        (el) => new GlassButton(el, { styled: false })
      );
      const side = GlassGroup.connect(column, { spacing: 11, selector: 'button' });
      const field = [
        new GlassSwitch(document.querySelector('#range input')),
        new GlassSlider(document.querySelector('input[type=range]')),
        new GlassSegment(document.querySelector('#segments')),
      ];
      let clicks = 0;
      column.addEventListener('click', (e) => {
        if (e.target.closest('button')) ++clicks;
      });
      window.report = () => ({
        ids: main.items.map((el) => el.id),
        live: [...row.querySelectorAll('[data-lg-joined]')].map((el) => el.id),
        top: [...row.querySelectorAll('button')].map((el) => getComputedStyle(el).zIndex),
        held: [...row.querySelectorAll('button')].map((el) => el.dataset.lgLifted ?? ''),
        row: row.querySelectorAll('[data-glass-fusion]').length,
        column: column.querySelectorAll('[data-lg-joined]').length,
        clicks,
      });
      window.setSpacing = (s) => (column.style.gap = s === 5 ? '' : s + 'px');
      window.replace = () => {
        const next = document.createElement('button');
        next.id = 'e';
        next.textContent = '7';
        row.querySelector('#b').after(next);
        buttons.push(new GlassButton(next, { styled: false }));
        return () => {
          buttons.pop().destroy();
          next.remove();
        };
      };
      window.cleanup = () => {
        main.destroy();
        main.destroy();
        side.destroy();
        for (const instance of [...buttons, ...field]) instance.destroy();
        return baseline.isEqualNode(document.body) ? null : document.body.innerHTML.slice(0, 650);
      };
    });
    const point = async (sel) => {
      const b = await page.locator(sel).first().boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2];
    };
    const step = async (ms = 128) => {
      await page.clock.runFor(ms);
      return page.evaluate(() => report());
    };
    const hold = async (sel) => {
      await page.mouse.move(...(await point(sel)));
      await page.mouse.down();
      return step();
    };
    const release = async (ms = 960) => {
      await page.mouse.up();
      return step(ms);
    };
    const initial = await step();
    assert.deepEqual(initial.ids, ['a', 'b', 'c', 'd']);
    assert.deepEqual(initial.live, []);
    assert.equal(initial.column, 2);
    const pressed = await hold('#b');
    assert.deepEqual(pressed.live, ['a', 'b', 'c']);
    assert.equal(pressed.row, 1);
    assert(pressed.held[1] === 'held' && +pressed.top[1] > +pressed.top[2]);
    await page.mouse.move(201, 86);
    const drag = await step(280);
    assert.deepEqual(drag.live, ['b', 'c']);
    await page.screenshot({
      caret: 'initial',
      path: '.test-output/' + key + '-linked-drag.png',
      clip: { x: 15, y: 10, width: 590, height: 225 },
    });
    const release1 = await release(16);
    assert.equal(release1.held[1], 'return');
    const quick = await hold('#c');
    assert(quick.held[2] === 'held' && +quick.top[2] > +quick.top[1]);
    assert.deepEqual(await release(), initial);
    // Hit the material between controls. Do not synthesize an action.
    const a = await point('#column button:first-child');
    await page.mouse.move(a[0], a[1] + 32);
    await page.mouse.down();
    await step(160);
    assert.equal(await page.locator('#column [data-lg-lifted=held]').count(), 1);
    assert.equal((await release()).clicks, 0);
    await page.evaluate(() => setSpacing(20));
    assert.equal((await step()).column, 0);
    await page.evaluate(() => setSpacing(5));
    assert.equal((await step()).column, 2);
    await page.evaluate(() => {
      window.undoNew = window.replace();
    });
    assert.deepEqual((await step()).ids, ['a', 'b', 'e', 'c', 'd']);
    await page.evaluate(() => undoNew());
    await page.evaluate(() => {
      document.querySelector('#a').hidden = true;
      document.querySelector('#row').dir = 'rtl';
    });
    const rtl = await hold('#b');
    assert.deepEqual(rtl.live, ['b', 'c']);
    await release();
    await page.evaluate(() => {
      document.querySelector('#a').hidden = false;
      document.querySelector('#row').removeAttribute('dir');
    });
    const checkContrast = async (forcedColors, count) => {
      await page.emulateMedia({ forcedColors });
      // Media events run on the browser compositor's clock. Our oscillator
      // uses the paused test clock, so wait for the actual change.
      for (let attempt = 0; attempt < 30; attempt++) {
        if ((await step(16)).column === count) return;
        await page.waitForTimeout(35);
      }
      assert.equal((await step()).column, count);
    };
    await checkContrast('active', 0);
    await checkContrast('none', 2);
    for (const sel of ['.lg-switch', '.lg-range', '#segments']) {
      await hold(sel);
      assert.equal(await page.locator(sel).getAttribute('data-lg-lifted'), 'held');
      await release(32);
      assert.equal(await page.locator(sel).getAttribute('data-lg-lifted'), 'return');
      await step(1536);
      assert.equal(await page.locator(sel).getAttribute('data-lg-lifted'), null);
    }
    await hold('#b');
    assert.equal(await page.evaluate(() => cleanup()), null);
    await page.mouse.up();
    await step();
    await page.evaluate(async () => {
      const { enhance, controlFor } = await import('/src/liquid-glass.js');
      document.body.innerHTML = `<nav id="dynamic" class="lg-ui lg-toolbar" data-lg="group" data-lg-tint><button data-lg="button" data-lg-icon>1</button><button data-lg="button" data-lg-icon>2</button></nav>`;
      const nav = document.querySelector('nav');
      const initial = nav.cloneNode(true);
      let clicks = 0;
      const button = nav.querySelector('button');
      button.addEventListener('click', () => clicks++);
      const ui = enhance(nav, { observe: true });
      ui.scan();
      window.checkGroup = () => [
        controlFor(nav).items.length,
        nav.querySelectorAll('[data-liquid-glass]').length,
        nav.querySelectorAll('[data-lg-joined]').length,
        clicks,
      ];
      window.undoGroup = () => {
        ui.destroy();
        return initial.isEqualNode(nav) && nav.querySelector('button') === button && !controlFor(nav);
      };
    });
    await step();
    assert.deepEqual(await page.evaluate(() => checkGroup()), [2, 2, 0, 0]);
    await hold('#dynamic button');
    assert.deepEqual(await page.evaluate(() => checkGroup()), [2, 2, 2, 0]);
    await release();
    assert.deepEqual(await page.evaluate(() => checkGroup()), [2, 2, 0, 1]);
    assert(await page.evaluate(() => undoGroup()));
    assert.deepEqual(errors, []);
    console.log(
      key,
      'joined surfaces, wrapping, vertical, RTL, bridge, rapid contacts, droplets and removal OK'
    );
    await page.close();
  });
} finally {
  server.close();
}
