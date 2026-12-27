import { projectedPull } from '../test/pull-metrics.mjs';
import { projectedErrors, dotErrors } from '../test/press-metrics.mjs';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';

// Observe the boxes Chromium actually places, including a real DOM text
// run and nested SVG. Comparing authored matrix strings misses wrong pivots.
const { server, url } = await serve();
try {
  await mkdir('.test-output', { recursive: true });
  await browsers(async (browser, key) => {
    const p = await browser.newPage({ viewport: { width: 1100, height: 400 } });
    await p.goto(url + '/test/blank.html');
    await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await p.addStyleTag({
      content: `body{--lg-scale:1;display:flex;gap:48px;align-items:center;padding:80px 56px;background:#141414;color:white}
 button{min-width:0!important;width:64px;height:64px;border:0;background:none;color:inherit;padding:0!important;box-sizing:border-box;border-radius:36px;font-size:18px}
 #left{width:186.5px;justify-content:flex-start;padding-inline:17.25px!important}
 #left span[data-glass-content]{transform-origin:15% 65%;transform:translateY(2px)}
 #blue{color:rgb(0,120,255);width:187px}
 #pair{display:flex;gap:6px}
 #pair button{display:grid;place-items:center}
 `,
    });
    await p.clock.install();
    await p.clock.pauseAt(new Date(Date.now() + 4000));
    await p.evaluate(async () => {
      const { GlassButton, GlassGroup } = await import('/src/liquid-glass.js');
      const svg =
        '<svg viewBox="0 0 24 24" fill="currentColor" width="26" height="26"><circle cx="12" cy="12" r="9"/></svg>';
      document.body.innerHTML = `<button id="plain">文</button><button id="symbol">${svg}</button><button id="blue">编辑 · 更多选项</button><button id="left"><span data-glass-content>返回</span></button><div id="pair"><button id="merged"><span data-glass-content>${svg}</span></button><button><span data-glass-content>＋</span></button></div>`;
      window.old = document.body.cloneNode(true);
      const pair = document.getElementById('pair');
      const group = new GlassGroup(pair);
      const all = [...document.body.querySelectorAll(':scope > button')].map(
        (b) =>
          new GlassButton(b, {
            theme: 'dark',
            pressStyle: b.id === 'blue' ? 'accent' : b.id === 'plain' ? 'standard' : 'auto',
          })
      );
      window.clean = () => {
        for (const button of all) button.destroy();
        group.destroy();
        return old.isEqualNode(document.body) ? null : document.body.innerHTML;
      };
      const items = [...all.map((b) => [b.host, b.glass.root]), [pair.firstElementChild, null]];
      const box = (b) => [b.x + b.width / 2, b.y + b.height / 2, b.width, b.height];
      window.snapshot = () =>
        Object.fromEntries(
          items.map(([host, surface]) => {
            const label = host.querySelector('[data-glass-content]');
            const symbol = label.querySelector('svg');
            const range = new Range();
            if (!symbol) range.selectNodeContents(label.firstChild);
            const face = box((surface || host).getBoundingClientRect());
            if (!surface) {
              // Use the same quantised transform fed to the shared contour renderer.
              const m = group.shapes.find(([node]) => host === node)?.[1].matrix;
              if (m) {
                face[0] += m[4];
                face[1] += m[5];
                face[2] *= m[0];
                face[3] *= m[3];
              }
            }
            return [
              host.id,
              {
                face,
                ink: box((symbol || range).getBoundingClientRect()),
                label: box(label.getBoundingClientRect()),
                glyph: !!label.querySelector('[data-lg-glyph]'),
              },
            ];
          })
        );
      window.press = (kind, x = 0, y = 0) =>
        items.forEach(([host], i) => {
          const b = host.getBoundingClientRect();
          (kind === 'pointerdown' ? host : window).dispatchEvent(
            new PointerEvent(kind, {
              bubbles: true,
              pointerId: 20 + i,
              pointerType: 'touch',
              isPrimary: true,
              buttons: kind === 'pointerup' ? 0 : 1,
              button: 0,
              clientX: b.x + b.width / 2 + x,
              clientY: b.y + b.height / 2 + y,
            })
          );
        });
      await document.fonts.ready;
    });
    await p.clock.runFor(80);
    const read = () => p.evaluate(() => snapshot());
    const event = (type, x, y) => p.evaluate(([type, x, y]) => press(type, x, y), [type, x, y]);
    const rest = await read(),
      frames = [];
    const sample = async (stage, ms) => {
      await p.clock.runFor(ms);
      frames.push({ stage, data: await read() });
    };
    await event('pointerdown');
    for (const ms of [16, 32, 48, 48, 64, 160, 320]) await sample('down', ms);
    await event('pointermove', 118, -65);
    for (const ms of [16, 32, 48, 64, 240]) await sample('pull', ms);
    await event('pointerup');
    for (const ms of [16, 16, 16, 16, 32, 32, 48, 64, 112, 160, 600]) await sample('up', ms);
    await writeFile('.test-output/' + key + '-geometry.json', JSON.stringify({ rest, frames }, null, 2));
    const errors = projectedErrors({ rest, frames });
    console.log(key, 'projected text and icons', JSON.stringify(errors));
    for (const [name, e] of Object.entries(errors)) {
      const [, , width, height] = rest[name].face;
      const lift = 1 + 16 / Math.max(width, height);
      assert(Math.abs(e.held - lift) * Math.max(width, height) < 0.005, name + ' long edge');
      assert(e.stretched > e.held + 0.01, name + ' pull');
      assert(e.scale < 0.0001, name + ' scale ' + e.scale);
      assert(e.center < 0.025, name + ' centre ' + e.center);
    }
    assert.deepEqual(frames.at(-1).data, rest, 'all labels settle at the original pose');
    assert.equal(await p.evaluate(() => clean()), null);
    await p.close();
    await verifySearch(browser, key);
    await compareSymbol(browser, key);
    await compareCapsule(browser, key);
  });
} finally {
  server.close();
}

// Independently measure the rendered distance between the two outer dots.
// Brightness can alter the apparent diameter, so take a weighted centre
// of each dot on a black background and hide only the glass planes.
async function compareSymbol(browser, key) {
  const source = JSON.parse(await readFile('test/phone-scale.json', 'utf8')).dots;
  const p = await browser.newPage({
    viewport: { width: 640, height: 240 },
    deviceScaleFactor: 3,
    colorScheme: 'dark',
  });
  await p.goto(url + '/test/reference.html');
  await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
  await p.addStyleTag({
    content: `body{margin:0;display:grid;grid-template-columns:repeat(8,80px);grid-auto-rows:80px;place-items:center;background:black;color:white}
 .lg-button{padding:0;width:44px;height:44px}
 [data-liquid-glass],[data-glass-light]{visibility:hidden!important}`,
  });
  const widths = await p.evaluate(
    async (ticks) => {
      const { GlassButton } = await import('/src/liquid-glass.js');
      const { PressMotion } = await import('/src/motion.js');
      const file = await (await fetch('/demo/phone-stage.html')).text();
      const glyph = new DOMParser().parseFromString(file, 'text/html').querySelector('#more svg');
      return ticks.map((t) => {
        const slot = document.createElement('div');
        slot.className = 'lg-changing-toolbar';
        const button = document.createElement('button');
        button.append(document.importNode(glyph, true));
        slot.append(button);
        document.body.append(slot);
        const g = new GlassButton(button, { theme: 'dark', pressStyle: 'symbol', light: 'sdr' }).glass;
        const state = new PressMotion();
        if (t) {
          const second = t >= 2940,
            down = second ? 2924 : 1194;
          state.touch(1, true);
          state.menuStart = ((second ? 3010 : 1274) - down) / 600 - 0.018;
          state.step(true, (t - down) / 600);
          g.feedback.present(state, 0.5, 0.5);
        }
        return 3 * g.root.getBoundingClientRect().width;
      });
    },
    source.map((row) => row[0])
  );
  const img = PNG.sync.read(await p.screenshot({ path: '.test-output/' + key + '-dot-scale.png' }));
  await p.close();
  const distance = source.map((row, i) => {
    const cx = 240 * (i % 8) + 120,
      cy = 240 * Math.floor(i / 8) + 120;
    function middle(sign) {
      let sum = 0,
        area = 0;
      for (let dy = -18; dy < 18; dy++)
        for (let d = 12; d < 45; d++) {
          const w = img.data[((cy + dy) * img.width + cx + (sign > 0 ? d : -d - 1)) * 4] / 255;
          sum += w * (d + 0.5);
          area += w;
        }
      assert(area > 55, 'missing dot at ' + row[0]);
      return sum / area;
    }
    return middle(-1) + middle(1);
  });
  const rows = source.map(([tick, diameter, spacing], i) => ({
    tick,
    diameter,
    spacing,
    web: widths[i],
    ink: distance[i],
  }));
  const { observed, projected, compared } = dotErrors(rows);
  console.log(key, 'dot spacing RMSE (source px)', JSON.stringify({ observed, projected, compared }));
  await writeFile(
    '.test-output/' + key + '-dot-scale.json',
    JSON.stringify({ observed, projected, compared, rows }, null, 2)
  );
  assert(observed < 0.32 && projected < 0.32);
  assert(compared < 1.25);
}

// The editable content must remain the browser's own input. Test a
// real drag selection, form reset, chip interaction and fixed hit area.
async function verifySearch(browser, key) {
  const p = await browser.newPage({ viewport: { width: 660, height: 340 } });
  try {
    p.setDefaultTimeout(5500);
    await p.goto(url + '/test/blank.html');
    await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await p.addStyleTag({
      content: 'body{padding:48px;background:#171820;color:white;font-size:16px}',
    });
    await p.evaluate(async () => {
      const { GlassSearch } = await import('/src/liquid-glass.js');
      document.body.innerHTML =
        '<form><input type="search" value="abcdefghijklmnopqrstuv" name="term" aria-label="Search"></form>';
      const form = document.forms[0];
      window.initial = form.cloneNode(true);
      window.mount = (unit, length = 320) => {
        // Serialize fixture sizing as one attribute. Removing unflushed
        // CSSOM edits in Chromium can otherwise leave style="" even on
        // a plain form, breaking the strict DOM comparison after teardown.
        form.setAttribute('style', '--lg-scale:' + unit + ';width:' + length * unit + 'px');
        const input = form.querySelector('input');
        const s = (window.search = new GlassSearch(input, { tokens: true, theme: 'dark' }));
        window.boxes = () =>
          [s.shell, s.glass.root, s.shell.querySelector('.lg-search-content'), input, s.clear].map(
            (n) => {
              const { x, y, width: w, height: h } = n.getBoundingClientRect();
              return [w, h, x + w / 2, y + h / 2];
            }
          );
      };
    });
    const input = p.locator('input[name="term"]');
    const result = [];
    // Same long edge at three heights, and a fractional width that does
    // not coincide with the integer displacement-map size.
    for (const [u, length, height] of [
      [1, 320, 44],
      [1.375, 320, 44],
      [1, 320, 36],
      [1, 320, 60],
      [1.375, 246, 40],
    ]) {
      await p.evaluate(
        ([u, length, height]) => {
          mount(u, length);
          Object.assign(search.shell.style, { height: height * u + 'px', minHeight: '0' });
        },
        [u, length, height]
      );
      await p.waitForFunction(() => !!search.glass.size);
      const before = await p.evaluate(() => boxes());
      const [w, h, cx, cy] = before[3];
      assert.deepEqual(before[0].slice(0, 2), [length * u, height * u]);
      const lift = 1 + 16 / length;
      await p.mouse.move(cx - w / 2 + 3, cy);
      await p.mouse.down();
      // The spring can cross its target before settling. Sample all boxes
      // on the frame that meets the target instead of on a later round trip.
      const pose = await p.waitForFunction(
        (s) => Math.abs((search.glass.face?.[0] ?? 0) - s) < 1e-8 && boxes(),
        lift
      );
      const now = await pose.jsonValue();
      await pose.dispose();
      assert(
        await input.evaluate(
          (el) =>
            document.activeElement === el &&
            [el, search.shell, search.glass.root].every(
              (n) => getComputedStyle(n).outlineStyle === 'none'
            ) &&
            getComputedStyle(el.parentElement, '::before').opacity === '1'
        ),
        'focus cue should be the magnifier'
      );
      for (const i of [1, 2, 3, 4]) {
        for (let k = 0; k < 2; k++) {
          assert(Math.abs(now[i][k] / before[i][k] - lift) < 0.0001, 'input geometry ' + i);
          const offset = i === 3 && !k ? (before[0][2] - cx + w / 2 - 3) * (lift - 1) : 0;
          assert(
            Math.abs(
              now[i][k + 2] - now[0][k + 2] - lift * (before[i][k + 2] - before[0][k + 2]) - offset
            ) < 0.025,
            'input pivot ' + i
          );
        }
      }
      result.push({ unit: u, before: before[0].slice(0, 2), held: now[1].slice(0, 2) });
      assert.deepEqual(now[0], before[0]);
      await p.mouse.move(cx - w / 2 + 115, cy, { steps: 8 });
      await p.mouse.up();
      await p.waitForFunction(() => !search.glass.face);
      const count = await input.evaluate((n) =>
        document.activeElement === n ? n.selectionEnd - n.selectionStart : 0
      );
      assert(count > 6, 'drag to select text');
      result.at(-1).selection = count;
      if (height !== 44) {
        await p.evaluate(() => {
          search.destroy();
          document.forms[0].removeAttribute('style');
        });
        continue;
      }
      await p.locator('.lg-clear').click();
      assert.equal(await input.inputValue(), '');
      assert(await input.evaluate((n) => document.activeElement === n));
      await p.keyboard.type('coast');
      await p.keyboard.press('Enter');
      await p.locator('.lg-token').click();
      assert.equal(await p.locator('.lg-token').count(), 0);
      await p.keyboard.type('sky');
      assert.equal(await p.evaluate(() => new FormData(document.forms[0]).get('term')), 'sky');
      await p.evaluate(() => document.forms[0].reset());
      await p.waitForFunction(
        () =>
          search.host.value === search.host.defaultValue && !search.clear.hidden && !search.glass.face
      );
      await p.evaluate(() => {
        search.host.disabled = true;
        search.refresh();
      });
      await p.mouse.move(before[0][2] - before[0][0] / 2 + 16 * u, cy);
      await p.mouse.down();
      await p.waitForTimeout(130);
      assert.equal(await p.evaluate(() => search.glass.face), null);
      await p.mouse.up();
      assert(
        await p.evaluate(() => {
          search.host.disabled = false;
          search.destroy();
          document.forms[0].removeAttribute('style');
          return document.forms[0].isEqualNode(initial);
        })
      );
    }
    // Tab, ordinary text fields and a form without an explicit type.
    await p.evaluate(() => {
      const form = document.forms[0];
      form.querySelector('input').removeAttribute('type');
      mount(1);
      const fields = document.createElement('section');
      fields.className = 'lg-ui';
      fields.innerHTML =
        '<input class="lg-text" aria-label="Name"><textarea aria-label="Description"></textarea>';
      form.after(fields);
    });
    await input.focus();
    assert(
      await input.evaluate(
        (n) =>
          getComputedStyle(n).outlineStyle === 'none' &&
          getComputedStyle(search.shell).outlineStyle === 'none'
      )
    );
    await p.locator('.lg-clear').focus();
    for (const selector of ['.lg-ui input', '.lg-ui textarea']) {
      const field = p.locator(selector);
      const rest = await field.evaluate((n) => getComputedStyle(n).backgroundColor);
      await p.keyboard.press('Tab');
      assert(
        await field.evaluate(
          (n, bg) =>
            document.activeElement === n &&
            getComputedStyle(n).outlineStyle === 'none' &&
            getComputedStyle(n).backgroundColor !== bg,
          rest
        )
      );
    }
    await p.emulateMedia({ forcedColors: 'active' });
    await input.focus();
    assert.equal(await p.evaluate(() => getComputedStyle(search.shell).outlineStyle), 'solid');
    await p.evaluate(() => search.destroy());
    console.log(key, 'pressed native search', JSON.stringify(result));
    await writeFile('.test-output/' + key + '-search-scale.json', JSON.stringify(result, null, 2));
  } finally {
    await p.close();
  }
}

// Walk the measured drag and the following rebound through the actual
// phone page. Read layout boxes, not just the returned model matrix.
async function compareCapsule(browser, key) {
  const p = await browser.newPage({
    viewport: { width: 812, height: 375 },
    colorScheme: 'dark',
    deviceScaleFactor: 3,
  });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(url + '/demo/phone-stage.html');
  await p.waitForFunction(() => window.trial);
  const reference = JSON.parse(await readFile('test/phone-pull.json', 'utf8'));
  const poses = await p.evaluate(
    async (ticks) => {
      const cues = await (await fetch('/demo/phone-cues.json')).json();
      trial.crop('accent');
      trial.seek('accent', 3, cues);
      await document.fonts.ready;
      const button = document.getElementById('addHost');
      const surface = button.querySelector('[data-liquid-glass]');
      const label = button.querySelector('[data-glass-content]');
      const icon = label.querySelector('svg');
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode()) && !node.data.trim()) {}
      const text = document.createRange();
      text.selectNodeContents(node);
      const boxes = () => {
        const m = new DOMMatrix(getComputedStyle(surface).transform);
        if (m.b || m.c) throw Error('Inclined edge');
        return [surface, text, icon].flatMap((el) => {
          const b = el.getBoundingClientRect();
          if (!(b.width > 0 && b.height > 0)) throw Error('Empty ' + el);
          return [b.width, b.height];
        });
      };
      const initial = boxes();
      return ticks.map((t) => {
        trial.seek('accent', t / 600, cues);
        return [t, ...boxes().map((v, i) => v / initial[i])];
      });
    },
    [...reference.rows, ...reference.release].map(([t]) => t)
  );
  const stats = projectedPull(reference, poses);
  await writeFile('.test-output/' + key + '-capsule.json', JSON.stringify({ poses, stats }));
  console.log(key, 'measured control', JSON.stringify(stats));
  assert.equal(stats.count, 384);
  assert(stats.drag.every((n) => n < 0.4) && stats.release.every((n) => n < 0.3));
  assert(stats.maxScale < 0.0001);
  assert.deepEqual(errors, []);
  await p.close();
}
