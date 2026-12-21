import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { releaseFrames, notesFrames } from '../test/contact-reference.mjs';

const { server, url } = await serve();
const dir = '.test-output/';
await mkdir(dir, { recursive: true });
function stats(values) {
  const v = values.map(Math.abs);
  return {
    count: v.length,
    mae: +(v.reduce((a, b) => a + b) / v.length).toFixed(3),
    max: +Math.max(...v).toFixed(3),
  };
}
async function replay(browser, key, offline) {
  const tag = key + (offline ? '-mobile' : '-desktop');
  const p = await browser.newPage({
    viewport: offline ? { width: 352, height: 735 } : { width: 1390, height: 890 },
    deviceScaleFactor: offline ? 2 : 1,
    colorScheme: 'light',
  });
  p.setDefaultTimeout(5500);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (req) => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith(url)) errors.push(req.url());
  });
  try {
    if (offline) await p.context().setOffline(true);
    await p.goto(
      offline ? pathToFileURL(resolve('dist/LiquidGlass-components.html')).href : url + '/#components'
    );
    await p.click('#compare-toggle');
    const box = p.locator('.compare-box').first();
    const tab = (name) => p.locator('button[data-track="' + name + '"]').click();
    const frame = (ms) => p.locator('button[data-frame="' + ms + '"]').click();
    const shot = async (name) => {
      await p.waitForTimeout(90);
      return PNG.sync.read(
        await box.screenshot({ path: dir + tag + '-replay-' + name + '.png', caret: 'initial' })
      );
    };
    const sample = (name, t0, frames) =>
      box.evaluate(
        (el, { name, t0, times }) => {
          const slider = document.querySelector('#compare-time');
          const source = el.querySelector('.' + name + '-source');
          const lens = source.querySelector('[data-glass-light]');
          const symbol = source.querySelector('svg');
          return times.map((t) => {
            slider.value = Math.round(1000 * (t - t0));
            slider.dispatchEvent(new Event('input'));
            const m = new DOMMatrix(lens.style.transform || undefined);
            const red = Number(getComputedStyle(symbol).color.match(/[\d.]+/)[0]);
            return [m.a, m.d, m.e, red];
          });
        },
        { name, t0, times: frames.map((f) => f[0]) }
      );
    await tab('release');
    await p.waitForTimeout(120);
    const pose = () =>
      p.locator('.return-source [data-liquid-glass]').evaluate((n) => n.style.transform);
    const initial = await pose();
    assert(initial.includes('matrix('), 'The first sample reset during observer delivery');
    const size = p.viewportSize();
    await p.setViewportSize({ ...size, width: size.width + 12 });
    await p.waitForTimeout(110);
    assert.equal(await pose(), initial, 'The paused sample changed on resize');
    await p.setViewportSize(size);
    await frame(60);
    await shot('held');
    await frame(260);
    await shot('released');
    const release = await sample('return', 233.84, releaseFrames);
    const errorsReturn = release.flatMap(([a, d, x], i) => {
      const [, dx, w, h] = releaseFrames[i];
      return [(x * 218) / 132 - dx, a * 218 - w, d * 218 - h];
    });
    await tab('tap');
    const note = await sample('tap', 0.68, notesFrames);
    const report = {
      release: stats(errorsReturn),
      height: stats(note.map((row, i) => row[1] * 131 - notesFrames[i][1])),
      symbol: stats(note.map((row, i) => row[3] - notesFrames[i][2])),
    };
    assert(report.release.mae < 1.8 && report.release.max < 6.5, JSON.stringify(report));
    assert(report.height.mae < 1.15 && report.height.max < 4.6, JSON.stringify(report));
    assert(report.symbol.mae < 8 && report.symbol.max < 18, JSON.stringify(report));
    // The shadow must remain *outside* the glass even on a white background.
    const level = (image, x, y) =>
      image.data[
        4 * (Math.round((x * image.width) / 255) + Math.round((y * image.height) / 153) * image.width)
      ];
    await frame(54);
    const before = await shot('idle');
    await frame(237);
    const after = await shot('pressed');
    report.light = {
      center: level(before, 100, 76),
      gap: level(before, 178, 76),
      bridge: level(after, 178, 76),
      neighbor: await p.locator('.tap-neighbor svg').evaluate((svg) => getComputedStyle(svg).color),
    };
    const { center, gap, bridge, neighbor } = report.light;
    assert(center >= 250 && bridge >= 250 && bridge - gap >= 4, JSON.stringify(report));
    assert.equal(neighbor, 'rgb(24, 24, 24)');
    await p.click('#play-compare');
    await tab('menu');
    assert.equal(await p.innerText('#play-compare'), '播放');
    assert.equal(await p.locator('.compare-frame:not([hidden])').count(), 1);
    assert.equal(await p.locator('#compare-video').getAttribute('src'), null);
    const overflow = await p.locator('#compare-menu').evaluate((el) => el.scrollWidth - el.clientWidth);
    assert(overflow <= 1, 'Overflowing comparison ' + overflow);
    await p.click('#stop-compare');
    assert.deepEqual(errors, []);
    return report;
  } finally {
    await p.close();
  }
}
async function symbols(browser) {
  const p = await browser.newPage({ colorScheme: 'light' });
  try {
    await p.goto(url + '/test/blank.html');
    await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await p.clock.install();
    await p.clock.pauseAt(new Date(Date.now() + 5000));
    await p.evaluate(async () => {
      const { GlassButton, GlassGroup } = await import('/src/liquid-glass.js');
      const row = document.createElement('div');
      row.style.cssText = 'position:relative;width:100%;height:72px';
      row.innerHTML = '<button style="position:absolute;right:0;width:50px;height:50px">A</button>';
      document.body.append(row);
      const group = new GlassGroup(row);
      if (document.documentElement.scrollWidth > innerWidth) throw Error('Shadow widened page');
      group.destroy();
      row.remove();
      const glyph =
        '<svg width="28" height="28" viewBox="0 0 28 28" fill="currentColor"><circle cx="14" cy="14" r="10"/></svg>';
      document.body.innerHTML = `<button id="symbol" style="color:rgb(20,21,22)">${glyph}</button><button style="color:rgb(30,31,32)" id="caption">${glyph}下载</button>`;
      window.buttons = [...document.querySelectorAll('button')].map((el) => new GlassButton(el));
      window.readInk = () =>
        buttons.map((b) => {
          const icon = b.host.querySelector('svg');
          const rect = icon.getBoundingClientRect();
          return [
            Number(getComputedStyle(icon).color.match(/[\d.]+/)[0]),
            icon.getAnimations().length,
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
            !!b.host.querySelector('[data-lg-glyph]'),
          ];
        });
      window.down = (i) => {
        const host = buttons[i].host;
        const r = host.getBoundingClientRect();
        host.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            button: 0,
            buttons: 1,
            pointerId: 51,
            isPrimary: true,
            pointerType: 'touch',
            clientX: r.x + r.width / 2,
            clientY: r.y + r.height / 2,
          })
        );
      };
      window.up = () =>
        window.dispatchEvent(
          new PointerEvent('pointerup', {
            pointerId: 51,
            button: 0,
            buttons: 0,
            isPrimary: true,
            pointerType: 'touch',
          })
        );
    });
    const idle = [
      [20, 0],
      [30, 0],
    ];
    // The live pulse is spatial. Test the visible centre of the SVG
    // disk and independently ensure the authored foreground stays intact.
    const pose = async () => {
      const values = await p.evaluate(() => readInk());
      const frame = PNG.sync.read(await p.screenshot({ clip: { x: 0, y: 0, width: 360, height: 128 } }));
      return values.map(([red, animations, x, y, lit]) => {
        assert.equal(animations, 0);
        const r = frame.data[(Math.floor(y) * frame.width + Math.floor(x)) * 4];
        if (!lit) assert(Math.abs(red - r) <= 1, 'unlit symbol ' + red + ' rendered ' + r);
        return [r, Number(lit)];
      });
    };
    const press = (i) => p.evaluate((i) => down(i), i);
    const release = () => p.evaluate(() => up());
    const step = (ms) => p.clock.runFor(ms);
    assert.deepEqual(await pose(), idle);
    await press(0);
    const onset = await pose();
    await step(144);
    const peak = await pose();
    await step(490);
    const hold = await pose();
    assert(
      onset[0][0] > 170 && peak[0][0] > 228 && hold[0][0] < 190 && hold[0][0] > 120,
      JSON.stringify({ onset, peak, hold })
    );
    assert.deepEqual(peak[1], idle[1]);
    await release();
    await step(950);
    assert.deepEqual(await pose(), idle);
    await press(1);
    await step(120);
    const mixed = await pose();
    assert.deepEqual(mixed[0], idle[0]);
    assert(
      mixed[1][0] > 145 && mixed[1][1] === 1,
      'contact lights the nearby icon in a mixed label ' + mixed
    );
    await release();
    await step(950);
    for (const mode of [{ contrast: 'more' }, { contrast: 'no-preference', reducedMotion: 'reduce' }]) {
      await p.emulateMedia(mode);
      await step(55);
      await press(0);
      await step(140);
      assert.deepEqual(await pose(), idle);
      await release();
      await step(950);
    }
    await p.emulateMedia({
      contrast: 'no-preference',
      reducedMotion: 'no-preference',
      colorScheme: 'dark',
    });
    await p.evaluate(() => {
      buttons[0].host.style.color = 'rgb(244,245,247)';
    });
    await step(60);
    await press(0);
    await step(154);
    assert((await pose())[0][0] >= 244);
    await p.evaluate(() => buttons.forEach((b) => b.destroy()));
    assert.deepEqual(await pose(), [
      [244, 0],
      [30, 0],
    ]);
    assert.equal(await p.locator('[data-glass-light]').count(), 0);
  } finally {
    await p.close();
  }
}
try {
  await browsers(async (browser, key) => {
    const desktop = await replay(browser, key, false);
    const mobile = await replay(browser, key, true);
    await symbols(browser);
    await writeFile(dir + key + '-replay.json', JSON.stringify({ desktop, mobile }, null, 2));
    console.log(
      key,
      'replay, release, flash, shadow, contrast, dark mode, reduced motion and cleanup OK',
      desktop
    );
  });
} finally {
  server.close();
}
