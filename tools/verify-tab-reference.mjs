import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
const { selector } = JSON.parse(await readFile('demo/phone-tab.json', 'utf8'));
const mean = (xs) => xs.reduce((a, x) => a + x, 0) / xs.length;
const round = (x) => Math.round(x * 100) / 100;
const rmse = (xs) => round(Math.sqrt(mean(xs.map((x) => x * x))));
const crop = { x: 0, y: 720, width: 375, height: 84 };
// Vertical extents of the *refracted rail*, measured independently of
// the outer lens silhouette in the 3x 17-53-25 recording.
const railEdges = new Map([
  [4436, [709, 28, 205]],
  [6002, [480, 33, 207]],
  [7006, [580, 32, 206]],
  [9003, [318, 33, 207]],
]);
const median = (xs) => xs.sort((a, b) => a - b)[xs.length >> 1];
// The lower rim is measured in raw video pixels, 3 px/pt. Measure the
// web lens by its transformed DOM box, independently of the source curve.
async function exercise(browser, key, url) {
  const p = await browser.newPage({
    viewport: { width: 1360, height: 400 },
    colorScheme: 'dark',
    deviceScaleFactor: 1,
  });
  p.setDefaultTimeout(5000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(url + '/test/blank.html');
  await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
  await p.addStyleTag({ content: 'body{background:#000;padding:110px 0}#bar{margin:auto}' });
  await p.evaluate(async () => {
    const { GlassTabBar } = await import('/src/liquid-glass.js');
    document.body.innerHTML = `<main class="lg-ui"><div id="bar"><div data-lg-rail>
     <button>Today</button><button>Games</button><button>Apps</button>
   </div><input type="search" hidden></div></main>`;
    window.raw = bar.cloneNode(true);
    window.tabs = new GlassTabBar(bar, { selected: 1 });
    await document.fonts.ready;
    window.pose = () => {
      const rect = (el) => el.getBoundingClientRect();
      const a = rect(tabs.plate),
        b = rect(tabs.lookup);
      const r = rect(tabs.rail);
      const j = tabs.material.neck;
      return {
        gap: tabs.rtl ? a.left - b.right : b.left - a.right,
        shown: !j.hidden,
        base: a.width,
        rail: r.width,
        point: [r.x + r.width / 2, r.y + r.height / 2],
        button: rect(tabs.find).width,
      };
    };
  });
  for (const [width, dir, k] of [
    [300, 'ltr', 1.375],
    [343, 'rtl', 1.5],
    [515, 'ltr', 1.375],
    [868, 'rtl', 1.25],
    [1276, 'ltr', 1.375],
  ]) {
    await p.evaluate(
      ({ width, dir, k }) => {
        bar.style.width = width + 'px';
        bar.dir = dir;
        bar.style.setProperty('--lg-scale', k);
        tabs.refresh();
      },
      { width, dir, k }
    );
    const a = await p.evaluate(() => pose());
    assert(!a.shown && a.gap > 4);
    await p.mouse.move(...a.point);
    await p.mouse.down();
    await p.waitForFunction(() => !tabs.tabs.frame && tabs.tabs.pressure.x === 1);
    const b = await p.evaluate(() => pose());
    assert(b.shown && b.base > a.base + 5 && b.gap < a.gap && b.gap >= -1.1, JSON.stringify({ a, b }));
    assert(Math.abs(a.button - b.button) < 0.2);
    await p.mouse.move(a.point[0] + (dir === 'rtl' ? -1 : 1) * (a.rail / 2 + 45), a.point[1] - 9, {
      steps: 4,
    });
    await p.waitForFunction(() => !tabs.tabs.frame);
    const c = await p.evaluate(() => pose());
    assert(c.gap >= -c.button * 0.16, JSON.stringify({ b, c }));
    if (width === 868 || width === 515)
      await p.screenshot({ caret: 'initial', path: '.test-output/' + key + '-join-' + dir + '.png' });
    await p.mouse.up();
    await p.waitForFunction(() => !tabs.tabs.frame && tabs.tabs.pressure.x === 0);
    assert(!(await p.evaluate(() => pose().shown)));
    assert.equal(await p.evaluate(() => tabs.selected), 2);
    await p.click('.lg-tab-find');
    await p.waitForFunction(() => tabs.searching && !tabs.raf);
    assert(!(await p.evaluate(() => pose().shown)));
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => !tabs.searching && !tabs.raf);
  }
  const restored = await p.evaluate(() => {
    tabs.destroy();
    bar.removeAttribute('dir');
    bar.removeAttribute('style');
    return raw.isEqualNode(bar) ? true : bar.outerHTML + ' vs ' + raw.outerHTML;
  });
  assert.equal(restored, true);
  assert.deepEqual(errors, []);
  await p.close();
}

const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({
      viewport: { width: 375, height: 812 },
      deviceScaleFactor: 3,
      colorScheme: 'dark',
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(6000);
    await page.goto(url + '/demo/phone-stage.html');
    await page.waitForFunction(() => window.trial);
    await page.evaluate(async (selector) => {
      window.render = (tick) => trial.seek('tabbar', tick / 600, { tabs: selector });
      render(3500);
      await document.fonts.ready;
    }, selector);
    const prefix = '.test-output/' + key + '-tab-';
    const box = async (tick) =>
      page.evaluate((t) => {
        render(t);
        const b = (sel) => {
          const r = document.querySelector('#appBar ' + sel).getBoundingClientRect();
          return [r.x * 3, (r.y - 720) * 3, r.width * 3, r.height * 3];
        };
        return [b('.lg-tab-plate'), b('[data-glass-selector]'), b('.lg-tab-search')];
      }, tick);
    const shots = [];
    for (const tick of [3500, 4436, 6002, 7006, 9003, 11610]) {
      const rect = await box(tick);
      const { width, height, data } = PNG.sync.read(
        await page.screenshot({ path: prefix + tick + '.png', clip: crop })
      );
      assert(width === 1125 && height === 252);
      const green = (x, y) => data[(y * width + x) * 4 + 1];
      const patch = (x, y = 120) =>
        median(Array.from({ length: 81 }, (_, i) => green(x - 4 + (i % 9), y - 4 + Math.floor(i / 9))));
      // The upper half of the join is unobstructed by feed content.
      const neckLine = (y) => Math.min(...Array.from({ length: 12 }, (_, j) => green(869 + j, y)));
      let yRun = 0;
      while (yRun < 40 && neckLine(119 - yRun) >= 15) yRun++;
      const levels = [285, 340, 378, 552, 604, 824, 878, 920].map((x) => patch(x));
      let inside;
      if (railEdges.has(tick)) {
        const [center, top, bottom] = railEdges.get(tick);
        // Exclude text and specular fringes with a median across columns.
        const edge = (start, end, sign) =>
          median(
            Array.from({ length: 21 }, (_, i) => {
              const x = center - 50 + i * 5;
              const luma = (y) => median(Array.from({ length: 7 }, (_, j) => green(x - 3 + j, y)));
              let best = -Infinity,
                found;
              let previous = luma(start);
              for (let y = start + 1; y < end; y++) {
                const next = luma(y);
                const delta = sign * (next - previous);
                if (delta > best) {
                  best = delta;
                  found = y;
                }
                previous = next;
              }
              return found;
            })
          );
        inside = [edge(24, 44, 1), edge(196, 213, -1)];
        assert(
          Math.abs(inside[0] - top) <= 2 && Math.abs(inside[1] - bottom) <= 2,
          JSON.stringify({ tick, inside, top, bottom })
        );
      }
      shots.push({ tick, rect: rect.map((r) => r.map(round)), levels, neck: yRun, inside });
    }
    const rows = await page.evaluate((selector) => {
      const el = document.querySelector('#appBar [data-glass-selector]');
      return selector.map(([t, c, top, bottom]) => {
        render(t);
        const r = el.getBoundingClientRect();
        return [
          t,
          3 * (r.left + r.width / 2) - c,
          3 * r.height - (bottom - top + 1),
          3 * (r.y - 720) - top,
          bottom - top + 1,
        ];
      });
    }, selector);
    const interior = rows.filter(([t]) => t >= 3660 && t <= 11418);
    const summary = {
      count: rows.length,
      centre: rmse(interior.map((r) => r[1])),
      height: rmse(interior.map((r) => r[2])),
      top: rmse(interior.map((r) => r[3])),
      rigid: rmse(interior.map((r) => 219 - r[4])),
    };
    console.log(key, JSON.stringify(summary), JSON.stringify(shots));
    await writeFile(prefix + 'samples.json', JSON.stringify({ summary, shots, rows }, null, 2) + '\n');
    assert.equal(rows.length, 684);
    assert(summary.centre < 0.75 && summary.height < 2.2 && summary.top < 3.1);
    assert.equal(shots[0].neck, 0);
    assert.equal(shots.at(-1).neck, 0);
    for (const i of [2, 3, 4]) {
      const { levels, neck, rect } = shots[i];
      assert(neck >= 17 && neck <= 26);
      assert(Math.abs(rect[0][2] - 833) < 2 && Math.abs(rect[0][3] - 195) < 2);
      assert(levels[1] >= 44 && levels[3] >= 45 && levels[7] < 30);
    }
    assert(shots[1].levels[1] < shots[4].levels[1] - 5 && shots[1].levels[5] > shots[4].levels[5] + 7);
    assert.deepEqual(errors, []);
    await page.close();
    await exercise(browser, key, url);
  });
} finally {
  server.close();
}
