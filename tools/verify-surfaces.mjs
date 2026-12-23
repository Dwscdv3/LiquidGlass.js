import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
const { url, server } = await serve();
try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({
      viewport: { width: 668, height: 760 },
      hasTouch: true,
      colorScheme: 'dark',
    });
    p.setDefaultTimeout(6600);
    const errors = [];
    p.on('pageerror', (err) => errors.push(err.message));
    await p.goto(url + '/test/blank.html');
    await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await p.addStyleTag({
      content: `body{margin:0;background:black}
     #raw{position:absolute;top:30px;left:26px;width:153px;height:62px;border-radius:24px}
     #group{position:absolute;display:flex;left:75px;top:164px;gap:10px;width:114px;height:52px}
     #group button{width:52px;height:52px;border:0;padding:0;background:none;color:white;border-radius:50%}
     #show{position:absolute;top:82px;right:64px;width:44px;padding:0}
     #pop{position:absolute;top:280px;right:146px;width:50px;padding:0}
     #panel{height:184px}
     #dialog{height:260px}
     #dialog p{margin:80px 0 10px}
   `,
    });
    await p.evaluate(async () => {
      const { GlassMenu, GlassDialog, GlassGroup, LiquidGlass } = await import('/src/liquid-glass.js');
      document.body.innerHTML = `<main class="lg-ui">
       <div id="raw"><span data-glass-content style="transform:translateY(2px)">text</span></div>
       <div id="group"><button><span data-glass-content>A</span></button><button><span data-glass-content>B</span></button></div>
       <button id="show" class="lg-button">…</button><div hidden id="commands"><button>One</button><hr><button>Two</button><button>Three</button></div>
       <button id="pop" class="lg-button">P</button><div hidden id="panel"><input id="field"><button data-lg-dismiss>Done</button></div>
       <dialog id="dialog"><h2>Glass</h2><p>Native fields</p><form method="dialog"><input id="entry"><button value="ok">Save</button></form></dialog>
       </main>`;
      window.rawLabel = raw.firstElementChild;
      window.g = new LiquidGlass(raw, { interactive: true });
      window.clicks = 0;
      group.addEventListener('click', (e) => {
        if (e.target.closest('button')) clicks++;
      });
      window.pair = new GlassGroup(group, { spacing: 20 });
      window.m = new GlassMenu(show, commands, { align: 'end' });
      window.bubble = new GlassMenu(pop, panel, {
        mode: 'popover',
        width: 290,
        highlightRadius: 62,
        dragHighlightRadius: 104,
      });
      window.dlg = new GlassDialog(dialog, { kind: 'alert' });
      await document.fonts.ready;
    });
    const xy = async (sel) => {
      const b = await p.locator(sel).boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2];
    };
    const press = async (x, y) => {
      await p.mouse.move(x, y);
      await p.mouse.down();
    };
    const off = () => p.waitForFunction(() => !document.querySelector('[data-lg-spot]'));
    const cdp = await p.context().newCDPSession(p);
    const verticalPull = async (glass, x, y) => {
      const touch = (type, dy) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: dy == null ? [] : [{ id: 3, x, y: y + dy }],
        });
      const center = async () => {
        const rect = await glass.boundingBox();
        return rect.y + rect.height / 2;
      };
      const start = await center();
      await touch('touchStart', 0);
      for (const dy of [12, 27, 46]) await touch('touchMove', dy);
      await p.waitForTimeout(330);
      assert((await center()) > start + 0.45, 'A non-scrolling panel must retain vertical touch drags');
      await touch('touchCancel');
      await off();
      await p.waitForFunction(
        (el) => !el.getAnimations().some((a) => a.playState === 'paused'),
        await glass.elementHandle()
      );
      assert(Math.abs((await center()) - start) < 0.15);
    };
    const radius = async (n) =>
      p.waitForFunction(
        (n) =>
          document
            .querySelector('[data-lg-spot]')
            ?.style.getPropertyValue('--lg-spot-mask')
            .startsWith('radial-gradient(circle ' + n + '.00px'),
        n
      );
    await press(152, 67);
    await p.mouse.move(290, 78);
    await p.waitForFunction(() => g.face?.[4] > 8);
    assert(
      await p.evaluate(() => {
        const ink = new DOMMatrix(getComputedStyle(rawLabel).transform);
        return (
          getComputedStyle(rawLabel).display === 'inline-block' &&
          Math.abs(g.face[0] / g.face[3] - ink.a / ink.d) < 0.002
        );
      })
    );
    await p.mouse.up();
    await p.waitForFunction(() => !g.face);
    await press(132, 190);
    await p.waitForFunction(() => pair.faces.size === 1);
    await p.mouse.move(165, 247);
    await p.waitForFunction(() => [...pair.faces.values()][0]?.[5] > 5);
    await p.mouse.up();
    await p.waitForFunction(() => !pair.faces.size);
    await press(132, 165);
    await p.waitForTimeout(140);
    assert.deepEqual(await p.evaluate(() => [pair.faces.size, clicks]), [0, 0]);
    await p.mouse.up();
    for (const w of [668, 486]) {
      await p.setViewportSize({ width: w, height: 760 });
      await p.click('#show');
      await p.waitForFunction(() => m.layer.dataset.state === 'open');
      const b = await p.locator('#commands').boundingBox();
      // Use the empty band below the separator at both component densities.
      const y = b.y + Math.round(b.height * 0.405);
      const samples = async () => {
        const clip = { x: Math.round(b.x), y: Math.round(y - 4), width: 250, height: 6 };
        const im = PNG.sync.read(await p.screenshot({ clip }));
        return [48, 100, 135, 180, 211].map((x) => im.data[4 * (im.width * 4 + x)]);
      };
      const rest = await samples();
      await press(b.x + 48, y);
      await radius(80);
      await p.waitForTimeout(275);
      // A stationary hold only lights the material. Movement inside the
      // empty band must stretch the entire glass from the contact point.
      assert.deepEqual(await p.locator('#commands').boundingBox(), b);
      const pressLight = await samples();
      await p.mouse.move(b.x + 211, y);
      await radius(128);
      await p.waitForFunction(() => m.surface.drag?.x > 0.8);
      const stretched = await p.locator('#commands').boundingBox();
      assert(stretched.width > b.width + 3 && stretched.height < b.height - 2);
      assert(stretched.x + stretched.width / 2 > b.x + b.width / 2 + 1);
      const pulled = await samples();
      console.log(key, 'spot', w, rest, pressLight, pulled);
      assert(pressLight[0] > rest[0] + 14 && pressLight[0] > pressLight[4] + 10);
      assert(pulled[4] > pulled[0] + 2 && pulled[4] < pressLight[0] - 3);
      await p.mouse.up();
      await off();
      await p.waitForFunction(() => !m.surface.drag);
      assert.deepEqual(await p.locator('#commands').boundingBox(), b);
      assert.equal(await p.getAttribute('#show', 'aria-expanded'), 'true');
      await p.mouse.click(17, 410);
      await p.waitForFunction(() => !m.visible);
    }
    await p.click('#pop');
    await p.waitForFunction(() => bubble.layer.dataset.state === 'open');
    const v = p.locator('.lg-menu-layer:popover-open .lg-morph-frame');
    const box = await v.boundingBox();
    await press(box.x + 112, box.y + 118);
    await radius(62);
    await p.mouse.move(box.x + 199, box.y + 147);
    await radius(104);
    const expanded = await v.boundingBox();
    assert(expanded.width > box.width + 1 && expanded.width < box.width * 1.1);
    await p.mouse.up();
    await off();
    await verticalPull(v, box.x + 112, box.y + 118);
    await p.fill('#field', 'text');
    assert.equal(await p.inputValue('#field'), 'text');
    await p.click('#panel button');
    await p.waitForFunction(() => !bubble.visible);
    const dialog = p.locator('#dialog');
    await p.evaluate(() => dlg.show(show));
    await p.waitForTimeout(610);
    const b = await dialog.boundingBox();
    await verticalPull(dialog, b.x + 58, b.y + 85);
    await press(b.x + 58, b.y + 85);
    await radius(80);
    await p.waitForTimeout(300);
    const lit = await dialog.boundingBox();
    assert(lit.width > b.width + 1 && lit.width < b.width * 1.055);
    await p.mouse.move(2, 20, { steps: 3 });
    await radius(128);
    await p.mouse.up();
    await off();
    assert(await dialog.isVisible(), 'An inside-to-outside release dismissed the dialog');
    await p.click('#entry');
    assert.equal(await p.locator('[data-lg-spot]').count(), 0);
    await p.fill('#entry', 'test');
    await p.click('#dialog button');
    await p.waitForFunction(() => !dialog.open);
    assert.equal(await p.evaluate(() => dialog.returnValue), 'ok');
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await p.evaluate(() => dlg.show(show));
    const stable = await dialog.boundingBox();
    await press(stable.x + 80, stable.y + 87);
    await radius(80);
    await p.mouse.move(stable.x + 160, stable.y + 144);
    await radius(128);
    assert.deepEqual(await dialog.boundingBox(), stable);
    await p.mouse.up();
    await off();
    await p.mouse.click(10, 20);
    await p.waitForFunction(() => !dialog.open);
    await p.evaluate(() => {
      for (const el of [g, pair, m, bubble, dlg]) el.destroy();
    });
    assert(
      await p.evaluate(
        () =>
          rawLabel.style.transform === 'translateY(2px)' &&
          !rawLabel.style.display &&
          !document.querySelector('[data-lg-spot],[data-liquid-glass]')
      )
    );
    assert.deepEqual(errors, []);
    console.log(
      key,
      'glass content, fusion gap, local light, sheets, forms, outside presses, reduced motion and disposal OK'
    );
    await p.close();
  });
} finally {
  server.close();
}
