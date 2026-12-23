// Isolate font loading, layout and compositor work on the first interaction.
// Every observation uses a fresh browser process and local assets. With
// GLASS_BENCH_TRACE=1 keep the same menu for two additional open cycles.
// Use "display" for the same test without GPU or DevTools instrumentation.
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { compareSources } from './benchmark-source.mjs';
import { benchmarkPrewarm, warmEnabled } from './benchmark-prewarm.mjs';
import { startTrace, finishTrace, summarizeLoadingTrace } from './compositor-trace.mjs';
import { summarizeMenuTrace } from './menu-trace.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

await mkdir('.test-output', { recursive: true });
const title = '复制收藏另存为删除';
const timing = process.env.GLASS_BENCH_TRACE === 'display';
const profile = timing || process.env.GLASS_BENCH_TRACE === '1';
const click = profile && process.env.GLASS_BENCH_INPUT === 'click';
const skia = profile && !timing && process.env.GLASS_BENCH_SKIA === '1';
const native = process.env.GLASS_BENCH_NATIVE === '1';
const deviceScaleFactor = Number(process.env.GLASS_BENCH_DPR ?? 2);
assert(Number.isFinite(deviceScaleFactor) && deviceScaleFactor > 0);
const base = process.env.GLASS_BENCH_BASE;
assert(!base || profile, 'GLASS_BENCH_BASE requires GLASS_BENCH_TRACE=1 or display');
const colorScheme = process.env.GLASS_BENCH_THEME ?? 'light';
assert(['dark', 'light'].includes(colorScheme));
const precompile = process.env.GLASS_BENCH_PRECOMPILE === '1';
const catalog = process.env.GLASS_BENCH_CATALOG === '1';
assert(!catalog || (warmEnabled && click), 'Catalogue trials require loading and click tracing');
const abortMs =
  process.env.GLASS_BENCH_ABORT_MS == null ? undefined : Number(process.env.GLASS_BENCH_ABORT_MS);
assert(!warmEnabled || (profile && !base), 'GLASS_BENCH_WARM needs tracing and a single version');
assert(!precompile || warmEnabled, 'Set GLASS_BENCH_WARM=1 to compare browser precompilation');
assert(abortMs == null || (warmEnabled && Number.isFinite(abortMs) && abortMs >= 0));
const compare = compareSources(base);
const variants = warmEnabled
  ? ['control', 'prewarm', ...(precompile ? ['precompile'] : [])]
  : compare
    ? [base, 'working']
    : profile
      ? ['default']
      : ['default', 'system', 'preloaded', 'full'];
const rounds = Number(process.env.GLASS_BENCH_RUNS ?? 3);
assert(Number.isInteger(rounds) && rounds > 0);
const suffix =
  process.env.GLASS_BENCH_NAME?.replace(/[^a-z0-9-]/g, '') ||
  (catalog ? 'catalog-' : warmEnabled ? 'loading-' : '') +
    (timing ? 'display-' : '') +
    (click ? 'click' : profile ? 'profile' : 'current');
const { server, url } = await serve();
async function measure(browser, variant, file) {
  const p = await browser.newPage({
    viewport: catalog ? { width: 1200, height: 810 } : { width: 412, height: 812 },
    deviceScaleFactor,
    colorScheme,
  });
  try {
    const errors = [];
    if (compare) await compare(p, url, variant);
    p.on('pageerror', (e) => errors.push(e.message));
    if (!catalog) {
      await p.goto(url + '/test/blank.html');
      await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
      await p.addStyleTag({
        content: `
      body{margin:0;height:100vh;background:repeating-linear-gradient(125deg,#9852d0,#d57883 80px,#8bcaa9 130px,#61a2e5 260px,#9852d0 400px)}
      #source{margin:44px 24px;border-radius:50%;border:none;width:52px;height:52px;background:#ffffff50}
      ${variant === 'system' ? ':root{--lg-font:sans-serif}' : variant === 'full' ? ':root{--lg-font:"LiquidGlass SC Extended",sans-serif}' : ''}`,
      });
    }
    const cdp = profile && (await p.context().newCDPSession(p));
    let loading;
    if (warmEnabled)
      await p.exposeFunction('prepareMenu', async () => {
        loading = await benchmarkPrewarm(p, {
          enabled: variant === 'prewarm',
          surfaces: catalog ? ['menu', 'sheet'] : ['menu'],
          catalog,
          abortMs,
        });
        if (abortMs == null) assert.equal(loading.prewarmed, variant === 'prewarm');
      });
    if (click)
      await p.exposeFunction('pressMenuSource', () =>
        p.locator(catalog ? '#menu-more' : '#source').click({ delay: 62 })
      );
    if (catalog) {
      // Only wrap the demo's loading hook. Its own modal, control tree,
      // SVG icons and handlers remain mounted for the measured clicks.
      await p.route(url + '/src/prewarm.js', (route) =>
        route.fulfill({
          contentType: 'text/javascript',
          body: 'export const prewarmGlass = () => window.prepareMenu()',
        })
      );
    }
    if (profile) await startTrace(cdp, { raster: !timing, timeline: !timing, skia });
    if (catalog) {
      await p.goto(url + '/?prewarm=1#components');
      await p.waitForFunction(() => !document.querySelector('.loading-screen'));
      assert(loading, 'Demo did not run the loading hook');
    }
    const result = await p.evaluate(
      async ({ variant, title, profile, click, catalog }) => {
        const { GlassMenu, controlFor } = await import('/src/liquid-glass.js');
        const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
        const long = [];
        const observer = new PerformanceObserver((list) => long.push(...list.getEntries()));
        observer.observe({ entryTypes: ['longtask'] });
        let menu;
        if (catalog) menu = controlFor(document.querySelector('#menu-more'));
        else {
          document.body.innerHTML =
            '<button id="source">•••</button><div hidden id="panel"><button>复制</button><button>收藏</button><button>另存为</button><hr><button>删除</button></div>';
          menu = new GlassMenu(document.querySelector('#source'), document.querySelector('#panel'), {
            width: 186,
          });
        }
        const round = (n) => +n.toFixed(1);
        const events = {};
        if (variant === 'preloaded') {
          const t = performance.now();
          await document.fonts.load('500 16px "LiquidGlass SC"', title);
          events.preloadMs = round(performance.now() - t);
        }
        await document.fonts.ready;
        for (let i = 0; i < 10; i++) await frame();
        if (profile) {
          if (!catalog && window.prepareMenu) await window.prepareMenu();
          const draw = menu.surface.draw.bind(menu.surface);
          menu.surface.draw = (...args) => {
            performance.mark('glass-draw-begin');
            const value = draw(...args);
            performance.mark('glass-draw-end');
            return value;
          };
          const passes = ['cold', 'second', 'third'];
          const open = menu.open.bind(menu);
          for (const pass of passes) {
            await frame();
            // Begin sampling inside open even when the trigger is a real
            // press. Waiting on the automation round-trip can miss frames.
            let started;
            const ready = new Promise((resolve) => (started = resolve));
            menu.open = (...args) => {
              performance.mark(pass + '-open');
              open(...args);
              performance.mark(pass + '-setup');
              started();
            };
            let pressed;
            if (click) {
              menu.host.addEventListener('pointerdown', () => performance.mark(pass + '-down'), {
                once: true,
                capture: true,
              });
              pressed = window.pressMenuSource().then(() => {
                if (!menu.opened) throw Error('Trigger failed to open the menu');
              });
              await Promise.race([ready, pressed]);
            } else menu.open();
            let count = 0;
            while (menu.surface.raf) {
              await frame();
              performance.mark('glass-callback');
              if (++count > 200) throw Error('did not settle');
            }
            performance.mark(pass + '-rest');
            for (let i = 0; i < 5; i++) await frame();
            performance.mark(pass + '-end');
            if (pressed) await pressed;
            menu.close({ immediate: true, restore: false });
            for (let i = 0; i < 10; i++) await frame();
          }
          observer.disconnect();
          menu.destroy();
          return passes;
        }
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
      { variant, title, profile, click, catalog }
    );
    assert.deepEqual(errors, []);
    if (profile) {
      const traceEvents = await finishTrace(cdp, file);
      const { gpu } = await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo');
      return {
        file,
        source: compare || warmEnabled ? variant : 'working',
        colorScheme,
        catalog,
        ...(loading && {
          loading: { ...loading, abortMs, ...summarizeLoadingTrace(traceEvents, { timing }) },
        }),
        input: click ? 'click' : 'open',
        trace: timing ? 'display' : 'full',
        skia,
        deviceScaleFactor,
        native,
        device: gpu.devices[0].deviceString,
        backend: gpu.auxAttributes.skiaBackendType,
        passes: result.map((pass) => summarizeMenuTrace(traceEvents, pass, { timing })),
      };
    }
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
      await browsers(
        async (browser, key) => {
          if (!all.has(key)) all.set(key, { version: browser.version(), runs: [] });
          const { runs } = all.get(key);
          const row = await measure(
            browser,
            v,
            '.test-output/' +
              key +
              '-menu-' +
              suffix +
              (compare || warmEnabled ? '-' + v : '') +
              '-' +
              (r + 1) +
              '.json.gz'
          );
          runs.push(row);
          if (profile) {
            console.log(row.file, row.device, row.backend);
            if (row.loading) console.log('Loading', row.loading);
            console.table(row.passes.map(({ intervals, ...stats }) => stats));
            return;
          }
          console.log(
            key,
            v,
            row.max,
            row.events,
            row.long,
            row.resources.map((r) => r.file)
          );
        },
        [
          ...(native ? ['--force-device-scale-factor=' + deviceScaleFactor] : []),
          ...(v === 'precompile' ? ['--enable-skia-graphite-precompilation'] : []),
        ]
      );
    }
  for (const [key, result] of all)
    await writeFile(
      '.test-output/' + key + '-first-menu-' + suffix + '.json',
      JSON.stringify(result, null, 2)
    );
} finally {
  server.close();
}
