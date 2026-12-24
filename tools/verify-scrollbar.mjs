import assert from 'node:assert/strict';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';

const { server, url } = await serve();
async function sheetActions(page) {
  const pan = 'pan-y pinch-zoom';
  const fit = 'pinch-zoom';
  await page.evaluate(async () => {
    const { GlassDialog } = await import('/src/liquid-glass.js');
    const dialog = document.createElement('dialog');
    dialog.innerHTML = '<div class="filler"></div>';
    document.body.append(dialog);
    const sheet = (window.sheet = new GlassDialog(dialog));
    window.actions = () => [dialog, sheet.sheet.content].map((el) => getComputedStyle(el).touchAction);
    sheet.show();
  });
  const check = async (bar, action) => {
    await page.waitForFunction((bar) => !!sheet.host.querySelector('.lg-scrollbar') === bar, bar);
    assert.deepEqual(await page.evaluate(() => actions()), [action, action]);
  };
  await check(true, pan);
  const close = () =>
    page.evaluate(async () => {
      sheet.close('', true);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
  await close();
  assert.deepEqual(
    await page.evaluate(() => {
      const retained = !!sheet.host.querySelector('.lg-scrollbar');
      sheet.show();
      return [retained, ...actions()];
    }),
    [true, pan, pan],
    'Reopening the same long sheet invalidated vertical panning'
  );
  await check(true, pan);
  await close();
  // Content can also change while closed. A positive height must always
  // trigger a fresh measurement before the next display.
  await page.evaluate(() => {
    sheet.host.querySelector('.filler').hidden = true;
    sheet.show();
  });
  await check(false, fit);
  await page.evaluate(() => (sheet.host.querySelector('.filler').hidden = false));
  await check(true, pan);
  await page.evaluate(() => (sheet.host.querySelector('.filler').hidden = true));
  await check(false, fit);
  await page.emulateMedia({ forcedColors: 'active' });
  await check(false, pan);
  await page.emulateMedia({ forcedColors: 'none' });
  await check(false, fit);
  await page.evaluate(() => (sheet.host.querySelector('.filler').hidden = false));
  await check(true, pan);
  await close();
  await page.emulateMedia({ forcedColors: 'active' });
  await page.waitForSelector('dialog .lg-scrollbar', { state: 'detached' });
  await page.emulateMedia({ forcedColors: 'none' });
  await page.evaluate(() => sheet.show());
  await check(true, pan);
  await close();
  await page.evaluate(() => {
    sheet.destroy();
    if (sheet.host.querySelector('.lg-scrollbar')) throw Error('A closed sheet leaked its scrollbar');
    sheet.host.remove();
  });
}

try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({
      viewport: { width: 880, height: 680 },
      reducedMotion: 'reduce',
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(5000);
    await page.goto(url + '/test/blank.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.addStyleTag({
      content: `
      body{margin:0;padding:40px}
      #popup{z-index:45}
      .filler {height:1400px;flex:none}
      #collapse{height:220px;width:310px;scroll-padding-top:32px;position:relative;border-radius:22px}
      #dialog{height:390px}
      #sentinel {height:24px;flex:none}
    `,
    });
    await page.evaluate(async () => {
      const { GlassMenu, GlassDialog, GlassCollapse } = await import('/src/liquid-glass.js');
      document.body.className = 'lg-ui';
      document.body.innerHTML = `<button id="open">Open</button>
        <section id="popup" hidden><div id="sentinel">Fixed</div><div class="filler" hidden></div></section>
        <dialog id="dialog"><div class="filler"></div></dialog>
        <div id="collapse"><div class="filler"></div><button data-lg-bar>Bar</button></div>`;
      window.menu = new GlassMenu(document.querySelector('#open'), document.querySelector('#popup'), {
        mode: 'popover',
        width: 340,
        radius: 32,
        transition: 'pull-down',
      });
      window.dialogUI = new GlassDialog(document.querySelector('#dialog'), { kind: 'panel' });
      window.collapseUI = new GlassCollapse(document.querySelector('#collapse'));
      menu.open();
    });
    const box = async (selector) => page.locator(selector).boundingBox();
    const drag = async (selector, port) => {
      const b = await box(selector + ' .lg-scrollbar');
      assert(b, selector + ' missing overlay');
      const x = b.x + b.width / 2,
        y = b.y + 9;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 25, b.y + b.height + 35, { steps: 5 });
      await page.mouse.up();
      await page.waitForFunction((sel) => {
        const el = document.querySelector(sel);
        return el.scrollHeight > el.clientHeight && el.scrollHeight - el.clientHeight - el.scrollTop < 2;
      }, port);
      await page.mouse.move(6, 6);
      const r = await box(selector + ' .lg-scrollbar');
      const t = await box(selector + ' .lg-scroll-thumb');
      assert(
        Math.abs(r.y - b.y) < 1 && Math.abs(t.y + t.height - b.y - b.height) < 1,
        JSON.stringify({ b, r, t })
      );
      assert.equal(await page.locator(selector + ' [data-lg-spot]').count(), 0);
    };
    const rail = '.lg-morph-viewport .lg-scrollbar';
    const before = await box('#sentinel');
    await page.locator('#popup .filler').evaluate((e) => (e.hidden = false));
    await page.waitForSelector(rail);
    await page.waitForFunction(() => document.querySelector('#popup').clientHeight === innerHeight - 20);
    const after = await box('#sentinel');
    assert.equal(before.width, after.width);
    let bar = await box(rail),
      pop = await box('#popup');
    const thumb = await box(rail + ' .lg-scroll-thumb');
    assert(Math.abs(pop.x + pop.width - thumb.x - thumb.width - 6) < 0.1);
    assert(
      Math.abs(bar.y - pop.y - 32) < 0.1 && Math.abs(bar.height - pop.height + 64) < 0.1,
      JSON.stringify({ bar, pop, thumb })
    );
    await page.mouse.move(bar.x + 7, bar.y + 8);
    await page.mouse.wheel(0, 90);
    await page.waitForFunction(() => document.querySelector('#popup').scrollTop > 0);
    await page.locator('#popup').evaluate((el) => (el.scrollTop = 0));
    await drag('.lg-morph-viewport', '#popup');
    await page.locator('#popup .filler').evaluate((e) => (e.hidden = true));
    await page.waitForSelector(rail, { state: 'detached' });
    assert.equal((await box('#sentinel')).width, before.width);
    await page.evaluate(() => menu.close({ immediate: true }));
    await drag('#collapse', '#collapse');
    await page.locator('#collapse .filler').evaluate((e) => e.remove());
    await page.waitForSelector('#collapse .lg-scrollbar', { state: 'detached' });
    await page.evaluate(() => dialogUI.show());
    await page.waitForSelector('#dialog .lg-scrollbar');
    await drag('#dialog', '#dialog');
    await page.emulateMedia({ forcedColors: 'active' });
    await page.waitForSelector('#dialog .lg-scrollbar', { state: 'detached' });
    assert.notEqual(
      await page.locator('#dialog').evaluate((e) => getComputedStyle(e).scrollbarWidth),
      'none'
    );
    await page.emulateMedia({ forcedColors: 'none' });
    await page.waitForSelector('#dialog .lg-scrollbar');
    await page.evaluate(() => {
      dialogUI.destroy();
      menu.destroy();
      collapseUI.destroy();
    });
    assert.equal(await page.locator('.lg-scrollbar,[data-lg-scroll-overlay]').count(), 0);
    await sheetActions(page);
    await page.close();
    assert.deepEqual(errors, []);
    console.log(key, 'overlay insets, no reflow, wheel, drag to end, forced colors and teardown OK');
  });
} finally {
  server.close();
}
