// Local rAF timing and CPU probes. These are not presentation FPS.
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const { url, server } = await serve();
const output = '.test-output/';
await mkdir(output, { recursive: true });
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({ viewport: { width: 412, height: 812 }, deviceScaleFactor: 2 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.stack));
    try {
      await page.goto(url + '/test/blank.html');
      await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
      await page.addStyleTag({
        content: `body{margin:0;height:100vh;background:repeating-linear-gradient(125deg,#9852d0,#d57883 80px,#8bcaa9 130px,#61a2e5 260px,#9852d0 400px)}
     #source{margin:44px 24px;border-radius:50%;border:none;width:52px;height:52px;background:#ffffff50}
     #pair{position:absolute;top:364px;left:44px;width:312px;height:124px}
     #pair button{position:absolute;top:30px;left:48px;width:115px;height:64px;border-radius:999px;border:0;background:transparent}
     #pair button+button{left:195px;width:64px}`,
      });
      const result = await page.evaluate(async () => {
        const { GlassMenu, GlassGroup, GlassToolbar } = await import('/src/liquid-glass.js');
        const { makeMaps } = await import('/src/optics.js');
        const { cssContour } = await import('/src/contour.js');
        const frame = () => new Promise((cb) => requestAnimationFrame(cb));
        const round = (n) => Number(n.toFixed(2));
        const summary = (s) => {
          const sorted = [...s].sort((a, b) => a - b);
          const q = (f) =>
            round(sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))] || 0);
          return {
            n: s.length,
            median: q(0.5),
            p95: q(0.95),
            max: q(1),
            sum: round(s.reduce((v, n) => v + n, 0)),
          };
        };
        const results = {};
        const bodies = [
          [
            'menu',
            186,
            '<button>复制</button><button>收藏</button><button>另存为</button><hr><button>删除</button>',
          ],
          ['popup', 358, '<div style="height:500px"><h2>查看选项</h2><button>应用</button></div>'],
        ];
        document.body.innerHTML = '<button id="source">•••</button><div hidden id="panel"></div>';
        const panel = document.querySelector('#panel');
        const source = document.querySelector('#source');
        await document.fonts.ready;
        for (let i = 0; i < 10; i++) await frame();
        for (const [name, width, body] of bodies) {
          panel.innerHTML = body;
          const menu = new GlassMenu(source, panel, {
            width,
            mode: name === 'menu' ? 'menu' : 'popover',
          });
          await frame();
          await frame();
          const surface = menu.surface;
          const draw = surface.draw.bind(surface);
          const costs = [];
          surface.draw = () => {
            const started = performance.now();
            draw();
            costs.push(performance.now() - started);
          };
          for (const pass of ['cold', 'close', 'repeat', 'retract']) {
            const intervals = [];
            costs.length = 0;
            let start = await frame();
            if (pass === 'cold' || pass === 'repeat') menu.open();
            else menu.close();
            while (surface.raf) {
              const t = await frame();
              intervals.push(t - start);
              start = t;
              if (intervals.length > 240) throw Error('menu did not settle');
            }
            results[name + '-' + pass] = { draw: summary(costs), raf: summary(intervals) };
          }
          menu.destroy();
          panel.innerHTML = '';
        }
        const pair = document.createElement('div');
        pair.id = 'pair';
        pair.innerHTML = '<button>添加相册</button><button>+</button>';
        document.body.append(pair);
        const item = pair.children[1];
        const group = new GlassGroup(pair, { spacing: 23 });
        const intervals = [],
          costs = [];
        let t0 = await frame();
        for (let i = 0; i < 46; i++) {
          const t = performance.now();
          item.style.left = 203 - i + 'px';
          group.refresh();
          costs.push(performance.now() - t);
          const next = await frame();
          intervals.push(next - t0);
          t0 = next;
        }
        results.fusion = { draw: summary(costs), raf: summary(intervals) };
        group.destroy();
        pair.remove();
        await frame();
        // Reproducible, unique geometries, so these runs always miss the LRU.
        for (const [name, width, height, dpr] of [
          ['button', 148, 52, 2],
          ['compact', 252, 206, 0.78],
          ['panel', 358, 560, 1.5],
        ]) {
          const times = [];
          for (let i = 0; i < 16; i++) {
            const w = width + i,
              h = height,
              corner = cssContour(w, h, 33);
            const t = performance.now();
            makeMaps(w, h, corner.span, 17, dpr, false, corner.power);
            times.push(performance.now() - t);
            if (i % 2) await frame();
          }
          results[name + '-maps'] = { draw: summary(times) };
        }
        // Drive the real bar at fixed times independently of frame jitter.
        const host = document.createElement('div');
        host.style.cssText = 'position:absolute;right:32px;top:120px';
        host.innerHTML = `<div data-lg-tools="home"><button aria-label="New"></button><button style="width:66px">编辑</button></div>
          <div data-lg-tools="entry"><button aria-label="More">•••</button></div>`;
        document.body.append(host);
        const bar = new GlassToolbar(host, { theme: 'dark' });
        await document.fonts.ready;
        await frame();
        for (const [mode, ms] of [
          ['merge', 490],
          ['split', 630],
        ]) {
          const draw = [],
            raf = [];
          bar.show(mode === 'merge' ? 'entry' : 'home', { immediate: true });
          bar.start(bar.byName.get('home'), bar.byName.get('entry'));
          bar.phase = mode;
          bar.fraction = mode === 'split' ? 1 : 0;
          let last = await frame();
          for (let i = 0; i < ms * 0.06; i++) {
            const now = performance.now();
            bar.sample(i * (1000 / 60));
            draw.push(performance.now() - now);
            const t = await frame();
            raf.push(t - last);
            last = t;
          }
          results['toolbar-' + mode] = { draw: summary(draw), raf: summary(raf) };
          bar.finish();
          await frame();
        }
        bar.destroy();
        host.remove();
        return results;
      });
      assert.deepEqual(errors, []);
      const rows = Object.fromEntries(
        Object.entries(result).map(([name, s]) => [
          name,
          [
            s.draw.n,
            s.draw.median,
            s.draw.p95,
            s.draw.max,
            s.draw.sum,
            s.raf?.median,
            s.raf?.p95,
            s.raf?.max,
          ],
        ])
      );
      console.log('CPU: n / median / p95 / max / total, rAF: median / p95 / max (ms)');
      console.table(rows);
      const suffix = process.env.GLASS_BENCH_NAME?.replace(/[^a-z0-9-]/g, '') || 'current';
      await writeFile(
        output + key + '-motion-benchmark-' + suffix + '.json',
        JSON.stringify({ version: browser.version(), result }, null, 2)
      );
    } finally {
      await page.close();
    }
  });
} finally {
  server.close();
}
