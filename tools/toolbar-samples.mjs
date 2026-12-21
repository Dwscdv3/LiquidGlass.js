// Render the same navigation toolbar as the interactive page. Batching
// rows reduces readback cost without resizing the masks or the screenshot.
import { PNG } from 'pngjs';
import assert from 'node:assert/strict';
import {
  offsets,
  frames,
  phases,
  pushes,
  compareToolbar,
  followError,
  pushError,
} from '../test/toolbar-metrics.mjs';

const left = 664,
  right = 1118,
  origin = 1078 - 3 * (164 - 16);
function runs(start, end, active) {
  const spans = [];
  for (let i = start; i <= end; i++) {
    const lit = i < end && active(i);
    if (lit !== !!(spans.length % 2)) spans.push(i);
  }
  return spans;
}
function scan(im, i, t) {
  const cy = 3 * (i * 66 + 33);
  const light = (x, y) => im.data[(im.width * (cy + y) + x - origin) * 4] > 14;
  const lines = offsets.map((y) => runs(left, right, (x) => light(x, y)));
  const vertical = runs(-90, 91, (y) => {
    let n = 0;
    for (let x = left; x < right; x++) if (light(x, y) && ++n === 5) return true;
    return false;
  });
  assert(vertical.length && lines.every((row) => row.length), 'missing glass at ' + t);
  return [t, 216 + vertical[0], 216 + vertical.at(-1), ...lines];
}

export async function measureToolbar(browser, url) {
  const count = 10;
  const page = await browser.newPage({
    viewport: { width: 164, height: count * 66 },
    deviceScaleFactor: 3,
    colorScheme: 'dark',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(url + '/test/reference.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.addStyleTag({
      content: `body{margin:0;background:#000}
     section{height:66px;display:flex;align-items:center;justify-content:flex-end;padding-right:16px}`,
    });
    await page.evaluate(async (n) => {
      const { GlassToolbar } = await import('/src/liquid-glass.js');
      const list = [];
      for (let i = 0; i < n; i++) {
        const host = document.createElement('section');
        host.innerHTML = `<div><div data-lg-tools="folders"><button aria-label="New"></button>
        <button aria-label="Edit" style="width:66px"></button></div>
        <div data-lg-tools="notes"><button aria-label="More"></button></div></div>`;
        document.body.append(host);
        list.push(new GlassToolbar(host.firstChild, { theme: 'dark' }));
      }
      await document.fonts.ready;
      window.draw = (poses) => {
        for (const [i, { phase, age, pull }] of poses.entries()) {
          const b = list[i];
          b.finish();
          b.show(phase === 'folders' || phase === 'split' ? 'folders' : 'notes', { immediate: true });
          if (phase === 'folders' || phase === 'notes') continue;
          b.start(b.byName.get('folders'), b.byName.get('notes'));
          b.phase = phase;
          b.fraction = pull;
          b.sample(age);
        }
        return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      };
    }, count);
    const samples = [];
    for (let j = 0; j < frames.length; j += count) {
      const group = phases.slice(j, j + count);
      await page.evaluate((poses) => window.draw(poses), group);
      const im = PNG.sync.read(await page.screenshot());
      assert.equal(im.width, 164 * 3);
      for (let i = 0; i < group.length; i++) samples.push(scan(im, i, frames[j + i][0]));
    }
    // Measure the translated list itself in the comparison page.
    await page.setViewportSize({ width: 1280, height: 960 });
    await page.goto(url + '/demo/phone.html');
    await page.waitForSelector('body[data-ready]');
    await page.click('[data-key="toolbar"]');
    const positions = await page.frames()[1].evaluate(
      async (ticks) => {
        const cues = await (await fetch('/demo/phone-cues.json')).json();
        return ticks.map((t) => {
          window.trial.seek('toolbar', t / 600, cues);
          const scene = document.querySelector('#entries');
          const rect = scene.getBoundingClientRect();
          return [t, +((rect.left / rect.width) * 1126).toFixed(4)];
        });
      },
      pushes.flat().map(([t]) => t)
    );
    const result = {
      toolbar: compareToolbar(samples),
      follow: followError(),
      push: pushError(positions),
      positions,
      samples,
    };
    const {
      toolbar: { total, cycles },
      push,
      follow,
    } = result;
    console.log('Toolbar recording', JSON.stringify({ total, cycles, push, follow }));
    assert.deepEqual(errors, []);
    assert(total.bounds.mae < 0.6 && total.width.mae < 1.9);
    assert(cycles[5].width.mae < 1.5 && cycles[5].width.max < 8);
    assert(push.mae < 0.4 && push.max < 1);
    for (const { direct, filtered } of follow)
      assert(filtered.mae < 0.4 && filtered.mae < direct.mae * 0.3);
    return result;
  } finally {
    await page.close();
  }
}
