import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({ viewport: { width: 950, height: 800 }, colorScheme: 'dark' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '/test/blank.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.addStyleTag({
      content: `
      body{margin:0;padding:46px;display:grid;gap:32px 50px;grid-template-columns:400px 330px;align-items:center;background:#11131b;color:white}
      #plain{width:390px;height:60px;border-radius:40px}
      #sides{display:flex;gap:6px}
      #sides button{width:94px;height:60px;color:white;position:relative;z-index:1;border-radius:99px;border:none;background:none}
      input{caret-color:transparent!important}
    `,
    });
    // Fix the phase of the 16 ms frame clock. The release samples
    // otherwise vary by up to a frame with the speed of page setup.
    const start = Date.UTC(2026, 11, 21);
    await page.clock.install({ time: new Date(start) });
    await page.clock.pauseAt(new Date(start + 2048));
    await page.evaluate(async () => {
      const { enhance, GlassGroup, glassFor } = await import('/src/liquid-glass.js');
      document.body.className = 'lg-ui';
      document.body.setAttribute('data-theme', 'dark');
      document.body.innerHTML = `
        <button id="wide" data-lg="button">Contact light</button>
        <button data-lg="button" data-lg-icon id="dot">+</button>
        <input type="search" aria-label="Search" data-lg="search">
        <div id="sides"><button id="group">Left</button><button>Right</button></div>
        <div id="plain" data-lg="glass"></div>
        <input type="checkbox" data-lg="switch">
        <input type="range" data-lg="slider">
        <section data-lg="segment"><button>One</button><button>Two</button></section>
        <section data-lg="tabs" class="lg-tabs"><button>A</button><button>B</button></section>
        <input type="number" value="1" data-lg="stepper">
        <button class="lg-action" data-primary>Save</button><input class="lg-text" placeholder="Field">
        <button data-lg="button" id="disabled" disabled>Disabled</button>`;
      window.ui = enhance();
      window.sideGroup = new GlassGroup(document.querySelector('#sides'));
      window.hasWash = (selector) => {
        const host = document.querySelector(selector);
        const backing = glassFor(host)?.glow;
        const layer = backing || host.querySelector(':scope > [data-glass-light]');
        if (!layer || !Number(layer.style.opacity)) return false;
        const style = getComputedStyle(layer);
        return (backing ? style.backgroundImage : style.maskImage).includes('linear-gradient(');
      };
      window.report = (selector) => {
        const host = document.querySelector(selector);
        const rail = host.querySelector(':scope > .lg-track') || host;
        const lamp = host.querySelector(':scope > [data-glass-light]');
        const pulse = rail.dataset.lgPulse;
        const css = pulse ? rail.style.getPropertyValue('--lg-spot-mask') : lamp?.style.maskImage;
        const scale = lamp && lamp.style.transform ? new DOMMatrix(lamp.style.transform).a : 1;
        const r = Number(css?.match(/([.\d]+)px/)?.[1] ?? 0) * scale;
        if (pulse) {
          const style = getComputedStyle(rail, pulse === 'rail' ? '::after' : null);
          const alpha = Number(css.match(/\/ ([.\d]+)/)?.[1] ?? 1);
          return { r, alpha, visible: style.backgroundImage !== 'none', pulse };
        }
        return {
          r,
          alpha: Number(lamp?.style.opacity ?? 0),
          visible: !!lamp && getComputedStyle(lamp).opacity !== '0',
        };
      };
      window.changes = 0;
      document.querySelector('input[type=checkbox]').addEventListener('change', () => changes++);
    });
    const step = async (ms) => page.clock.runFor(ms);
    await step(320);
    const sample = async (selector) => page.evaluate((s) => report(s), selector);
    const press = async (selector, fraction = 0.18) => {
      const r = await page.locator(selector).first().boundingBox();
      await page.mouse.move(r.x + r.width * fraction, r.y + r.height / 2);
      await page.mouse.down();
    };
    const wash = (selector) => page.evaluate((s) => hasWash(s), selector);
    // Sample unobstructed glass 160px from the pointer. A growing CSS radius
    // alone can still produce a stationary-looking fade in the composite.
    const search = await page.locator('.lg-search').boundingBox();
    const outerLight = async () => {
      const clip = {
        x: Math.round(search.x + search.width * 0.18) + 157,
        y: Math.round(search.y + search.height / 2) - 2,
        width: 7,
        height: 5,
      };
      const { data } = PNG.sync.read(await page.screenshot({ clip }));
      let total = 0;
      for (let i = 1; i < data.length; i += 4) total += data[i];
      return Math.round(total / (data.length / 4));
    };
    const data = {};
    for (const selector of [
      '#wide',
      '#dot',
      '.lg-search',
      '#group',
      '#plain',
      '.lg-switch',
      '.lg-range',
      '.lg-tabs',
      '.lg-stepper',
      '.lg-action',
      '.lg-text',
    ]) {
      await press(selector);
      await step(320);
      const held = await sample(selector);
      const edge = selector === '.lg-search' ? await outerLight() : null;
      const direct = ['#wide', '#dot', '.lg-search', '#group'].includes(selector);
      assert.equal(await wash(selector), direct, selector + ' held backing');
      if (selector === '#group') assert.equal(await wash('#sides button:last-of-type'), false);
      await page.mouse.up();
      await step(80);
      const early = await sample(selector);
      if (edge !== null) {
        const release = await outerLight();
        assert(release >= edge + 3, selector + ' outer light ' + edge + ' -> ' + release);
        console.log(key, 'search at 160px, held and 80ms after release', edge, release);
      }
      await step(64);
      const mid = await sample(selector);
      await step(48);
      const late = await sample(selector);
      assert.equal(await wash(selector), false, selector + ' backing outlasted its release');
      await step(128);
      const end = await sample(selector);
      const samples = (data[selector] = { held, early, mid, late, end });
      assert(Math.abs(held.r - (direct ? 180 : 90)) < 0.4, selector + ' held radius');
      // Compare the two gradients at half brightness, allowing one frame of jitter.
      const halfLight = (r) => r * (held.pulse ? 1.09 * Math.sqrt(2 * Math.LN2) : 0.4625);
      for (const [sample, ms] of [
        [early, 80],
        [mid, 144],
        [late, 192],
      ]) {
        const travel = halfLight(sample.r - held.r);
        const expected = { 80: 57, 144: 90, 192: 109 }[ms];
        assert(Math.abs(travel - expected) < 12, selector + JSON.stringify(samples));
      }
      if (selector === '.lg-search' || selector === '.lg-text') {
        const { width } = await page.locator(selector).boundingBox();
        const far = width * (1 - 0.18) - 10;
        assert(
          halfLight(early.r) < halfLight(late.r) && halfLight(late.r) < far,
          selector + JSON.stringify(samples)
        );
      }
      if (
        !(
          held.visible &&
          held.r > 89 &&
          early.r > held.r + 1 &&
          early.alpha < held.alpha * 0.68 &&
          early.alpha > held.alpha * 0.4 &&
          mid.r > early.r &&
          mid.visible &&
          mid.alpha < early.alpha &&
          late.r > mid.r &&
          late.visible &&
          late.alpha > 0 &&
          late.alpha < mid.alpha &&
          !end.visible &&
          !end.alpha
        )
      )
        errors.push(selector + ' ' + JSON.stringify(samples));
      await step(500);
    }
    assert.equal(await page.evaluate(() => changes), 1);
    // Release in the same frame, then interrupt a live wide ripple.
    for (const sel of ['#wide', '.lg-action', '.lg-switch']) {
      await press(sel);
      await page.mouse.up();
      await step(144);
      const wave = await sample(sel);
      assert.equal(await wash(sel), false, sel + ' flashed on tap');
      assert(
        wave.visible && wave.r > 100 && wave.alpha > 0 && wave.alpha < data[sel].mid.alpha * 0.86,
        sel + JSON.stringify(wave)
      );
      await press(sel, 0.7);
      await step(224);
      const again = await sample(sel);
      assert(Math.abs(again.r - data[sel].held.r) < 0.4, sel + JSON.stringify(again));
      await page.mouse.up();
      await step(992);
    }
    await page.locator('.lg-action').focus();
    await page.keyboard.press('Space');
    await step(160);
    assert((await sample('.lg-action')).visible);
    await step(520);
    await press('#disabled');
    await step(144);
    await page.mouse.up();
    assert(!(await sample('#disabled')).visible);
    await press('.lg-range');
    await step(160);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    assert(!(await sample('.lg-range')).visible);
    await page.mouse.up();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(70);
    for (const selector of ['#wide', '.lg-action', '.lg-switch']) {
      await press(selector);
      await step(100);
      await page.mouse.up();
      await step(40);
      assert(!(await sample(selector)).visible, selector + ' ran release under reduced motion');
    }
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    // Segments have a refractive thumb but no light-sensitive plate.
    const noSegmentLight = async () => {
      assert(!(await sample('.lg-segment')).visible);
      assert.equal(
        await page
          .locator('.lg-segment:is([data-lg-pulse],[data-lg-spot]), .lg-segment [data-glass-light]')
          .count(),
        0
      );
    };
    await press('.lg-segment');
    await step(128);
    await noSegmentLight();
    await page.mouse.up();
    await step(48);
    await noSegmentLight();
    await page.locator('.lg-segment button').first().focus();
    await page.keyboard.down('Space');
    await step(128);
    await noSegmentLight();
    await page.keyboard.up('Space');
    await step(48);
    await noSegmentLight();
    await press('.lg-tabs');
    await step(128);
    await page.mouse.up();
    await step(48);
    await page.evaluate(() => {
      ui.destroy();
      sideGroup.destroy();
    });
    await step(544);
    assert.equal(
      await page
        .locator('[data-lg-spot],[data-lg-pulse],[data-glass-light],[style*="--lg-spot"]')
        .count(),
      0
    );
    await writeFile('.test-output/' + key + '-ripple.json', JSON.stringify(data, null, 2));
    await page.close();
    assert.deepEqual(errors, []);
    console.log(key, 'release radius, tail, re-press, keyboard, cancellation and teardown OK');
  });
} finally {
  server.close();
}
