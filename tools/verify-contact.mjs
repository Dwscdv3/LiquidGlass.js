import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { PNG } from 'pngjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const { url, server } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({
      viewport: { width: 412, height: 760 },
      deviceScaleFactor: 2,
      hasTouch: true,
    });
    const cdp = await p.context().newCDPSession(p),
      errors = [];
    p.setDefaultTimeout(4500);
    p.on('pageerror', (e) => errors.push(e.message));
    try {
      await p.goto(url + '/test/blank.html');
      await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
      await p.addStyleTag({
        content: `body{margin:0;min-height:1600px;background:repeating-linear-gradient(107deg,#29216c 0 8px,#f7c0ac 8px 16px)}
   #tap,#launch{position:absolute;width:88px;height:88px;left:162px;top:206px;border:0;background:transparent;border-radius:999px}
   #launch{top:420px;height:54px}button:focus{outline:none}`,
      });
      await p.evaluate(async () => {
        const { enhance } = await import('/src/liquid-glass.js');
        document.body.innerHTML = `<main class="lg-ui"><button data-lg="button" id="tap" aria-label="按住"></button>
      <button id="launch" data-lg="menu" data-lg-target="options">更多</button><div id="options" hidden><button>雨</button><button id="sun" data-value="sun">晴</button><button>风</button></div></main>`;
        window.log = [];
        const ui = (window.ui = enhance(document.body, {
          button: { refraction: 23, bezel: 16, blur: 0, saturation: 1 },
          menu: { side: 'top' },
        }));
        window.g = ui.get(document.querySelector('#tap')).glass;
        for (const type of ['pointerdown', 'pointercancel', 'pointerup', 'click'])
          g.host.addEventListener(type, () => log.push(type));
        document
          .querySelector('#launch')
          .addEventListener('glassaction', (e) => log.push(e.detail.value));
      });
      const touch = (type, x, y) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: x == null ? [] : [{ id: 22, x, y, radiusX: 3, radiusY: 3 }],
        });
      const report = {};
      const state = () =>
        p.evaluate(() => {
          const { a, b, c, d, e, f } = new DOMMatrix(g.root.style.transform || undefined);
          return {
            matrix: [a, b, c, d, e, f],
            opacity: +g.feedback.light.style.opacity,
            scrollY,
            log: [...log],
          };
        });
      const stripe = async (name, displacementOnly = false) => {
        const capture = async () =>
          PNG.sync.read(await p.screenshot({ clip: { x: 112, y: 154, width: 188, height: 192 } }));
        if (displacementOnly) {
          // Wait for the actual pose, including the spring tail. Two
          // screenshots at a fixed wall-clock delay may straddle a draw.
          await p.evaluate(async () => {
            let last,
              frames = 0;
            for (let i = 0; i < 120; i++) {
              await new Promise(requestAnimationFrame);
              const pose = JSON.stringify([g.face, g.refractionGain]);
              frames = pose === last ? frames + 1 : 0;
              if (frames >= 3) return;
              last = pose;
            }
            throw Error('The refraction probe did not settle');
          });
        }
        const natural = await capture();
        const before = await p.evaluate((isolate) => {
          if (isolate) {
            // Leave the calibrated gain intact. Only neutralise the
            // displacement primitives between the paired images.
            const offsets = Array.from(g.root.querySelectorAll('feDisplacementMap'));
            const scales = offsets.map((el) => el.getAttribute('scale'));
            if (!scales.some((x) => Number(x) > 0)) throw Error('No active displacement');
            for (const node of offsets) node.setAttribute('scale', '0');
            return scales;
          }
          const el = g.backdrop.pane;
          const before = el.style.backdropFilter;
          el.style.backdropFilter = 'none';
          return before;
        }, displacementOnly);
        await p.waitForTimeout(60);
        const flat = await capture();
        await p.evaluate((saved) => {
          if (Array.isArray(saved))
            g.root.querySelectorAll('feDisplacementMap').forEach((el, i) => {
              if (el.getAttribute('scale') !== '0') throw Error('Displacement changed during capture');
              el.setAttribute('scale', saved[i]);
            });
          else g.backdrop.pane.style.backdropFilter = saved;
        }, before);
        let changed = 0;
        for (let i = 0; i < flat.data.length; i += 4)
          if (Math.abs(flat.data[i] - natural.data[i]) > 60) changed++;
        report[name] = { ...(await state()), changed };
        assert.ok(changed > 1900, name + ' lost refraction ' + changed);
      };
      const tap = p.locator('#tap'),
        bounds = await tap.boundingBox();
      await p.waitForTimeout(200);
      await p.mouse.move(207, 250);
      assert.equal((await state()).opacity, 0);
      await stripe('rest');
      await touch('touchStart', 206, 250);
      await p.waitForFunction(() => g.face?.[0] === 1.25);
      await stripe('pressed');
      for (const [name, x, y] of [
        ['up', 206, 105],
        ['down', 206, 400],
        ['left', 43, 250],
        ['right', 348, 250],
        ['diagonal', 305, 128],
      ]) {
        await touch('touchMove', x, y);
        await p.waitForTimeout(305);
        assert.deepEqual(await tap.boundingBox(), bounds);
        const { matrix: m, opacity, scrollY, log } = await state();
        assert.ok(
          opacity > 0 && !scrollY && !log.includes('pointercancel'),
          name + ' gesture interrupted ' + JSON.stringify(await state())
        );
        if (x !== 206) assert.ok(Math.sign(x - 206) * m[4] > 3.8 && Math.abs(m[4]) < 19);
        if (y !== 250) assert.ok(Math.sign(y - 250) * m[5] > 4.2 && Math.abs(m[5]) < 19);
        assert.deepEqual(m.slice(1, 3), [0, 0], name + ' stays axis-aligned');
        if (x === 206 || y === 250) {
          const rear =
            x === 206
              ? Math.abs(m[5]) - ((m[3] - 1) * bounds.height) / 2
              : Math.abs(m[4]) - ((m[0] - 1) * bounds.width) / 2;
          assert(rear > -1 && rear < 0.65, name + ' trailing edge ' + rear);
        }
        await stripe(name);
      }
      await touch('touchCancel');
      await p.waitForFunction(() => !g.face);
      await stripe('cancelled');
      assert.deepEqual(report.cancelled.matrix, [1, 0, 0, 1, 0, 0]);
      assert.equal(report.cancelled.opacity, 0);
      assert.equal(report.cancelled.changed, report.rest.changed);

      // The dark lens shades its reflection in the displacement filter.
      // Compare only the sampling position while keeping all lighting on.
      const oldTheme = await p.evaluate(() => {
        const old = g.options.theme;
        g.set({ theme: 'dark' });
        if (!g.root.querySelector('feColorMatrix[in="refracted"]')) throw Error('missing dark lens');
        return old;
      });
      await p.waitForTimeout(190);
      await stripe('darkRest', true);
      await touch('touchStart', 206, 250);
      await touch('touchMove', 305, 128);
      await p.waitForFunction(() => g.face?.[4] > 4 && g.face?.[5] < -5);
      await p.waitForTimeout(340);
      await stripe('darkDiagonal', true);
      assert.deepEqual(report.darkDiagonal.matrix.slice(1, 3), [0, 0]);
      assert.deepEqual(await tap.boundingBox(), bounds);
      await touch('touchEnd');
      await p.waitForFunction(() => !g.face);
      await stripe('darkReleased', true);
      assert.equal(report.darkReleased.changed, report.darkRest.changed);
      await p.evaluate((theme) => {
        g.set({ theme });
        log.length = 0;
      }, oldTheme);
      await touch('touchStart', 206, 250);
      await touch('touchEnd');
      await p.waitForFunction(() => log.includes('click'));
      await p.waitForFunction(() => !g.face);
      await touch('touchStart', 206, 447);
      await p.waitForSelector('.lg-menu-layer[data-state=open]');
      const sun = await p.locator('#sun').boundingBox();
      await touch('touchMove', sun.x + sun.width / 2, sun.y + sun.height / 2);
      await p.waitForSelector('#sun[data-lg-tracked]');
      await touch('touchEnd');
      await p.waitForFunction(() => log.includes('sun'));
      await p.waitForSelector('.lg-menu-layer:popover-open', { state: 'hidden' });
      // An ordinary swipe outside the enhanced controls must still scroll.
      await touch('touchStart', 25, 618);
      for (let i = 0; i < 6; i++) await touch('touchMove', 25, 585 - 29 * i);
      await touch('touchEnd');
      await p.waitForFunction(() => scrollY > 60);
      assert.deepEqual(errors, []);
      console.log(
        key,
        'touch displacement, menu hand-off, cancel and native scroll OK',
        Object.fromEntries(Object.entries(report).map(([k, v]) => [k, v.changed]))
      );
      await writeFile('.test-output/' + key + '-contact.json', JSON.stringify(report, null, 2));
    } finally {
      await p.close();
    }
  });
} finally {
  server.close();
}
