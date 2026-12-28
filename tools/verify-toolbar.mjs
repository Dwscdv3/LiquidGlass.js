import { serve } from './serve.mjs';
import { measureToolbar } from './toolbar-samples.mjs';
import { browsers } from './browsers.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
const { url, server } = await serve();
await mkdir('.test-output', { recursive: true });

async function sharedTools(browser) {
  const page = await browser.newPage({ viewport: { width: 960, height: 650 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + '/test/blank.html');
  await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
  await page.evaluate(async () => {
    const { enhance, buttonMaterial, controlFor } = await import('/src/liquid-glass.js');
    const glyph = '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="3"/></svg>';
    document.body.innerHTML = `<div class="lg-ui lg-toolbar" style="--lg-scale:1.25;margin:40px 0 0 410px">
      <div class="lg-tool" id="tools" data-lg="glass" data-glass-control>
        <div data-glass-content>
          <button data-lg-icon aria-label="隐藏" hidden>${glyph}</button>
          <button data-lg-icon aria-label="标记" aria-pressed="true" id="mark">${glyph}</button>
          <button data-lg-icon aria-label="复制" disabled>${glyph}</button>
          <button data-lg-icon aria-label="更多" data-lg="menu" id="open" aria-controls="list">${glyph}</button>
        </div>
      </div>
      <button id="other">关闭</button></div>
      <div id="list" data-lg-compact hidden><button id="first">打开所在文件夹</button><button>复制</button></div>`;
    window.original = document.body.firstElementChild.cloneNode(true);
    window.ui = enhance(document.body, {
      glass: buttonMaterial,
      menu: { width: 'auto', align: 'prefer-start', transition: 'pull-down', slideToSelect: false },
    });
    window.menu = controlFor(document.getElementById('open'));
  });
  const box = (id) => page.locator(id).boundingBox();
  const tools = await box('#tools');
  assert.equal(await page.locator('#tools [data-liquid-glass]').count(), 1);
  assert.equal(tools.width, tools.height * 3);
  const mark = await box('#mark');
  await page.mouse.move(mark.x + 20, mark.y + 20);
  const fill = () =>
    page.locator('#mark').evaluate((b) => getComputedStyle(b, '::before').backgroundColor);
  const selected = await fill();
  await page.mouse.down();
  assert.equal(await fill(), selected);
  await page.mouse.up();
  assert.equal(await page.locator('.lg-menu-layer:popover-open').count(), 0);
  const trigger = page.locator('#open');
  await trigger.press('ArrowDown');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
  assert.equal(await page.locator('#tools').getAttribute('aria-expanded'), null);
  assert.equal(await page.evaluate(() => menu.surface.from.width), tools.width);
  const short = await box('#list');
  assert.ok(short.x + short.width <= (await box('#other')).x);
  assert.equal(await page.evaluate(() => menu.surface.to.radius), 35);
  const text = (label) =>
    page.evaluate((s) => {
      document.getElementById('first').textContent = s;
      menu.refresh();
    }, label);
  await text('一段更长的选项文字用于校验按内容动态更新宽度');
  const long = await box('#list');
  assert.ok(long.width > short.width && long.x + long.width <= (await box('#other')).x);
  await text('W'.repeat(200));
  assert.equal(await page.locator('#list').evaluate((p) => p.scrollWidth - p.clientWidth), 0);
  await text('打开所在文件夹');
  assert.deepEqual(await box('#list'), short);
  await page.keyboard.press('Escape');
  assert.equal(await trigger.evaluate((b) => b === document.activeElement), true);
  const ink = page.locator('.lg-return-symbol');
  assert.equal(await ink.locator('svg').count(), 3);
  assert.equal(await ink.locator('button,[id]').count(), 0);
  assert.equal(await ink.locator('span').evaluate((s) => s.style.backgroundColor), selected);
  await page.evaluate(() => ui.destroy());
  assert.equal(await page.evaluate(() => original.isEqualNode(document.body.firstElementChild)), true);
  assert.deepEqual(errors, []);
  await page.close();
}
try {
  await browsers(async (browser, key) => {
    await sharedTools(browser);
    const p = await browser.newPage({
      viewport: { width: 375, height: 650 },
      deviceScaleFactor: 3,
      hasTouch: true,
      colorScheme: 'dark',
    });
    p.setDefaultTimeout(6000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.stack));
    await p.goto(url + '/test/reference.html');
    await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await p.addStyleTag({
      content: `body{margin:0;background:#000}main{padding:45px 16px 0;--lg-scene-fill:black}section{height:488px;padding:25px 0;color:white}
   #edit{width:66px}#open{background:#191919;color:white;border:none;border-radius:18px;text-align:left;width:100%;padding:16px}#open,#back{font:inherit}h2{margin:0 0 20px}
   `,
    });
    await p.evaluate(async () => {
      const { enhance } = await import('/src/liquid-glass.js');
      document.body.innerHTML = `<main class="lg-ui" data-lg="navigation" id="app">
   <div data-lg-toolbar>
    <div data-lg-tools="home"><button id="new" aria-label="新建"><svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 6Q2 4 4 4H8L10 6H18Q20 6 20 8V16Q20 18 18 18H4Q2 18 2 16ZM2 9H20M11 8V16M7 12H15"/></svg></button><button id="edit">编辑</button></div>
    <div data-lg-tools="entry" hidden><button id="more" data-lg="menu" data-lg-target="actions" aria-label="更多"><svg fill="currentColor" viewBox="0 0 22 22"><circle cx="4" cy="11" r="2.1"/><circle cx="11" cy="11" r="2.1"/><circle cx="18" cy="11" r="2.1"/></svg></button></div>
   </div>
   <section data-lg-scene="home" data-title=" "><h2>文件夹</h2><button data-lg-push="entry" id="open">所有笔记</button></section>
   <section data-lg-scene="entry" data-title="所有笔记" hidden><h2>今日</h2></section>
   <div id="actions" hidden><button id="action">共享笔记</button><hr><button>选择</button><button>附件</button></div></main>`;
      window.old = app.cloneNode(true);
      window.ui = enhance(app);
      window.stack = ui.get(app);
      window.bar = stack.toolbar;
      window.menu = ui.get(more);
      window.fire = 0;
      document.querySelector('#edit').onclick = () => window.fire++;
      await document.fonts.ready;
      window.stopBar = () => {
        cancelAnimationFrame(bar.raf);
        bar.raf = 0;
      };
    });
    const prefix = '.test-output/' + key + '-toolbar';
    const take = async (name) => {
      const file = await p.screenshot({
        path: prefix + '-' + name + '.png',
        clip: { x: 222, y: 33, width: 153, height: 78 },
      });
      const im = PNG.sync.read(file);
      const runs = [];
      for (let x = 0; x < im.width; x++) {
        const a = (117 * im.width + x) * 4;
        if (im.data[a] < 16) continue;
        const last = runs.at(-1);
        if (last && last[1] >= x - 1) last[1] = x;
        else runs.push([x, x]);
      }
      return runs
        .filter(([l, r]) => r - l > 8)
        .map(([l, r]) => [Math.round(222 + l / 3), Math.round((r - l + 1) / 3)]);
    };
    const report = {};
    report.rest = await take('rest');
    const seek = async (mode, ms) => {
      await p.evaluate((t) => bar.sample(t), ms);
      report[mode + ms] = await take(mode + ms);
    };
    await p.evaluate(() => {
      stack.push('entry');
      stopBar();
    });
    for (const ms of [0, 40, 95, 130, 180, 213, 270, 350, 440]) await seek('merge', ms);
    await p.evaluate(() => bar.finish());
    await p.waitForFunction(() => !stack.front);
    report.solo = await take('solo');
    await p.tap('#more');
    await p.waitForFunction(() => menu.layer.dataset.state === 'open');
    await p.tap('#action');
    await p.waitForFunction(() => !menu.visible);
    const cdp = await p.context().newCDPSession(p);
    const touch = (type, x) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: x === undefined ? [] : [{ x, y: 240, id: 17 }],
      });
    await touch('touchStart', 24);
    await touch('touchMove', 111);
    await p.waitForFunction(() => bar.phase === 'pull');
    await p.waitForFunction(() => bar.fraction > 0.23);
    report.short = await take('short');
    await touch('touchMove', 275);
    await p.waitForFunction(() => bar.fraction > 0.67);
    report.long = await take('long');
    await touch('touchCancel');
    await p.waitForFunction(() => !stack.front && !bar.phase);
    report.cancel = await take('cancel');
    assert.equal(await p.evaluate(() => stack.depth), 2);
    await p.evaluate(() => {
      bar.pull('home', 0.95);
      stack.pop();
      stopBar();
    });
    for (const ms of [0, 54, 110, 160, 208, 258, 293, 328, 355, 398, 465, 525]) await seek('split', ms);
    await p.evaluate(() => bar.finish());
    await p.waitForFunction(() => !stack.front);
    await p.click('#edit');
    assert.equal(await p.evaluate(() => window.fire), 1);
    await p.waitForTimeout(900);
    await p.mouse.move(327, 72);
    await p.mouse.down();
    await p.mouse.move(290, 78, { steps: 6 });
    await p.waitForTimeout(165);
    report.fused = await take('contact');
    await p.mouse.up();
    await p.waitForTimeout(1300);
    report.returned = await take('returned');
    await p.evaluate(() => {
      stack.push('entry');
      stopBar();
      bar.sample(121);
    });
    report.before = await take('before');
    await p.evaluate(() => {
      stack.pop();
      stopBar();
    });
    report.after = await take('after');
    await p.evaluate(() => bar.finish());
    await p.waitForFunction(() => !stack.front);
    console.log(report);
    await writeFile(prefix + '.json', JSON.stringify(report, null, 2));
    assert.deepEqual(report.rest, [
      [237, 44],
      [293, 66],
    ]);
    assert.equal(report.merge40.length, 2);
    assert.equal(report.merge130.length, 1);
    assert.equal(report.solo.length, 1);
    assert.equal(report.short.length, 1);
    assert(report.long[0][1] > report.short[0][1] + 14 && report.short[0][1] > 47);
    assert.deepEqual(report.solo, report.cancel);
    assert.equal(report.split293.length, 1);
    assert.equal(report.split398.length, 2);
    assert.equal(report.fused.length, 1);
    assert.deepEqual(report.returned, report.rest);
    assert.deepEqual(report.before, report.after);
    await p.click('#open');
    await p.waitForFunction(() => !bar.phase && !stack.front);
    await touch('touchStart', 42);
    await touch('touchMove', 250);
    await touch('touchEnd');
    await p.waitForFunction(() => !stack.front && !bar.phase);
    assert.equal(await p.evaluate(() => stack.depth), 1);
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await p.evaluate(() => {
      app.dir = 'rtl';
      bar.refresh();
      stack.push('entry');
    });
    assert(
      await p.evaluate(
        () =>
          bar.lens.hidden &&
          bar.value === 'entry' &&
          !bar.phase &&
          more.getBoundingClientRect().left < 25
      )
    );
    await p.evaluate(() => {
      app.removeAttribute('dir');
      ui.destroy();
    });
    const ok = await p.evaluate(() => (app.isEqualNode(old) ? true : app.outerHTML));
    assert.equal(ok, true);
    assert.deepEqual(errors, []);
    await p.close();
    const measurements = await measureToolbar(browser, url);
    await writeFile(prefix + '-measurements.json', JSON.stringify(measurements) + '\n');
    console.log('toolbar merge, pull, split, press, menu, cancellation and destroy OK');
  });
} finally {
  server.close();
}
