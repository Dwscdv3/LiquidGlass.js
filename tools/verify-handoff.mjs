import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { demoHandoff } from './demo-handoff.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({ viewport: { width: 412, height: 780 }, deviceScaleFactor: 2 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '/test/blank.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.addStyleTag({
      content: `body{margin:0;min-height:100vh;background:repeating-linear-gradient(124deg,#3177ad,#d86f4f 50px,#e3ad65 155px,#3177ad 280px)}
      #trigger{width:56px;height:56px;padding:0;border-radius:50%;position:absolute;right:44px;bottom:136px;background:none;border:none}`,
    });
    await page.evaluate(async () => {
      const { GlassMenu } = await import('/src/liquid-glass.js');
      document.body.innerHTML =
        '<main class="lg-ui"><button class="lg-button" id="trigger">•••</button><div hidden id="actions"><button>播放</button><button>收藏</button><hr><button>删除</button></div></main>';
      window.menu = new GlassMenu(
        document.querySelector('#trigger'),
        document.querySelector('#actions'),
        { activation: 'manual', width: 196 }
      );
      window.rect = (node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return [x, y, width, height];
      };
    });
    const button = page.locator('#trigger');
    const { x, y, width, height } = await button.boundingBox();
    const report = {};
    for (const [index, dt] of [0.018, 0.045, 0.089, 0.138, 0.25].entries()) {
      await page.mouse.move(x + width / 2, y + height / 2);
      await page.mouse.down();
      await page.mouse.move(x + width / 2 + 29, y + height / 2 - 9);
      // A 60px source at 137.5% grows by 22px before transfer.
      await page.waitForFunction(() => menu.glass.face?.[4] > 5.65 && menu.glass.face?.[0] > 1.34);
      assert(await page.evaluate(() => menu.glass.face[4] < 6.5 && menu.glass.face[5] < 0));
      const sample = await page.evaluate((dt) => {
        const { surface: s, glass: g } = menu;
        const render = (ms) => {
          cancelAnimationFrame(s.raf);
          s.tick(s.time + ms);
          cancelAnimationFrame(s.raf);
          s.raf = 0;
        };
        const delta = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
        const pressed = rect(g.root),
          glow = +g.feedback.light.style.opacity;
        menu.open();
        const start = rect(g.root),
          light = +g.feedback.light.style.opacity;
        let remaining = dt * 1000;
        while (remaining > 0) {
          const step = Math.min(remaining, 1000 / 120);
          render(step);
          remaining -= step;
        }
        const before = rect(s.frame);
        menu.close();
        render(0);
        const closing = rect(s.frame);
        menu.open();
        render(0);
        const back = rect(s.frame);
        menu.close();
        for (let i = 0; i < 100 && menu.visible; i++) render(1000 / 120);
        return {
          dt,
          press: delta(pressed, start),
          width: pressed[2],
          glow,
          light,
          close: delta(before, closing),
          reopen: delta(closing, back),
          settled: !menu.visible,
        };
      }, dt);
      report[index] = sample;
      await page.mouse.up();
      await page.waitForFunction(() => !menu.glass.face);
    }
    await writeFile('.test-output/' + key + '-handoff.json', JSON.stringify(report, null, 2));
    console.table(report);
    for (const sample of Object.values(report)) {
      assert(sample.width > width * 1.15);
      assert(sample.press < 0.02, 'The pressed button snapped before the menu could cover it');
      assert(sample.glow > 0 && sample.glow === sample.light, 'Contact light should survive hand-off');
      assert(
        sample.close < 0.02 && sample.reopen < 0.02,
        'Reversing a menu displaced the visible contour'
      );
      assert(sample.settled);
    }
    await page.evaluate(() => menu.destroy());
    assert.deepEqual(errors, []);
    await page.close();
    console.log(key, 'press, transfer, immediate reversal, reopen and restore OK');
    await demoHandoff(browser, url, key);
  });
} finally {
  server.close();
}
