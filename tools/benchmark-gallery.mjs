// Compare the working tree with an already-local revision. No app server,
// account, stored browser settings or real gallery media are used.
// node tools/benchmark-gallery.mjs --base=9e69841 [--separate | --dense]
// --library substitutes only the two LiquidGlass runtime assets in memory.
// --panes opens both sidebars. --rim compares the same two panels with
// and without the local colour on the current panel material.
// --compare=DIR substitutes only app.js, glass-ui.js and glass-ui.css to
// compare two local versions of the UI with identical runtime assets.
// --sidebar=authors or --sidebar=tags scrolls 20,000 synthetic rows.
// --jpeg serves raster thumbnails encoded once before the first run.
import { startTrace, finishTrace, displayWindow } from './compositor-trace.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import {
  galleryFixture,
  galleryJpegs,
  galleryOrigin,
  galleryWeb,
  routeGallery,
} from './gallery-fixture.mjs';
import { galleryRuntime } from './gallery-runtime.mjs';

const { values } = parseArgs({
  options: {
    base: { type: 'string', default: 'HEAD' },
    compare: { type: 'string' },
    channel: { type: 'string', default: 'chrome' },
    runs: { type: 'string', default: '3' },
    width: { type: 'string', default: '2114' },
    height: { type: 'string', default: '977' },
    dpr: { type: 'string', default: '1' },
    separate: { type: 'boolean' },
    dense: { type: 'boolean' },
    experimental: { type: 'boolean' },
    library: { type: 'boolean' },
    native: { type: 'boolean' },
    panes: { type: 'boolean' },
    sidebar: { type: 'string' },
    rim: { type: 'boolean' },
    jpeg: { type: 'boolean' },
  },
});
const { channel, separate, dense, experimental, library, native, rim, compare } = values;
const sidebar = values.sidebar;
const sideRows = 20000;
const base = rim ? 'plain' : compare ? 'before' : values.base;
const panes = rim || values.panes;
const viewport = { width: Number(values.width), height: Number(values.height) };
const runs = Number(values.runs),
  deviceScaleFactor = Number(values.dpr);
assert.ok(/^(HEAD|[0-9a-f]{7,40})$/.test(values.base));
assert.ok(!rim || (!library && values.base === 'HEAD'), '--rim uses the working tree');
assert.ok(!compare || (!library && !rim && values.base === 'HEAD'), '--compare uses the working tree');
assert.ok(!panes || viewport.width > 970, 'Two sidebars require a desktop viewport');
assert.ok(
  !sidebar || (['authors', 'tags'].includes(sidebar) && viewport.width > 970),
  'Use authors or tags on desktop'
);
assert.ok(Number.isInteger(runs) && runs > 0);
assert.ok(Number.isFinite(deviceScaleFactor) && deviceScaleFactor > 0);
const cache = new Map();
function readBase(name) {
  if (rim || compare) {
    if (!cache.has(name)) {
      const dir =
        compare && ['app.js', 'glass-ui.js', 'glass-ui.css'].includes(name) ? compare : galleryWeb;
      let asset = readFileSync(join(dir, name));
      if (rim && name === 'glass-ui.css') {
        asset = asset.toString() + '\n.lg-panel-optics::before{content:none!important}';
      }
      cache.set(name, asset);
    }
    return cache.get(name);
  }
  if (!cache.has(name))
    cache.set(
      name,
      execFileSync('git', ['show', base + ':web/' + name], {
        cwd: galleryWeb,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
      })
    );
  return cache.get(name);
}

const runtime = library && (await galleryRuntime());
const candidate = library ? 'library' : 'working';

// Synthesize one requested page at a time. An enormous mock array or file
// cache would measure fixture overhead instead of the virtual list.
function fixture() {
  const f = galleryFixture();
  const settings = f.data('/api/settings').settings;
  if (panes) settings.rightOpen = true;
  settings.overlayInfo = !separate;
  if (dense) settings.cardWidth = 148;
  const data = f.data;
  const authors = data('/api/authors').authors;
  f.data = (url, ...args) => {
    const { pathname, searchParams: q } = new URL(url);
    if (sidebar && pathname === '/api/authors') {
      return {
        authors: Array.from({ length: sideRows }, (_, i) => {
          const author = authors[i % authors.length];
          return {
            ...author,
            author_id: String(i + 3001),
            name: author.name + ' ' + i,
            count: sideRows - i,
          };
        }),
      };
    }
    if (sidebar && pathname === '/api/tags') {
      return {
        tags: Array.from({ length: sideRows }, (_, i) => ({
          tag: '风景 ' + i,
          count: sideRows - i,
          own: sideRows - i,
        })),
        groups: [],
        special: { unrated: 0, untagged: 0, ratings: {} },
      };
    }
    if (pathname !== '/api/records') return data(url, ...args);
    const templates = data('/api/records').items;
    const offset = Number(q.get('offset')),
      limit = Number(q.get('limit') || 160),
      total = 480000;
    const items = Array.from({ length: Math.min(limit, total - offset) }, (_, i) => {
      const index = offset + i;
      const card = {
        ...templates[index % templates.length],
        pid: String(10000 + index),
        bid: String(900001 + index),
      };
      if (dense) {
        card.tags = ['风景', '画作', '日出'];
        card.bookmark_tags = [...card.bookmark_tags, '春末夏初的果园', '晴朗'];
      }
      return card;
    });
    return { items, total };
  };
  return f;
}

const round = (n) => Number(n.toFixed(1));
function measures(events) {
  const mark = (name) => events.find((e) => e.name === name).ts;
  // Skip gesture startup, finger-up and any frames after the stop.
  const start = mark('grid-start') + 250000,
    end = mark('grid-end') - 200000;
  const result = {};
  for (const [key, event] of [
    ['draw', 'Display::DrawAndSwap'],
    ['present', 'Display::FrameDisplayed'],
  ]) {
    const { fps, p95ms, maxMs } = displayWindow(events, start, end, event);
    assert.ok(p95ms != null, 'Too few compositor samples for ' + event);
    result[key + 'Fps'] = fps;
    result[key + 'P95ms'] = p95ms;
    result[key + 'MaxMs'] = maxMs;
  }
  return result;
}
async function run(browser, source, covers) {
  const page = await browser.newPage({
    viewport,
    deviceScaleFactor,
    colorScheme: 'dark',
    serviceWorkers: 'block',
    offline: true,
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // Use exactly the same app shell on both sides of a library comparison.
  const loaded = new Set();
  const readCandidate = library
    ? (name) => {
        if (!runtime.has(name)) return readBase(name);
        loaded.add(name);
        return runtime.get(name);
      }
    : undefined;
  await routeGallery(page, fixture(), errors, source === candidate ? readCandidate : readBase);
  try {
    if (covers) {
      await page.route(galleryOrigin + '/api/thumb/**', (route) => {
        const id = Number(new URL(route.request().url()).pathname.split('/')[3]);
        return route.fulfill({ contentType: 'image/jpeg', body: covers[id % covers.length] });
      });
    }
    await page.goto(galleryOrigin);
    await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth);
    if (covers)
      assert.equal(
        await page
          .locator('.card img')
          .first()
          .evaluate((el) => el.naturalWidth),
        384
      );
    if (library && source === candidate) assert.deepEqual(loaded, new Set(runtime.keys()));
    if (sidebar === 'tags') await page.locator('#sideTabs [data-panel=tags]').click();
    if (sidebar)
      await page.waitForFunction(
        ([type, count]) =>
          state.sidePanel === type &&
          sidebarView.items.length === count &&
          sidebarView.items[0].kind === type.slice(0, -1),
        [sidebar, sideRows]
      );
    const grid = page.locator(sidebar ? '#sideList' : '.grid-wrap');
    const at = async (y) =>
      grid.evaluate((el, y) => {
        el.scrollTop = y;
      }, y);
    await page.evaluate(() => document.fonts.ready);
    await at(640);
    await page.waitForTimeout(900);
    const { x, y, height, width } = await grid.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const gesture = (distance) =>
      cdp.send('Input.synthesizeScrollGesture', {
        x: Math.round(x + width / 2),
        y: Math.round(y + height / 2),
        yDistance: -distance,
        speed: 1600,
        gestureSourceType: 'mouse',
        preventFling: true,
      });
    await gesture(640);
    await at(640);
    await page.waitForTimeout(480);
    const before = await grid.evaluate((el) => el.scrollTop);
    const mode = await page.evaluate(() => ({
      glass: !!document.querySelector('.toolbar [data-glass-pane]'),
      sides: document.querySelectorAll('.side:not(.collapsed)').length,
      panels: document.querySelectorAll('.side.lg-panel:not(.collapsed)').length,
      // Count host-sized filters separately from the neighbouring rim.
      // Both versions still have the same number of GlassPanel instances.
      sideFilters: [...document.querySelectorAll('.side.lg-panel:not(.collapsed)')].map((el) => {
        const effects = getComputedStyle(el).backdropFilter;
        return effects.includes('url(') ? 'lens' : effects === 'none' ? 'none' : 'css';
      }),
      gridWidth: document.querySelector('.grid-wrap').clientWidth,
      rims: [...document.querySelectorAll('.app-body > .lg-panel-optics')].filter((s) => {
        // A collapsed host leaves its anchor layer mounted at zero size.
        if (!s.offsetWidth || !s.offsetHeight) return false;
        const css = getComputedStyle(s, '::before');
        return css.content !== 'none' && css.maskImage !== 'none' && css.backdropFilter !== 'none';
      }).length,
      overlay: document.body.classList.contains('overlay-info'),
      tags: document.querySelectorAll('.grid .card-tag').length,
      hdr: matchMedia('(dynamic-range: high)').matches,
    }));
    assert.ok(mode.glass && mode.tags && mode.overlay === !separate);
    if (panes) assert.equal(mode.sides, 2);
    if (rim) assert.equal(mode.rims, source === candidate ? 2 : 0);
    await startTrace(cdp);
    await page.evaluate((sidebar) => {
      if (sidebar) {
        // Count synchronous update time (including forced style/layout)
        // separately from compositor presentation. Only this page is instrumented.
        const paint = paintSidebar,
          render = sidebarItemHtml;
        const times = [];
        let built = 0;
        sidebarItemHtml = (...args) => {
          built++;
          return render(...args);
        };
        paintSidebar = (...args) => {
          const start = performance.now();
          paint(...args);
          times.push(performance.now() - start);
        };
        window.sidebarStats = () => {
          times.sort((a, b) => a - b);
          return {
            sidebar,
            calls: times.length,
            built,
            paintTotalMs: times.reduce((a, b) => a + b, 0),
            paintP95ms: times[Math.ceil(times.length * 0.95) - 1],
          };
        };
      }
      performance.mark('grid-start');
    }, sidebar);
    await gesture(4000);
    await page.evaluate(() => {
      performance.mark('grid-end');
    });
    const stats = measures(await finishTrace(cdp));
    if (sidebar) {
      Object.assign(stats, await page.evaluate(() => window.sidebarStats()));
      assert.ok(stats.calls > 8 && stats.built > 0, 'Sidebar was not repainted');
    }
    const moved = (await grid.evaluate((el) => el.scrollTop)) - before;
    assert.ok(Math.abs(moved - 4000) < 3, 'incomplete scroll: ' + moved);
    assert.deepEqual(errors, []);
    return { source, ...mode, moved, ...stats };
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch({
  channel,
  headless: true,
  ignoreDefaultArgs: ['--force-color-profile=srgb'],
  args: [
    ...(experimental ? ['--enable-experimental-web-platform-features'] : []),
    ...(native ? ['--force-device-scale-factor=' + deviceScaleFactor] : []),
  ],
});
try {
  const { gpu } = await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo');
  console.log(channel, browser.version(), gpu.devices[0].deviceString, viewport, {
    deviceScaleFactor,
    native: !!native,
    experimental: !!experimental,
    jpeg: !!values.jpeg,
    ...(sidebar ? { sidebar, sideRows } : {}),
  });
  const covers = values.jpeg && (await galleryJpegs(browser));
  const all = [];
  for (let i = 0; i < runs; i++) {
    for (const ref of i % 2 ? [candidate, base] : [base, candidate]) {
      const row = await run(browser, ref, covers);
      all.push(row);
      console.log(JSON.stringify(row, (k, v) => (/^(draw|present|paint)/.test(k) ? round(v) : v)));
    }
  }
  for (const ref of [base, candidate]) {
    const rows = all.filter((r) => r.source === ref);
    const median = (key) => {
      const values = rows.map((r) => r[key]).sort((a, b) => a - b);
      return round((values[Math.floor((runs - 1) / 2)] + values[Math.floor(runs / 2)]) / 2);
    };
    console.log(
      'median',
      ref,
      Object.fromEntries(
        [
          'drawFps',
          'drawP95ms',
          'drawMaxMs',
          'presentFps',
          'presentP95ms',
          'presentMaxMs',
          ...(sidebar ? ['calls', 'built', 'paintTotalMs', 'paintP95ms'] : []),
        ].map((k) => [k, median(k)])
      )
    );
  }
} finally {
  await browser.close();
}
