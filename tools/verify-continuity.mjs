// Measure the last painted frame and its neighbour. Opacity or geometry
// alone cannot detect a second tint, a disappearing shadow or a shifted glyph.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { continuityScenes, materialScenes } from './continuity-scenes.mjs';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';

function difference(before, after, box, clip, dpr) {
  const zones = { ink: [], fill: [], edge: [], shadow: [] };
  const r = Math.min(box.height, box.width) / 2;
  const { width, height } = before;
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const dx = Math.abs(clip.x + (i + 0.5) / dpr - box.x - box.width / 2);
      const dy = Math.abs(clip.y + (j + 0.5) / dpr - box.y - box.height / 2);
      const distance = r - Math.hypot(Math.max(0, dx - box.width / 2 + r), dy);
      if (distance < -16) continue;
      const band =
        distance < -3 ? 'shadow' : distance < 3 ? 'edge' : distance < 9 || dy > r * 0.5 ? 'fill' : 'ink';
      const k = (j * width + i) * 4;
      const luma = ({ data }) => data[k] * 0.2126 + data[k + 1] * 0.7152 + data[k + 2] * 0.0722;
      zones[band].push(luma(after) - luma(before));
    }
  const stats = {};
  for (const [name, values] of Object.entries(zones)) {
    assert(values.length);
    stats[name] = {
      shift: +(values.reduce((s, x) => s + x, 0) / values.length).toFixed(2),
      mae: +(values.reduce((s, x) => s + Math.abs(x), 0) / values.length).toFixed(2),
    };
  }
  return stats;
}

// Force the two sides of a tiny residual spring displacement. A CSS
// matrix rounded to 1 can still move the SVG sampling grid by one pixel.
async function verifySettling(p, url, dpr) {
  await p.goto(url + '/test/blank.html');
  await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
  await p.addStyleTag({
    content: `
    body{margin:0;background:#060606}
    button{position:absolute;left:46px;top:11.5px;width:408px;height:52px;
      padding:0;border:0;background:none;border-radius:32px}
    button>[data-liquid-glass]{box-shadow:none!important}
  `,
  });
  await p.evaluate(async () => {
    const { GlassButton } = await import('/src/liquid-glass.js');
    const { PressMotion } = await import('/src/motion.js');
    const host = document.body.appendChild(document.createElement('button'));
    const { glass } = new GlassButton(host, { styled: false, theme: 'dark' });
    window.pose = (scale) => {
      const m = new PressMotion();
      m.buttonUnit = 1.375;
      m.pressure.x = (scale * 408) / 22;
      glass.feedback.present(m, 0.5, 0.5);
    };
  });
  let base;
  for (const scale of [0, 0.000005, -0.000005]) {
    await p.evaluate((s) => pose(s), scale);
    await p.clock.runFor(64);
    const { width, data } = PNG.sync.read(
      await p.screenshot({ clip: { x: 0, y: 0, width: 500, height: 80 } })
    );
    for (const [i, [x, y, horizontal]] of [
      [46, 38, true],
      [454, 38, true],
      [250, 12, false],
      [250, 64, false],
    ].entries()) {
      let sum = 0,
        weight = 0;
      for (let j = -Math.floor(5 * dpr); j <= 5 * dpr; j++) {
        const a = Math.round(x * dpr) + (horizontal ? j : 0);
        const b = Math.round(y * dpr) + (horizontal ? 0 : j);
        const light = Math.max(0, data[(b * width + a) * 4] - 27);
        weight += light;
        sum += j * light;
      }
      assert(weight > 0, 'missing idle edge');
      if (!scale) (base ??= []).push(sum / weight);
      else
        assert(
          Math.abs(sum / weight - base[i]) < 0.12,
          JSON.stringify({ scale, dpr, i, shift: sum / weight - base[i] })
        );
    }
  }
}

async function verifyMaterial(p, step, prefix) {
  const rgb = {};
  await materialScenes(
    p,
    step,
    async (name, [cx, cy], stage, control) => {
      if (stage === 'rest' && control) {
        const host = await control.evaluate((node) => {
          const style = getComputedStyle(node);
          return [style.backgroundColor, style.backgroundImage];
        });
        assert.deepEqual(host, ['rgba(0, 0, 0, 0)', 'none'], name + ' has a stationary fill');
      }
      if (stage === 'opening') {
        const alignment = await control.evaluate((node) => {
          const face = node.querySelector(':scope > [data-liquid-glass]').getBoundingClientRect();
          const menu = document.querySelector('.lg-menu-layer:popover-open .lg-morph-frame');
          const box = menu.getBoundingClientRect();
          const alpha = Number(getComputedStyle(menu.querySelector('.lg-morph-base > span')).opacity);
          return {
            alpha,
            edges: ['left', 'top', 'right', 'bottom'].map((edge) => Math.abs(face[edge] - box[edge])),
          };
        });
        assert(
          alignment.alpha > 0 && alignment.alpha < 1 && Math.max(...alignment.edges) < 1,
          JSON.stringify({ prefix, name, alignment })
        );
      }
      const clip = { x: Math.round(cx) - 8, y: Math.round(cy) - 8, width: 16, height: 16 };
      const { data } = PNG.sync.read(await p.screenshot({ clip }));
      const means = [0, 0, 0];
      for (let k = 0; k < data.length; k += 4) for (let i = 0; i < 3; i++) means[i] += data[k + i];
      (rgb[name] ??= {})[stage] = means.map((sum) => +((sum * 4) / data.length).toFixed(2));
    },
    { extended: true }
  );
  await writeFile(prefix + '-material.json', JSON.stringify(rgb, null, 2) + '\n');
  for (const [name, values] of Object.entries(rgb)) {
    const change = (a, b) => Math.max(...values[a].map((v, i) => Math.abs(v - values[b][i])));
    const match = (a, b, tolerance) =>
      assert(change(a, b) < tolerance, JSON.stringify({ prefix, name, a, b, values }));
    assert(change('lit', 'rest') > 16, name + ' lost its contact light');
    if (name === 'edit') match('lit', 'merge', 5);
    else {
      match('lit', 'opening', 26);
      match('compact', 'settled', 4);
      match('beforeHost', 'afterHost', 4);
      match('afterHost', 'settled', 4);
      match('transfer', 'settled', 5);
      if (name === 'more') assert(change('settled', 'rest') > 32, 'density did not change');
      else match('settled', 'rest', 2);
    }
  }
}

async function inspect(browser, url, key, theme, dpr, rate = 1) {
  const p = await browser.newPage({
    viewport: { width: 1366, height: 860 },
    colorScheme: theme,
    deviceScaleFactor: dpr,
  });
  const issues = [],
    report = {};
  const prefix = '.test-output/' + key + '-continuity-' + theme + '-' + dpr;
  p.on('pageerror', (e) => issues.push(e.message));
  try {
    await p.goto(url + '/#components');
    await p.waitForSelector('#menu-source');
    await p.locator('[data-category=all]').evaluate((el) => el.click());
    await p.selectOption('#appearance', theme, { force: true });
    await p.evaluate(() => document.fonts.ready);
    const start = Date.UTC(2026, 11, 21);
    await p.clock.install({ time: new Date(start) });
    await p.clock.pauseAt(new Date(start + 2048));
    await p
      .locator('#ui-speed button')
      .nth([1, 0.5, 0.25].indexOf(rate))
      .evaluate((b) => b.click());
    if (rate !== 1)
      await p.evaluate(() => {
        // Exercise the same partly transparent coating used in the gallery.
        document.documentElement.setAttribute('data-lg-tint', '');
        document.documentElement.style.setProperty('--lg-tint', '0.15');
      });
    const step = (ms) => p.clock.runFor(ms / rate);
    let before;
    await continuityScenes(p, step, async (name, box, stage) => {
      const clip = {
        x: Math.floor(box.x - 20),
        y: Math.floor(box.y - 20),
        width: Math.ceil(box.width + 40),
        height: Math.ceil(box.height + 40),
      };
      const shot = PNG.sync.read(
        await p.screenshot({ clip, path: prefix + '-' + name + '-' + stage + '.png' })
      );
      if (stage === 'before') before = shot;
      else report[name] = difference(before, shot, box, clip, dpr);
    });
    await verifyMaterial(p, step, prefix);
    await verifySettling(p, url, dpr);
    assert.deepEqual(issues, []);
    await writeFile(prefix + '.json', JSON.stringify(report, null, 2) + '\n');
    for (const [name, bands] of Object.entries(report)) {
      for (const [band, { shift, mae }] of Object.entries(bands)) {
        assert(
          Math.abs(shift) < 2 && mae < (band === 'ink' ? 3 : 2.5),
          JSON.stringify({ theme, dpr, name, band, shift, mae })
        );
      }
    }
    console.log(
      key,
      theme,
      dpr,
      'max change per region',
      Math.max(...Object.values(report).flatMap((a) => Object.values(a).map((b) => Math.abs(b.shift))))
    );
  } finally {
    await p.close();
  }
}
const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    await inspect(browser, url, key, 'light', 1);
    await inspect(browser, url, key, 'dark', 2);
    if (process.env.GLASS_SLOW_TEST) await inspect(browser, url, key, 'dark', 1.25, 0.25);
  });
} finally {
  server.close();
}
