// Fixed press and handoff poses. Run with GLASS_BENCH_BASE set to a
// local Git revision whose button and menu behavior should match.
import { mkdir } from 'node:fs/promises';
import { difference } from './rgb-difference.mjs';
import { PNG } from 'pngjs';
import { compareSources } from './benchmark-source.mjs';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import assert from 'node:assert/strict';
const base = process.env.GLASS_BENCH_BASE;
assert(base, 'Set GLASS_BENCH_BASE to a local baseline such as 34aab95');
await mkdir('.test-output', { recursive: true });
const route = compareSources(base),
  { server, url } = await serve();
async function capture(browser, key, source, dpr, theme) {
  const page = await browser.newPage({
    viewport: { width: 510, height: 520 },
    colorScheme: theme,
    deviceScaleFactor: dpr,
  });
  try {
    await route(page, url, source);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '/test/blank.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.addStyleTag({
      content: `
 body{margin:0;background:repeating-linear-gradient(125deg,#46157e,#fc916e 120px,#004a75 260px,#46157e 400px)}
 #holder{height:210px;display:flex;flex-direction:column;align-items:center;justify-content:space-evenly;background:${theme === 'dark' ? '#101010' : '#eeeeee'}}
 #wide,#blue{width:400px;height:52px;font:600 19px/1.3 sans-serif;background:none;color:${theme === 'dark' ? '#999' : '#151515'};border-radius:32px;border:0;padding:0}
 #blue{color:#0088ff}
 #trigger{width:52px;height:52px;border-radius:50%;border:none;position:absolute;bottom:34px;right:44px;background:#ffffff50}`,
    });
    const start = Date.UTC(2026, 10, 1);
    await page.clock.install({ time: new Date(start) });
    await page.clock.pauseAt(new Date(start + 2048));
    await page.evaluate(async (theme) => {
      const { GlassButton, GlassMenu } = await import('/src/liquid-glass.js');
      document.body.innerHTML =
        '<div id="holder"><button id="wide">同一行的文字　只有照到光的地方才变亮</button><button id="blue">编辑菜单 · 更多选项　更多选项　菜单选项</button></div><button id="trigger">•••</button><div hidden id="panel"><button>复制</button><button>收藏</button><button>另存为</button><hr><button>删除</button></div>';
      window.buttons = [
        new GlassButton(wide, { styled: false, theme }),
        new GlassButton(blue, { styled: false, theme, pressStyle: 'accent' }),
      ];
      window.menu = new GlassMenu(trigger, panel, { activation: 'manual', width: 186 });
      await document.fonts.ready;
    }, theme);
    const shots = {};
    async function shot(name, clip) {
      const pic = await page.screenshot({
        clip,
        path: '.test-output/contact-compare-' + [key, dpr, theme, source, name].join('-') + '.png',
      });
      shots[name] = PNG.sync.read(pic).data;
    }
    await page.clock.runFor(320);
    for (const id of ['wide', 'blue', 'trigger']) {
      const b = await page.locator('#' + id).boundingBox(),
        half = b.height / 2;
      await page.mouse.move(b.x + 26, b.y + half);
      await page.mouse.down();
      await page.clock.runFor(96);
      const clip =
        id === 'trigger'
          ? { x: 240, y: 220, width: 270, height: 300 }
          : { x: 25, y: Math.floor(b.y) - 20, width: 460, height: 92 };
      await shot(id, clip);
      if (id === 'trigger') {
        await page.evaluate(() => menu.open());
        for (const t of [16, 19, 23, 32, 35, 43, 64, 112]) {
          await page.evaluate((t) => {
            const s = menu.surface;
            cancelAnimationFrame(s.raf);
            s.raf = 0;
            s.motion.seek(true, t / 1000);
            s.draw();
          }, t);
          await shot('open' + t, clip);
        }
      } else {
        await page.mouse.up();
        await page.clock.runFor(80);
        await shot(id + 'release', clip);
        await page.clock.runFor(1600);
      }
    }
    assert.deepEqual(errors, []);
    return shots;
  } finally {
    await page.close();
  }
}
try {
  await browsers(async (browser, key) => {
    for (const [dpr, theme] of [
      [1, 'light'],
      [1.5, 'dark'],
      [2, 'light'],
      [3, 'dark'],
    ]) {
      const a = await capture(browser, key, base, dpr, theme),
        b = await capture(browser, key, 'working', dpr, theme);
      for (const name of Object.keys(a)) {
        const row = difference(a[name], b[name]);
        console.log(key, dpr, theme, name, row);
        assert(row.mean < 0.14 && row.p99 <= 2 && row.max <= 6, name + ' ' + JSON.stringify(row));
      }
    }
  });
} finally {
  server.close();
}
