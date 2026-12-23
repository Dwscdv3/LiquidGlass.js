import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { difference } from './rgb-difference.mjs';
import { PNG } from 'pngjs';
await mkdir('.test-output', { recursive: true });
const { server, url } = await serve();
const frames = 8,
  W = 278,
  H = 54;
const variants = ['native', 'reference-clip', 'lit', 'svg-mask', 'svg'];
async function run(browser, key, dpr) {
  const page = await browser.newPage({
    viewport: { width: W, height: H * variants.length },
    deviceScaleFactor: dpr,
  });
  await page.goto(url + '/test/blank.html');
  await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
  await page.addStyleTag({
    content: `body{margin:0;background:#000}
 section{height:${H}px;display:grid;place-items:center}
 span{display:flex;align-items:center;justify-content:center;position:relative;font:500 20px/1.25 var(--lg-system-font);color:rgb(0 120 255)}
 svg{width:24px;height:24px}
 `,
  });
  await page.evaluate(async (variants) => {
    const { mountInk } = await import('/src/contact-light.js');
    const { white8x, white16x } = await import('/src/white.js');
    const caption = '编辑菜单  Aa  选项';
    const icon =
      '<svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m13 2.5-9 8.5 9 8.5M4.5 11h15"/></svg>';
    for (const name of variants) {
      const section = document.createElement('section');
      section.innerHTML =
        '<span class="' + name + '">' + (name.startsWith('svg') ? icon : caption) + '</span>';
      document.body.append(section);
    }
    await document.fonts.ready;
    const nodes = [...document.querySelectorAll('section>span')];
    for (const el of nodes) {
      const kind = el.className;
      if (kind === 'lit' || kind === 'svg-mask') {
        mountInk(el, true);
        el.style.setProperty('--lg-ink-lit', 'rgb(0 120 255)');
        el.style.setProperty('--lg-ink-floor', 'white');
      }
      // The previous method clips each of the five layers independently.
      if (kind === 'reference-clip') {
        const style = el.style;
        style.backgroundImage =
          'linear-gradient(currentColor,currentColor),linear-gradient(white,white),url("' +
          white8x +
          '"),url("' +
          white16x +
          '"),linear-gradient(white,white)';
        style.backgroundSize = 'cover';
        style.backgroundBlendMode = 'multiply,normal,multiply,normal,normal';
        style.backgroundClip = 'text';
        style.webkitTextFillColor = 'transparent';
      }
    }
    window.pose = (j) => {
      for (const el of nodes)
        el.style.transform =
          'matrix(' +
          (1.25 + 0.01 * j) +
          ',0,0,' +
          (1.011 + 0.004 * j) +
          ',' +
          j / 8 +
          ',' +
          j / 8 +
          ')';
    };
  }, variants);
  const shots = [];
  for (let j = 0; j < frames; j++) {
    await page.evaluate((j) => pose(j), j);
    const img = await page.screenshot(j ? {} : { path: '.test-output/' + key + '-ink-' + dpr + '.png' });
    shots.push(PNG.sync.read(img).data);
  }
  await page.close();
  return shots;
}
try {
  await browsers(async (browser, key) => {
    const result = {};
    const aa = await run(browser, key, 1),
      ref = await run(browser, key, 4);
    for (const [row, name] of variants.entries()) {
      let red = 0,
        peak = 0,
        blue = 0,
        err = 0,
        truth = 0,
        area = 0;
      for (let k = 0; k < frames; k++) {
        const base = aa[k],
          hq = ref[k];
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++) {
            const i = ((row * H + y) * W + x) * 4;
            let target = 0;
            for (let u = 0; u < 4; u++)
              for (let v = 0; v < 4; v++) {
                const q = name.startsWith('svg') ? variants.indexOf('svg') : 0;
                target += hq[(((q * H + y) * 4 + u) * W * 4 + x * 4 + v) * 4 + 2] / 16;
              }
            red += base[i];
            peak = Math.max(peak, base[i]);
            blue += base[i + 2];
            err += Math.abs(target - base[i + 2]);
            truth += target;
            if (base[i + 2] > 5) area++;
          }
      }
      result[name] = {
        red,
        peak,
        blue,
        area,
        err: Math.round((1000 * err) / truth) / 10,
        coverage: Math.round((1000 * blue) / truth) / 10,
      };
    }
    console.log(key, '1x CJK ink, eight phases', JSON.stringify(result));
    await writeFile('.test-output/' + key + '-ink.json', JSON.stringify(result, null, 2) + '\n');
    assert(result.lit.peak <= 1 && result.lit.red < result['reference-clip'].red * 0.01);
    assert(result.lit.err < result['reference-clip'].err * 0.72 && result.lit.err < result.native.err);
    assert(result.lit.coverage > 88 && result.lit.coverage < 110);
    assert(Math.abs(result['svg-mask'].coverage - result.svg.coverage) < 4);
    await gradients(browser, key);
    await gestures(browser, key);
    for (const dpr of [1, 3]) await symbols(browser, key, dpr);
  });
} finally {
  server.close();
}
// Raster bounds include the round caps and the deliberate optical
// offset of the chevron. Also exercise automatic glyph cleanup.
async function symbols(browser, key, dpr) {
  const p = await browser.newPage({
    viewport: { width: 340, height: 371 },
    deviceScaleFactor: dpr,
    colorScheme: 'dark',
  });
  try {
    await p.goto(url + '/test/blank.html');
    await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
    const boxes = await p.evaluate(async () => {
      const { enhance } = await import('/src/liquid-glass.js');
      const { mountInk } = await import('/src/contact-light.js');
      document.body.className = 'lg-ui';
      document.body.dataset.lgTheme = 'dark';
      document.body.style.cssText = 'margin:0;padding:9px 0;background:#151619;color:white';
      for (const scale of [1, 1.25, 1.375, 1.5]) {
        const row = document.createElement('div');
        row.style.cssText =
          'display:flex;justify-content:space-evenly;align-items:center;height:88px;--lg-scale:' + scale;
        for (const icon of ['back', 'close', 'done', 'forward']) {
          const button = document.createElement('button');
          button.dataset.lg = 'button';
          button.dataset.lgIcon = icon;
          button.setAttribute('aria-label', icon);
          if (icon === 'done') button.dataset.primary = '';
          row.append(button);
        }
        document.body.append(row);
      }
      document.body.insertAdjacentHTML(
        'beforeend',
        '<button hidden id="own" data-lg="button" data-lg-icon="done">OK</button>'
      );
      window.ui = enhance();
      window.checkMask = () => {
        const undo = [...document.querySelectorAll('svg.lg-symbol')].map((svg) =>
          mountInk(svg.parentElement, false, true, true)
        );
        const count = undo.filter((f) => f.plane?.style.maskImage.includes('svg+xml')).length;
        undo.forEach((f) => f());
        return count;
      };
      return [...document.querySelectorAll('div > button')].map((b) => {
        const r = b.getBoundingClientRect();
        return [b.dataset.lgIcon, r.x + r.width / 2, r.y + r.height / 2, r.width];
      });
    });
    await p.evaluate(() => document.fonts.ready);
    assert.equal(boxes.length, 16);
    assert.equal(await p.locator('#own svg.lg-symbol').count(), 0);
    const { width, data } = PNG.sync.read(
      await p.screenshot({ path: '.test-output/' + key + '-toolbar-marks-' + dpr + '.png' })
    );
    const measurements = [];
    for (const [icon, x, y, w] of boxes) {
      const cx = x * dpr,
        cy = y * dpr,
        size = w * dpr;
      const xs = [],
        ys = [];
      for (let j = Math.floor(cy - size * 0.26); j <= cy + size * 0.26; j++) {
        for (let i = Math.floor(cx - size * 0.26); i <= cx + size * 0.26; i++) {
          if (data[(width * j + i) * 4] > 144) {
            xs.push(i);
            ys.push(j);
          }
        }
      }
      const left = Math.min(...xs),
        right = Math.max(...xs),
        top = Math.min(...ys),
        bottom = Math.max(...ys);
      const [rw, rh, dx] =
        icon === 'done'
          ? [0.42, 0.42, 0]
          : icon === 'close'
            ? [0.39, 0.39, 0]
            : [0.205, 0.356, icon === 'back' ? -0.026 : 0.026];
      const measured = [
        right - left + 1,
        bottom - top + 1,
        (left + right + 1) / 2 - cx,
        (top + bottom + 1) / 2 - cy,
      ];
      const target = [rw * size, rh * size, dx * size, icon === 'done' ? 0.008 * size : 0];
      measurements.push(measured.slice(0, 2).join('x'));
      assert(
        measured.every((v, i) => Math.abs(v - target[i]) < 1.55),
        JSON.stringify({ icon, dpr, w, measured, target })
      );
    }
    console.log(key, dpr + 'x toolbar marks', measurements.join(' '));
    assert.equal(await p.evaluate(() => checkMask()), 16);
    await p.evaluate(() => ui.destroy());
    assert.equal(await p.locator('svg.lg-symbol').count(), 0);
    assert.equal(await p.locator('#own').textContent(), 'OK');
  } finally {
    await p.close();
  }
}
// Compare the whole radial profile. Small glyphs sample too few points
// to catch a colour error close to the edge of the light field.
async function gradients(browser, key) {
  const p = await browser.newPage({ viewport: { width: 320, height: 140 } });
  try {
    await p.goto(url + '/test/blank.html');
    await p.evaluate(async () => {
      const { pressLamp, localPosition } = await import('/src/contact-light.js');
      document.body.style.cssText = 'margin:0;background:#576171';
      const label = document.createElement('div');
      label.textContent = 'Menu';
      label.style.cssText = 'font:16px/20px sans-serif;position:relative';
      document.body.append(label);
      const lamp = pressLamp(document.createElement('span'), label);
      const field = { r: 320, cx: 0, cy: 10, zoomX: 1, zoomY: 1 };
      const samples = [];
      const colors = [
        '#000',
        '#18191c',
        '#fff',
        '#007aff',
        '#0063d9',
        '#f00',
        '#0f0',
        '#00f',
        '#0ff',
        '#f0f',
        '#ff0',
        '#00fffc66',
        'transparent',
        'color(display-p3 0 1 0)',
      ];
      for (const color of colors) {
        label.style.color = color;
        for (const signal of [0.1, 0.3, 0.45, 0.7, 1]) {
          lamp.paint('standard', signal, 1, false, field);
          const actual = getComputedStyle(label).getPropertyValue('--lg-ink-color');
          const pos = localPosition(field, label.querySelector('[data-lg-glyph]'));
          const center = 'color-mix(in srgb,white ' + signal * 100 + '%,currentColor)';
          const reference = 'radial-gradient(' + pos + ',' + center + ',currentColor 100%)';
          const row = document.createElement('div');
          row.style.cssText = 'height:2px;color:' + color;
          row.style.backgroundImage = actual;
          if (!row.style.backgroundImage) throw Error('Invalid ink gradient');
          row.dataset.reference = reference;
          samples.push(row);
          if (actual.includes('in oklab') === color.startsWith('color('))
            throw Error('Wrong gradient interpolation for ' + color);
        }
      }
      label.style.color = '#007aff';
      for (const [profile, hdr] of [
        ['accent', false],
        ['standard', true],
        ['accent', true],
      ]) {
        lamp.paint(profile, 0.5, 1, hdr, field);
        const gradient = label.style.getPropertyValue('--lg-ink-color');
        if (!gradient.startsWith('radial-gradient(') || gradient.includes('in oklab'))
          throw Error('Expected original gradient for ' + profile + ' HDR=' + hdr);
      }
      lamp.disable();
      document.body.replaceChildren(...samples);
      if (document.body.offsetHeight !== innerHeight) throw Error('Ink rows do not fill the frame');
    });
    const shot = async (suffix) =>
      PNG.sync.read(
        await p.screenshot({ path: '.test-output/' + key + '-ink-gradient-' + suffix + '.png' })
      ).data;
    const actual = await shot('actual');
    await p.evaluate(() => {
      for (const row of document.body.children) row.style.backgroundImage = row.dataset.reference;
    });
    const diff = difference(actual, await shot('reference'));
    console.log(key, 'ink profiles', diff);
    assert(diff.p99 <= 3 && diff.max <= 5, JSON.stringify(diff));
  } finally {
    await p.close();
  }
}
async function gestures(browser, key) {
  const page = await browser.newPage({
    viewport: { width: 800, height: 415 },
    deviceScaleFactor: 1,
    colorScheme: 'dark',
  });
  page.setDefaultTimeout(5500);
  const issues = [];
  page.on('pageerror', (e) => issues.push(e.message));
  try {
    await page.goto(url + '/test/blank.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.addStyleTag({
      content: `
       body{margin:0;display:grid;place-content:center;gap:48px;background:#060606;height:100vh}
       #wide,#blue{height:52px;width:408px;box-sizing:border-box;cursor:pointer;padding:0;border:0;border-radius:32px;color:#999;background:transparent;font:500 19px/1.3 var(--lg-system-font)}
       #blue{height:44px;color:#0088ff;width:196px;--lg-scale:1;font-size:18px}
    `,
    });
    await page.evaluate(async () => {
      const { GlassButton } = await import('/src/liquid-glass.js');
      document.body.innerHTML =
        '<button id="wide">同一行的文字　只有照到光的地方才变亮</button><button id="blue">编辑菜单 · 更多选项</button>';
      window.initial = document.body.innerHTML;
      window.controls = [
        new GlassButton(wide, { styled: false, theme: 'dark' }),
        new GlassButton(blue, { styled: false, theme: 'dark', pressStyle: 'accent' }),
      ];
      await document.fonts.ready;
      window.measure = (index) => {
        const g = controls[index].glass;
        const el = g.feedback.light;
        const vals = el.style.maskImage.match(/[\d.]+px/g)?.map(parseFloat);
        const m = new DOMMatrix(el.style.transform || undefined);
        return {
          radius: vals && [vals[0] * m.a, vals[1] * m.d],
          ink: !!g.host.querySelector('[data-lg-glyph]'),
          opacity: Number(el.style.opacity),
          a: m.a,
          d: m.d,
        };
      };
    });
    const settle = async (index) =>
      page.waitForFunction((i) => {
        // A spring crosses its rest size with nonzero velocity. A matrix
        // serialized to six significant digits can read 1 on that frame.
        const { host, root } = controls[i].glass;
        const light = measure(i);
        return (
          !host.hasAttribute('data-lg-lifted') &&
          !root.style.transform &&
          !light.ink &&
          light.opacity === 0 &&
          light.a === 1
        );
      }, index);
    for (const [i, selector, k] of [
      [0, '#wide', 1.375],
      [1, '#blue', 1],
    ]) {
      const control = page.locator(selector);
      const b = await control.boundingBox();
      const x = b.x + 26,
        y = b.y + b.height / 2;
      const clip = {
        x: Math.floor(b.x - 40),
        y: Math.floor(b.y - 16),
        width: b.width + 80,
        height: b.height + 32,
      };
      const radius = async (expected) => {
        const r = await page.evaluate((i) => measure(i), i);
        assert(
          r.ink && r.radius && r.radius.every((n) => Math.abs(n - expected) < 0.15),
          JSON.stringify({ r, expected })
        );
        return r;
      };
      const image = async (stage) =>
        PNG.sync.read(
          await page.screenshot({
            clip,
            timeout: 18000, // Encoding and file I/O are outside the gesture timing budget.
            path: '.test-output/' + key + '-ink-' + i + '-' + stage + '.png',
          })
        );
      // Chromium can dither the blurred outer shadow by a single code
      // even on consecutive idle frames. Isolate that one layer and still
      // require exact recovery of every pixel of the glass, rim and text.
      const stable = async (stage) => {
        await page.waitForTimeout(220);
        const shadow = await control
          .locator('[data-liquid-glass]')
          .evaluate((el) => getComputedStyle(el).boxShadow);
        assert.notEqual(shadow, 'none');
        const scene = await image(stage);
        const isolate = await page.addStyleTag({
          content: selector + ' > [data-liquid-glass]{box-shadow:none!important}',
        });
        try {
          const face = await image(stage + '-face');
          await page.waitForTimeout(265);
          const next = await image(stage + '-repeat');
          assert.equal(Buffer.compare(face.data, next.data), 0, selector + ' unstable at ' + stage);
          return { scene, face, shadow };
        } finally {
          await isolate.evaluate((style) => style.remove());
        }
      };
      await page.mouse.move(x, y);
      await page.evaluate(() => document.fonts.ready);
      const idle = await stable('idle');
      await page.mouse.down();
      await page.waitForTimeout(i === 1 ? 1530 : 490);
      const pressed = await radius(3 * Math.floor(44 * k));
      await image('pressed');
      // Compare the foreground with identical geometry but neutral light.
      // Test the real AVIF carrier even on an SDR test runner.
      if (i === 1)
        await page.evaluate(() => {
          const g = controls[1].glass;
          g.state.hdr = true;
          g.state.light = 'avif';
          g.feedback.paint();
        });
      const isolate = await page.addStyleTag({
        content: '[data-glass-light],[data-liquid-glass]{visibility:hidden!important}',
      });
      const lit = await image('light');
      const neutral = await page.addStyleTag({
        content:
          '[data-glass-content]{--lg-ink-color:linear-gradient(currentColor,currentColor)!important;--lg-ink-field:linear-gradient(white,white)!important}',
      });
      const ref = await image('control');
      const diff = (lo, hi) => {
        let energy = 0,
          samples = 0,
          peak = 0;
        for (let y = 0; y < ref.height; y++)
          for (let x = lo; x < hi; x++) {
            const p = (y * ref.width + x) * 4;
            if (ref.data[p + 2] > 24) samples++;
            for (let n = 0; n < 3; n++) {
              const d = Math.abs(lit.data[p + n] - ref.data[p + n]);
              energy += d;
              peak = Math.max(peak, d);
            }
          }
        return { energy, samples, peak };
      };
      const near = diff(10, 90),
        far = diff(Math.ceil(x - clip.x + pressed.radius[0]) + 2, ref.width - 10);
      console.log(key, selector, 'contact', JSON.stringify({ near, far, pressed }));
      assert(near.samples > 60 && near.energy > 150);
      assert(far.samples > 150 && far.peak <= 1);
      await neutral.evaluate((el) => el.remove());
      await isolate.evaluate((el) => el.remove());
      if (i === 1)
        await page.evaluate(async () => {
          const g = controls[1].glass;
          await g.syncLight();
          g.feedback.paint();
        });
      await page.mouse.move(x + 44 * k - 2, y);
      await page.waitForTimeout(310);
      await radius(3 * Math.floor(44 * k));
      // Neither a long hold nor small drift diffuses. Cross diagonally,
      // then return in a single contact. Only the next down can refocus.
      await page.mouse.move(x + 32 * k, y + 32 * k);
      await page.waitForTimeout(260);
      await radius(6 * Math.floor(44 * k));
      await page.mouse.move(x, y);
      await page.waitForTimeout(410);
      const diffuse = await radius(6 * Math.floor(44 * k));
      assert(Math.abs(diffuse.opacity / pressed.opacity - 0.59) < 0.03);
      await image('returned');
      await page.mouse.up();
      await settle(i);
      await page.mouse.down();
      await page.waitForTimeout(300);
      await radius(3 * Math.floor(44 * k));
      await page.mouse.up();
      await settle(i);
      const done = await stable('end');
      assert.equal(done.shadow, idle.shadow);
      assert.equal(Buffer.compare(idle.face.data, done.face.data), 0, selector + ' failed to recover');
      let shadowSamples = 0;
      for (let n = 0; n < idle.scene.data.length; n++) {
        const a = idle.scene.data[n],
          b = done.scene.data[n];
        const face = idle.face.data[n];
        if (face !== a) shadowSamples++;
        if (a === b) continue;
        // The only permitted change is one step of the black shadow.
        // Both the unshadowed pixel above and the shadow style must match.
        assert(
          n % 4 !== 3 && Math.abs(a - b) === 1 && Math.max(a, b) <= face,
          selector + ' changed at channel ' + n + ': ' + [a, b, face]
        );
      }
      assert(shadowSamples > 100, selector + ' lost its outer shadow');
    }
    // Screen coordinates in a scaled author subtree differ from the
    // dimensions used by the CSS gradient, transforms and glyph texture.
    for (const [sx, sy] of [
      [0.75, 0.75],
      [1.2, 0.9],
    ]) {
      await page.evaluate(
        ([x, y]) => {
          document.body.style.transform = 'scale(' + x + ',' + y + ')';
        },
        [sx, sy]
      );
      const b = await page.locator('#blue').boundingBox();
      const x = b.x + 26 * sx,
        y = b.y + 20 * sy;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.waitForFunction(() => measure(1).ink && Math.abs(measure(1).a - 1 - 16 / 196) < 0.0001);
      const checkProjection = async (x, r) => {
        const q = await page.evaluate(() => {
          const g = controls[1].glass;
          const light = g.feedback.light;
          const plane = g.host.querySelector('[data-lg-glyph]');
          function project(n, gradient) {
            const [rx, ry, l, t] = gradient.match(/-?[\d.]+px/g).map(parseFloat);
            const b = n.getBoundingClientRect(),
              style = getComputedStyle(n);
            const kx = b.width / parseFloat(style.width),
              ky = b.height / parseFloat(style.height);
            return [rx * kx, ry * ky, b.left + l * kx, b.top + t * ky];
          }
          return [
            project(light, light.style.maskImage),
            project(plane, getComputedStyle(plane).getPropertyValue('--lg-ink-color')),
          ];
        });
        const target = [r * sx, r * sy, x, y];
        for (const plane of q)
          assert(
            plane.every((v, j) => Math.abs(v - target[j]) < 0.15),
            JSON.stringify({ target, q })
          );
      };
      await checkProjection(x, 132);
      await page.mouse.move(x + 45 * sx, y);
      await page.waitForTimeout(370);
      await checkProjection(x + 45 * sx, 264);
      await page.mouse.up();
      await settle(1);
    }
    await page.evaluate(() => document.body.style.removeProperty('transform'));
    // The blue pulse and its first frame follow the design size.
    // Exercise a 196pt label at desktop scale and one just past the cap.
    for (const [u, width, accent] of [
      [1, 196, true],
      [1.375, 196, true],
      [1.375, 202, false],
    ]) {
      const style = await page.addStyleTag({
        content: '#blue{--lg-scale:' + u + ';width:' + width * u + 'px;height:' + 44 * u + 'px}',
      });
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      );
      const b = await page.locator('#blue').boundingBox();
      await page.mouse.move(b.x + 24 * u, b.y + b.height / 2);
      await page.evaluate(() => {
        window.firstInk = null;
        blue.addEventListener(
          'pointerdown',
          () => {
            window.firstInk = !!blue.querySelector('[data-lg-glyph]');
          },
          { once: true }
        );
      });
      await page.mouse.down();
      if (accent)
        assert.equal(await page.evaluate(() => firstInk), false, 'premature standard white glyph');
      await page.waitForFunction(
        (w) => measure(1).ink && Math.abs(measure(1).a - 1 - 16 / w) < 0.0001,
        width
      );
      const mode = await page.evaluate(() => {
        const color = blue
          .querySelector('[data-glass-content]')
          .style.getPropertyValue('--lg-ink-color');
        const crest = blue.querySelector('[data-glass-crest]');
        return [!!crest && crest.style.display !== 'none', color.includes('color-mix')];
      });
      assert.deepEqual(mode, [true, !accent]);
      await page.mouse.up();
      await settle(1);
      await style.evaluate((n) => n.remove());
    }
    assert.equal(
      await page.evaluate(() => {
        for (const c of controls) c.destroy();
        return initial === document.body.innerHTML;
      }),
      true
    );
    const mutations = await page.evaluate(async () => {
      const { mountInk } = await import('/src/contact-light.js');
      const node = document.createElement('span');
      node.style.cssText = 'display:inline-block;color:white;font:500 19px/1.3 system-ui';
      document.body.append(node);
      const seen = [];
      for (const kind of [
        'plain',
        'replace',
        'append',
        'multicolour',
        'simple',
        'svg-child',
        'nested',
        'nested-change',
        'nested-colour',
        'nested-mixed',
      ]) {
        if (kind === 'multicolour') {
          node.innerHTML =
            '<svg viewBox="0 0 20 20" width="20" height="20"><path d="M0 0H10V20H0Z" fill="red"/><path d="M10 0H20V20H10Z" fill="blue"/></svg>';
        } else if (kind === 'simple' || kind === 'svg-child') {
          node.innerHTML =
            '<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><circle cx="10" cy="10" r="8"/></svg>';
        } else if (kind.startsWith('nested')) {
          node.innerHTML = '<span style="font:600 18px/1.2 Consolas">Nested</span>';
          if (kind === 'nested-colour') node.firstChild.style.color = 'orange';
          if (kind === 'nested-mixed') node.append(' extra');
        } else node.textContent = 'Morning';
        const before = node.getAttribute('style');
        const child = node.querySelector('span');
        const childStyle = child?.getAttribute('style');
        const undo = mountInk(node, false, true);
        const valid = !!undo.plane;
        node.style.setProperty('--lg-ink-lit', 'white');
        if (kind === 'plain') node.firstChild.data = 'Night';
        if (kind === 'replace') node.textContent = 'Afternoon';
        if (kind === 'append') node.append(' sky');
        if (kind === 'svg-child') node.firstChild.replaceChildren();
        if (kind === 'nested-change') child.textContent = 'Updated';
        await Promise.resolve();
        const visible =
          !node.querySelector('[data-lg-glyph]') &&
          child?.style.webkitTextFillColor !== 'transparent' &&
          node.style.webkitTextFillColor !== 'transparent' &&
          node.querySelector('svg')?.style.opacity !== '0';
        undo();
        seen.push([
          kind,
          valid,
          visible,
          before === node.getAttribute('style') && child?.getAttribute('style') === childStyle,
        ]);
      }
      node.remove();
      return seen;
    });
    assert.deepEqual(mutations, [
      ['plain', true, true, true],
      ['replace', true, true, true],
      ['append', true, true, true],
      ['multicolour', false, true, true],
      ['simple', true, false, true],
      ['svg-child', true, true, true],
      ['nested', true, false, true],
      ['nested-change', true, true, true],
      ['nested-colour', false, true, true],
      ['nested-mixed', false, true, true],
    ]);
    assert.deepEqual(issues, []);
  } finally {
    await page.close();
  }
}
