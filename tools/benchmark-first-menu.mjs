// Isolate font loading, layout and compositor work on the first interaction.
// Every observation uses a fresh, isolated browser context and local assets.
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
const title = '复制收藏另存为删除';
const variants = ['default', 'system', 'preloaded', 'full'];
const rounds = 3;
async function measure(browser, variant) {
  const p = await browser.newPage({ viewport: { width: 412, height: 812 }, deviceScaleFactor: 2 });
  try {
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '/test/blank.html');
    await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await p.addStyleTag({
      content: `
      body{margin:0;height:100vh;background:repeating-linear-gradient(125deg,#9852d0,#d57883 80px,#8bcaa9 130px,#61a2e5 260px,#9852d0 400px)}
      #source{margin:44px 24px;border-radius:50%;border:none;width:52px;height:52px;background:#ffffff50}
      ${variant === 'system' ? ':root{--lg-font:sans-serif}' : variant === 'full' ? ':root{--lg-font:"LiquidGlass SC Extended",sans-serif}' : ''}`,
    });
    const result = await p.evaluate(
      async ({ variant, title }) => {
        const { GlassMenu } = await import('/src/liquid-glass.js');
        const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
        const long = [];
        const observer = new PerformanceObserver((list) => long.push(...list.getEntries()));
        observer.observe({ entryTypes: ['longtask'] });
        document.body.innerHTML =
          '<button id="source">•••</button><div hidden id="panel"><button>复制</button><button>收藏</button><button>另存为</button><hr><button>删除</button></div>';
        const menu = new GlassMenu(document.querySelector('#source'), document.querySelector('#panel'), {
          width: 186,
        });
        const round = (n) => +n.toFixed(1);
        const events = {};
        if (variant === 'preloaded') {
          const t = performance.now();
          await document.fonts.load('500 16px "LiquidGlass SC"', title);
          events.preloadMs = round(performance.now() - t);
        }
        await document.fonts.ready;
        for (let i = 0; i < 10; i++) await frame();
        for (const name of ['loading', 'loadingdone', 'loadingerror']) {
          document.fonts.addEventListener(name, () => (events[name] = round(performance.now() - start)));
        }
        let last = await frame();
        const start = performance.now();
        menu.open();
        const setup = performance.now() - start;
        const intervals = [];
        while (menu.surface.raf) {
          const now = await frame();
          intervals.push(round(now - last));
          last = now;
          if (intervals.length > 150) throw Error('did not settle');
        }
        await document.fonts.ready;
        for (let i = 0; i < 3; i++) await frame();
        observer.disconnect();
        const resources = performance
          .getEntriesByType('resource')
          .filter((r) => r.name.endsWith('.woff2'))
          .map((r) => ({
            file: r.name.split('/').at(-1),
            bytes: r.decodedBodySize,
            ms: round(r.duration),
          }));
        menu.destroy();
        return {
          variant,
          setup: round(setup),
          max: Math.max(...intervals),
          over40: intervals.filter((n) => n > 40).length,
          intervals,
          events,
          resources,
          long: long
            .filter((e) => e.startTime >= start - 1)
            .map((e) => [round(e.startTime - start), round(e.duration)]),
        };
      },
      { variant, title }
    );
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await p.close();
  }
}
try {
  const all = new Map();
  for (let r = 0; r < rounds; r++)
    for (let i = 0; i < variants.length; i++) {
      const v = variants[(r + i) % variants.length];
      await browsers(async (browser, key) => {
        if (!all.has(key)) all.set(key, { version: browser.version(), runs: [] });
        const { runs } = all.get(key);
        const row = await measure(browser, v);
        runs.push(row);
        console.log(
          key,
          v,
          row.max,
          row.events,
          row.long,
          row.resources.map((r) => r.file)
        );
      });
    }
  const suffix = process.env.GLASS_BENCH_NAME?.replace(/[^a-z0-9-]/g, '') || 'current';
  for (const [key, result] of all)
    await writeFile(
      '.test-output/' + key + '-first-menu-' + suffix + '.json',
      JSON.stringify(result, null, 2)
    );
} finally {
  server.close();
}
