import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { mkdir } from 'node:fs/promises';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';

const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({
      viewport: { width: 800, height: 700 },
      deviceScaleFactor: 2,
      hasTouch: true,
      colorScheme: 'dark',
    });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '/test/blank.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.addStyleTag({
      content: `
 body{background:#232323;display:flex;flex-direction:column;align-items:center;gap:90px;padding:50px 0}
 #seg,#tabs,.lg-range{width:330px}
 #tabs{display:flex;align-items:stretch; height:64px;border-radius:999px}
 #tabs button{flex:1;background:transparent;border:none;color:white;font:bold 16px Arial}
 .striped:is(#tabs,#seg),.striped .lg-track,.striped .lg-track-fill{background:repeating-linear-gradient(70deg,#111 0 3px,white 3px 6px)}
 `,
    });
    await page.evaluate(async () => {
      const { GlassSwitch, GlassSlider, GlassSegment, GlassTabs } = await import('/src/liquid-glass.js');
      document.body.innerHTML = `<input type="checkbox" id="sw" aria-label="Enable">
     <input type="range" id="vol" value="50" aria-label="Volume">
     <div id="seg"><button>30 FPS</button><button>60 FPS</button></div>
     <div id="tabs"><button>Today</button><button>Games</button><button>Apps</button></div>`;
      window.lenses = {
        sw: new GlassSwitch(sw),
        vol: new GlassSlider(vol),
        seg: new GlassSegment(seg),
        tabs: new GlassTabs(tabs, { selected: 1, glass: false }),
      };
      window.changes = [];
      for (const name of ['input', 'change'])
        sw.addEventListener(name, () => changes.push([name, sw.checked]));
      const s = lenses.sw;
      window.readSwitch = () => ({
        checked: sw.checked,
        fill: +s.fill.style.opacity,
        pulse: +s.pulse.style.opacity,
        position: s.position.x,
        log: changes.slice(),
      });
    });
    const center = async (id, part = 0.5) => {
      const b = await page.locator('#' + id).boundingBox();
      return [b.x + b.width * part, b.y + b.height / 2];
    };
    const sample = () => page.evaluate(() => readSwitch());
    const settled = () => page.waitForFunction(() => !lenses.sw.raf);
    const [x, y] = await center('sw');
    const unit = (await page.locator('.lg-switch').boundingBox()).width / 64;
    assert.equal(unit, 1.375);
    const move = (dx) => page.mouse.move(x + dx * unit, y);
    await move(0);
    await page.mouse.down();
    await move(14);
    await settled();
    let s = await sample();
    assert(s.position > 0.6 && s.fill === 0 && !s.checked && !s.log.length, JSON.stringify(s));
    await page.evaluate(() => {
      window.stops = [];
      const s = lenses.sw;
      const update = () => {
        stops.push(readSwitch());
        if (s.down) requestAnimationFrame(update);
      };
      requestAnimationFrame(update);
    });
    await move(26);
    await settled();
    s = await sample();
    assert(s.fill === 1 && !s.checked && s.pulse === 0 && !s.log.length, JSON.stringify(s));
    assert(await page.evaluate(() => stops.some((s) => s.fill > 0 && s.fill < 1 && s.pulse > 0.025)));
    await move(10);
    await settled();
    s = await sample();
    assert(s.position < 0.5 && s.fill === 1 && !s.checked && !s.log.length, JSON.stringify(s));
    await move(-3);
    await settled();
    s = await sample();
    assert(s.fill === 0 && !s.log.length);
    await move(26);
    await page.mouse.up();
    await settled();
    assert.deepEqual((await sample()).log, [
      ['input', true],
      ['change', true],
    ]);
    const touch = await page.context().newCDPSession(page);
    const finger = (type, dx = 0) =>
      touch.send('Input.dispatchTouchEvent', {
        type,
        touchPoints:
          type === 'touchMove' || type === 'touchStart' ? [{ x: x + dx * unit, y, id: 33 }] : [],
      });
    await finger('touchStart');
    await finger('touchMove', -29);
    await settled();
    s = await sample();
    assert(s.fill === 0 && s.checked && s.log.length === 2);
    await finger('touchCancel');
    await settled();
    s = await sample();
    assert(s.fill === 1 && s.checked && s.log.length === 2);
    await page.evaluate(() => {
      sw.dir = 'rtl';
      lenses.sw.layout();
    });
    await move(0);
    await page.mouse.down();
    await move(28);
    await settled();
    s = await sample();
    assert(s.fill === 0 && s.checked && s.log.length === 2);
    await page.mouse.up();
    await settled();
    assert.deepEqual((await sample()).log.slice(2), [
      ['input', false],
      ['change', false],
    ]);
    // Trigger the native checkbox through the pointer, touch, a Space
    // press and a label. Record actual paints, including the arrival frame.
    await page.evaluate(() => {
      const s = lenses.sw;
      window.activations = [];
      const paint = s.paint.bind(s);
      s.paint = () => {
        paint();
        activations.push({
          time: s.time,
          x: s.position.x,
          lift: s.lift.x,
          solid: +s.solid.style.opacity,
          target: s.target,
          flight: s.travelling,
        });
      };
      const label = Object.assign(document.createElement('label'), {
        htmlFor: 'sw',
        textContent: 'Toggle',
        id: 'switchLabel',
      });
      label.style.cssText = 'position:fixed;left:4px;top:4px';
      document.body.append(label);
    });
    for (const [name, activate] of [
      ['mouse', () => page.mouse.click(x, y)],
      ['held tap', () => page.mouse.click(x, y, { delay: 178 })],
      ['touch', () => page.touchscreen.tap(x, y)],
      ['keyboard', () => page.locator('#sw').press('Space')],
      ['label', () => page.click('#switchLabel')],
      [
        'LTR',
        async () => {
          await page.evaluate(() => {
            sw.dir = 'ltr';
            lenses.sw.layout();
          });
          await page.mouse.click(x, y);
        },
      ],
    ]) {
      const before = await sample();
      const target = Number(!before.checked);
      await page.evaluate(() => {
        activations.length = 0;
      });
      await activate();
      await settled();
      const after = await sample();
      assert.deepEqual(
        after.log.slice(before.log.length),
        [
          ['input', !!target],
          ['change', !!target],
        ],
        name
      );
      const paints = await page.evaluate(() => activations.slice());
      const moving = paints.filter((f) => f.flight && f.x > 0.01 && f.x < 0.99);
      const arrival = paints.findIndex(
        (f) => !f.flight && f.x === target && f.solid === 0 && f.lift === 1
      );
      assert(
        moving.some((f) => f.solid < 0.051),
        name + ' missing transparent flight ' + JSON.stringify(paints)
      );
      // The opaque core can still be fading out while the lens starts
      // moving. Once the lift finishes it must stay clear until arrival.
      const clear = moving.findIndex((f) => f.solid < 0.051);
      assert(
        moving.slice(clear).every((f) => f.solid < 0.051),
        name + ' faded during travel'
      );
      assert(
        arrival > 0 && paints.slice(arrival + 1).some((f) => f.x === target && f.solid > 0.5),
        name + ' collapsed before arrival'
      );
      assert(
        paints.slice(0, arrival).every((f) => f.flight || f.target !== target || f.lift >= 0.95),
        name + ' early collapse'
      );
      const closing = paints.slice(arrival + 1).find((f) => f.solid > 0);
      assert(closing.time - paints[arrival].time >= 99, name + ' missing pause at the destination');
      assert.equal(paints.at(-1).solid, 1);
      assert.equal(after.position, target);
    }
    await page.mouse.click(x, y);
    await page.waitForFunction(() => lenses.sw.travelling && lenses.sw.position.x > 0.03);
    await page.mouse.click(x, y);
    await settled();
    assert.equal((await sample()).position, 0, 'a second tap should retarget the in-flight spring');
    await page.evaluate(() => {
      document.querySelector('#switchLabel').remove();
      sw.dir = 'rtl';
      lenses.sw.layout();
    });
    const countBeforeReduce = (await sample()).log.length;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('#sw').press('Space');
    s = await sample();
    assert(
      s.fill === 1 &&
        s.checked &&
        s.pulse === 0 &&
        s.log.length === countBeforeReduce + 2 &&
        s.position === 1
    );
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const results = {};
    for (const [id, part, dx] of [
      ['sw', 0.5, 26 * unit],
      ['vol', 0.5, 136],
      ['seg', 0.25, 156],
      ['tabs', 0.5, 107],
    ]) {
      const [x0, y0] = await center(id, part);
      await page.evaluate((id) => {
        const c = lenses[id];
        (c.shell || c.host).classList.add('striped');
        window.lens = c.thumb || c.lens;
        window.current = c;
        window.strains = [];
      }, id);
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      await page.waitForFunction(() => !current.frame && !current.raf);
      await page.evaluate(() => {
        window.sampling = true;
        const onFrame = () => {
          if (!sampling) return;
          const box = lens.getBoundingClientRect();
          strains.push([current.droplet.strain, box.width, box.height]);
          requestAnimationFrame(onFrame);
        };
        requestAnimationFrame(onFrame);
      });
      await page.mouse.move(x0 + dx, y0);
      await page
        .waitForFunction(
          () =>
            strains.some(([e]) => e > 0.018) &&
            strains.some(([e]) => e < -0.018) &&
            strains.some(([e]) => Math.abs(e) > (current === lenses.sw ? 0.031 : 0.05))
        )
        .catch(async (error) => {
          console.error(
            id,
            await page.evaluate(() => [
              Math.min(...strains.map((s) => s[0])),
              Math.max(...strains.map((s) => s[0])),
              current.position.x,
            ])
          );
          throw error;
        });
      await page.evaluate(() => {
        window.sampling = false;
      });
      await page.waitForFunction(() => !current.frame && !current.raf);
      const state = await page.evaluate(() => {
        const b = lens.getBoundingClientRect();
        return {
          clip: { x: b.x - 3, y: b.y - 3, width: b.width + 6, height: b.height + 6 },
          min: Math.min(...strains.map((s) => s[1])),
          max: Math.max(...strains.map((s) => s[1])),
          strain: current.droplet.strain,
          peak: Math.max(...strains.map(([value]) => Math.abs(value))),
        };
      });
      assert.equal(state.strain, 0);
      assert(state.peak <= (id === 'sw' ? 0.075 : 0.1221), id + ' excessive recoil ' + state.peak);
      assert(state.max - state.min > state.clip.width * 0.04);
      const shot = async (suffix) =>
        PNG.sync.read(
          await page.screenshot({
            clip: state.clip,
            path: '.test-output/' + key + '-dispersion-' + id + suffix + '.png',
          })
        );
      const dispersed = await shot('');
      await page.evaluate(() => {
        const offsets = lens.querySelectorAll('feDisplacementMap');
        if (offsets.length !== 3) throw Error('missing colour channels');
        const vectors = lens.querySelectorAll('feImage');
        for (const node of vectors) node.setAttribute('href', vectors[1].getAttribute('href'));
      });
      await page.waitForTimeout(120);
      const neutral = await shot('-neutral');
      const residual = (img, i) =>
        Math.max(img[i], img[i + 1], img[i + 2]) - Math.min(img[i], img[i + 1], img[i + 2]);
      let changed = 0;
      for (let i = 0; i < dispersed.data.length; i += 4)
        if (residual(dispersed.data, i) > residual(neutral.data, i) + 24) changed++;
      results[id] = { min: state.min, max: state.max, peak: state.peak, fringe: changed };
      console.log(key, id, results[id]);
      assert(changed > 16, id + ' missing spectral separation');
      await page.mouse.up();
      await page.waitForFunction(() => !current.raf && !current.frame);
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(key, 'switch latch, commit, cancellation, recoil and dispersion OK');
  });
} finally {
  server.close();
}
