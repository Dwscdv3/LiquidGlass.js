import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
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
       <header data-lg="edge" data-lg-scroll="list">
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
            big: { variant: 'regular' },
            end: { side: 'bottom', style: 'hard' },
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
