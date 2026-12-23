import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
// Measure the page itself. Computed mask-image can be correct even when
// Chromium drops a nested backdrop mask at a continuous corner clip.
async function checkGradients(page, url, key) {
  await page.goto(url + '/test/blank.html');
  await page.setViewportSize({ width: 630, height: 420 });
  await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
  await page.evaluate(async () => {
    const { enhance } = await import('/src/liquid-glass.js');
    document.body.innerHTML = `
      <style>
        body{margin:0} #port{position:absolute;inset:0;overflow:auto;scrollbar-width:none}
        #stripes{height:2000px;display:flex;background:white}
        i{width:126px;background:repeating-linear-gradient(to right,#101010 0 var(--w),#f0f0f0 var(--w) calc(2 * var(--w)))}
        header,footer{position:absolute;inset:0 0 auto;height:180px;--lg-edge-extra:0px}
        footer{inset:auto 0 0}
      </style>
      <div id="port"><div id="stripes"><i style="--w:2px"></i><i style="--w:5px"></i><i style="--w:11px"></i><i style="--w:20px"></i></div></div>
      <header data-lg="edge" data-lg-scroll="port" data-lg-edge="gradient"></header>
      <footer data-lg="edge" id="end" data-lg-scroll="port"></footer>`;
    window.ui = enhance(document.body, {
      byId: { end: { side: 'bottom', style: 'gradient', blur: 12, dim: 0.24, adaptive: false } },
    });
    window.edge = ui.get(document.querySelector('header'));
  });
  const read = async (y, blur, dim, name) => {
    await page.evaluate(
      async ({ y, blur, dim }) => {
        document.querySelector('#port').scrollTop = y;
        edge.setGradient({ blur, dim });
        for (let f = 0; f < 3; f++) await new Promise(requestAnimationFrame);
      },
      { y, blur, dim }
    );
    const { data, width } = PNG.sync.read(
      await page.screenshot(name ? { path: '.test-output/' + key + '-gradient-' + name + '.png' } : {})
    );
    return (line, col = 2) => {
      const row = Array.from(
        { length: 84 },
        (_, i) => data[4 * (width * line + col * 126 + 21 + i) + 1]
      );
      return col === 4
        ? Math.round(row.reduce((a, b) => a + b, 0) / row.length)
        : Math.max(...row) - Math.min(...row);
    };
  };
  const rest = await read(0, 12, 0.24);
  const half = await read(21, 12, 0.24);
  const both = await read(90, 12, 0.24, 'both');
  const blur = await read(90, 12, 0, 'blur');
  assert.equal(rest(8), 224);
  assert(both(8) < half(8) && half(8) < rest(8));
  assert(both(8, 4) < half(8, 4) && half(8, 4) < rest(8, 4));
  for (let i = 0; i < 4; i++) {
    assert(blur(8, i) < 95 && blur(168, i) > 177);
    assert.equal(both(190, i), 224);
    for (const line of [8, 36, 84, 132, 165])
      assert(Math.abs(both(line, i) - both(419 - line, i)) < 10, 'reversed gradient ' + line + '/' + i);
  }
  assert(blur(8) < 15 && blur(84) > 50 && blur(84) < 150 && blur(150) > 201);
  assert.equal(blur(8, 4), 255);
  const dim = await read(90, 0, 0.24, 'dim');
  assert(dim(8, 4) > 192 && dim(8, 4) < 202 && dim(80, 4) < 225 && dim(170, 4) > 246);
  assert.equal(await page.locator('header .lg-scroll-edge > span').count(), 0);
  const off = await read(90, 0, 0);
  assert.equal(off(8), rest(8));
  assert.equal(off(8, 4), 255);
  assert.equal(await page.locator('header .lg-scroll-edge').isVisible(), false);
  assert(
    await page.evaluate(() =>
      [{ blur: -1 }, { dim: 1.1 }, { dim: NaN }].every((params) => {
        try {
          edge.setGradient(params);
          return false;
        } catch (e) {
          return e instanceof RangeError;
        }
      })
    )
  );
  await page.evaluate(() => edge.setGradient({ blur: 12, dim: 0.15 }));
  assert.equal(await page.locator('header .lg-scroll-edge > span').count(), 3);
  await page.emulateMedia({ forcedColors: 'active' });
  assert.equal(await page.locator('header .lg-scroll-edge > span:visible').count(), 0);
  await page.emulateMedia({ forcedColors: 'none' });
  await page.evaluate(() => ui.destroy());
  assert.equal(await page.locator('.lg-scroll-edge,.lg-edge-position,.lg-edge-container').count(), 0);
  await page.evaluate(async () => {
    const { enhance } = await import('/src/liquid-glass.js');
    document.body.innerHTML = `<div data-lg="scroll" data-lg-edge="gradient" style="height:180px">
      <header style="height:64px">Header</header>
      <div style="height:800px">Content</div></div>`;
    const port = document.querySelector('[data-lg=scroll]');
    window.oldTree = port.cloneNode(true);
    window.scrollUI = enhance(port);
    window.scroller = scrollUI.get(port);
    port.scrollTop = 23;
  });
  await page.waitForFunction(() => scroller.edge.progress === 0.5);
  const readScroll = () =>
    page.evaluate(() => {
      const header = document.querySelector('header');
      const veil = scroller.edge.veil;
      return {
        top: header.getBoundingClientRect().top - header.parentElement.getBoundingClientRect().top,
        blur: getComputedStyle(veil.lastElementChild).backdropFilter,
        dim: +getComputedStyle(veil, '::after').backgroundImage.match(/rgba\(0, 0, 0, ([\d.]+)\)/)[1],
        fade: veil.offsetHeight - header.offsetHeight,
      };
    });
  assert.deepEqual(await readScroll(), { top: 0, blur: 'blur(1.78px)', dim: 0.2, fade: 14 });
  await page.evaluate(() => (document.querySelector('[data-lg=scroll]').scrollTop = 46));
  await page.waitForFunction(() => scroller.edge.progress === 1);
  assert.deepEqual(await readScroll(), { top: 0, blur: 'blur(3.56px)', dim: 0.4, fade: 14 });
  assert(
    await page.evaluate(() => {
      scrollUI.destroy();
      return oldTree.isEqualNode(document.querySelector('[data-lg=scroll]'));
    })
  );
}

const { url, server } = await serve();
await mkdir('.test-output', { recursive: true });
try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({
      viewport: { width: 440, height: 650 },
      deviceScaleFactor: 1,
      colorScheme: 'light',
    });
    p.setDefaultTimeout(5000);
    const errors = [],
      outside = [];
    p.on('request', (r) => {
      if (/^https?:/.test(r.url()) && !r.url().startsWith(url)) outside.push(r.url());
    });
    p.on('pageerror', (e) => errors.push(e.message));
    try {
      await p.goto(url + '/test/blank.html');
      await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
      await p.addStyleTag({
        content: `body{margin:0}main{position:relative;isolation:isolate}
      section{height:630px;overflow:auto;scrollbar-width:none}header,footer{position:absolute;inset:0 0 auto;height:86px;display:flex;align-items:center;justify-content:center;gap:40px}
      footer{inset:auto 0 0}article,canvas{display:block;width:100%;height:650px;font-size:24px;line-height:50px;margin:0}
      #big{position:absolute;inset:260px 80px auto;height:132px;border-radius:32px;display:grid;place-items:center}
      button{font-size:18px}`,
      });
      await p.evaluate(async () => {
        const { enhance, setTheme, controlFor } = await import('/src/liquid-glass.js');
        document.body.innerHTML = `<main class="lg-ui" data-lg-theme="light"><section id="list">
         <article style="background:#faf7fa"></article>
         <article style="background:rgb(20,24,32)" id="night"></article>
         <article style="background:#777"></article>
         <article style="background:#fffcf8" data-lg-busy>内容层中的长文字<br>滚动后依旧可读</article>
         <canvas width="300" height="350" data-lg-sample="v1"></canvas>
       </section>
       <header data-lg="edge" id="adaptive-header" data-lg-scroll="list">
        <button id="glass" data-lg="button">常规</button>
        <button id="clear" data-lg="button">透明</button>
       </header>
       <div id="big" data-lg="glass">大面积玻璃</div>
       <footer data-lg="edge" data-lg-scroll="list" id="end"></footer>
       </main>`;
        window.setTheme = setTheme;
        window.ctx = document.querySelector('canvas').getContext('2d');
        ctx.fillStyle = '#10202e';
        ctx.fillRect(0, 0, 300, 350);
        window.ui = enhance(document.body, {
          byId: {
            glass: { variant: 'regular' },
            big: { variant: 'regular', adaptive: true },
            'adaptive-header': { adaptive: true },
            end: { side: 'bottom', style: 'hard', adaptive: true },
          },
        });
        window.listing = document.querySelector('#list');
        window.adaptive = controlFor(document.querySelector('#glass')).glass;
        window.original = listing.scrollHeight;
      });
      const wait = () =>
        p.evaluate(async () => {
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        });
      const scroll = async (y) => {
        await p.evaluate((y) => (listing.scrollTop = y), y);
        await wait();
      };
      const tone = () => p.locator('#glass').getAttribute('data-lg-contrast');
      const fixed = () => p.locator('#big').getAttribute('data-lg-contrast');
      const busy = () => p.evaluate(() => adaptive.state.busy);
      const alpha = () => p.locator('header>.lg-scroll-edge').evaluate((el) => Number(el.style.opacity));
      const bottom = p.locator('footer>.lg-scroll-edge');
      const shot = async (name) => {
        await p.waitForTimeout(200);
        await p.screenshot({ path: '.test-output/' + key + '-adaptive-' + name + '.png' });
      };
      await wait();
      assert.equal(await tone(), null, 'default controls inherit the region theme');
      await scroll(650);
      assert.equal(await tone(), null, 'scrolling does not opt in to individual contrast changes');
      await scroll(0);
      await p.evaluate(() => adaptive.set({ adaptive: true }));
      await wait();
      assert.equal(await tone(), 'light');
      assert.equal(await busy(), false);
      assert.equal(await alpha(), 0);
      assert.equal(await bottom.isVisible(), true);
      const idle = await p.locator('#glass').evaluate((el) => getComputedStyle(el).color);
      await scroll(21);
      assert.ok(Math.abs((await alpha()) - 0.5) < 0.01);
      await scroll(650);
      await shot('night');
      assert.equal(await alpha(), 1);
      assert.equal(await tone(), 'dark');
      assert.notEqual(await p.locator('#glass').evaluate((el) => getComputedStyle(el).color), idle);
      assert.equal(await fixed(), 'light');
      assert.equal(await p.locator('#clear').getAttribute('data-lg-contrast'), null);
      await scroll(1300);
      assert.equal(await tone(), 'dark', 'avoid switching over gray');
      await scroll(1950);
      await shot('busy');
      assert.equal(await tone(), 'light');
      assert.equal(await busy(), true);
      await scroll(2600);
      assert.equal(await tone(), 'dark');
      await p.evaluate(() => {
        ctx.fillStyle = '#fcfcfe';
        ctx.fillRect(0, 0, 300, 350);
        ctx.canvas.dataset.lgSample = 'v2';
      });
      await wait();
      assert.equal(await tone(), 'light');
      await scroll(9999);
      assert.equal(await bottom.isVisible(), false);
      await scroll(650);
      await p.evaluate(() => {
        document.querySelector('#night').dataset.lgTone = 'light';
      });
      await wait();
      assert.equal(await tone(), 'light');
      await p.evaluate(() => {
        setTheme(document.querySelector('main'), 'dark');
      });
      await wait();
      assert.equal(await fixed(), 'dark');
      await p.evaluate(() => adaptive.set({ adaptive: false }));
      assert.equal(await tone(), null);
      await p.evaluate(() => adaptive.set({ adaptive: true }));
      await wait();
      assert.equal(await tone(), 'light');
      await p.evaluate(() => adaptive.set({ variant: 'clear' }));
      await wait();
      assert.equal(await tone(), null);
      assert.equal(await p.evaluate(() => listing.scrollHeight === original), true);
      await p.evaluate(() => ui.destroy());
      assert.equal(await p.locator('.lg-scroll-edge,[data-lg-contrast]').count(), 0);
      await checkGradients(p, url, key);
      assert.deepEqual(outside, []);
      assert.deepEqual(errors, []);
      console.log(
        key,
        'scroll edges, adaptation, theme fallback, authored image samples, clear and large surfaces OK'
      );
    } finally {
      if (errors.length) console.error(errors);
      await p.close();
    }
  });
} finally {
  server.close();
}
