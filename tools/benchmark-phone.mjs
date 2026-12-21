// Real touch activation in the local, offline comparison. No user videos.
// Count callback intervals from pointerdown, including the pre-menu lift.
import { browsers } from './browsers.mjs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const local = pathToFileURL(resolve('dist/LiquidGlass-phone.html')).href;
await mkdir('.test-output', { recursive: true });
await browsers(async (browser, key) => {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 960 },
    colorScheme: 'dark',
    hasTouch: true,
    offline: true,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(local);
  await page.waitForSelector('body[data-ready]');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(220);
  const f = page.frames()[1];

  await page.click('#live');
  await f.waitForSelector('#more');
  await f.waitForTimeout(650);
  await f.evaluate(() => {
    const host = document.querySelector('#more');
    window.moments = [];
    let live, last, seq;
    const start = (name) => {
      const base = performance.now();
      last = base;
      seq = { name, at: base, frames: [] };
      moments.push(seq);
      const step = (t) => {
        if (!live) return;
        if (t > last) {
          seq.frames.push(+(t - last).toFixed(2));
          last = t;
        }
        requestAnimationFrame(step);
      };
      live = true;
      requestAnimationFrame(step);
    };
    host.addEventListener('pointerdown', () => start('down'));
    host.addEventListener('glassbeforeopen', () => {
      seq.toOpen = +(performance.now() - seq.at).toFixed(2);
    });
    for (const name of ['glassopen', 'glassclose'])
      host.addEventListener(name, () => {
        if (seq) {
          seq.duration = +(performance.now() - seq.at).toFixed(2);
          live = false;
        }
      });
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') start('close');
      },
      true
    );
  });
  for (let i = 0; i < 3; i++) {
    await f.tap('#more');
    await f.waitForFunction(
      (n) => window.moments.length === n && window.moments.at(-1).duration,
      2 * i + 1
    );
    await f.waitForTimeout(210);
    await page.keyboard.press('Escape');
    await f.waitForFunction(
      (n) => window.moments.length === n && window.moments.at(-1).duration,
      2 * i + 2
    );
    await f.waitForTimeout(210);
  }

  const runs = await f.evaluate(() => window.moments);
  assert.deepEqual(errors, []);
  assert.equal(runs.length, 6);
  const report = {
    version: browser.version(),
    runs: runs.map(({ name, frames, duration, toOpen }) => {
      const ordered = [...frames].sort((a, b) => a - b);
      const q = (p) => ordered[Math.round((ordered.length - 1) * p)];
      const r = {
        name,
        duration,
        toOpen,
        median: q(0.5),
        p95: q(0.95),
        max: q(1),
        over40: frames.filter((n) => n > 40).length,
        frames,
      };
      assert(ordered.length > 0 && duration > 0);
      return r;
    }),
  };
  console.table(report.runs.map(({ frames, ...values }) => values));
  const suffix = process.env.GLASS_BENCH_NAME?.replace(/[^a-z0-9-]/g, '') || 'current';
  await writeFile(
    '.test-output/' + key + '-tap-benchmark-' + suffix + '.json',
    JSON.stringify(report, null, 2) + '\n'
  );
  await page.close();
});
