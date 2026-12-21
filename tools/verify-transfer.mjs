import assert from 'node:assert/strict';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
const { server, url } = await serve();
try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({ viewport: { width: 440, height: 860 } });
    const errors = [];
    const requests = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (r) => requests.push(r.url()));
    let complete;
    const release = new Promise((r) => {
      complete = r;
    });
    await p.route('**/test/wait.svg', async (route) => {
      await release;
      await route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="130"></svg>',
      });
    });
    try {
      await p.goto(url + '/test/blank.html');
      await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
      await p.evaluate(async () => {
        const { transitionPhoto } = await import('/src/liquid-glass.js');
        document.body.innerHTML =
          '<button id="card" style="height:80px;width:90px;border-radius:22px"><canvas width="96" height="96" style="width:32px;height:32px"></canvas></button><img id="large" style="position:fixed;left:29px;top:125px;width:320px;height:408px;border-radius:4px">';
        const card = document.querySelector('#card');
        const image = document.querySelector('#large');
        const source = document.querySelector('canvas');
        source.getContext('2d').fillRect(0, 0, 96, 96);
        image.src = source.toDataURL();
        await image.decode();
        const rect = (el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return [x, y, width, height, parseFloat(getComputedStyle(el).borderTopLeftRadius)];
        };
        window.env = {
          card,
          image,
          source,
          rect,
          transitionPhoto,
          start: () => transitionPhoto(source, image, { from: card, bounds: document.body }),
        };
      });
      const before = requests.length;
      const opening = await p.evaluate(async () => {
        const { image, start, card, rect } = env;
        const transfer = start();
        const initial = rect(transfer.frame),
          from = rect(card);
        const hidden = getComputedStyle(image).opacity;
        await new Promise((r) => requestAnimationFrame(r));
        image.style.width = '300px';
        let last;
        const inspect = () => {
          if (transfer.frame.isConnected) {
            last = rect(transfer.frame);
            requestAnimationFrame(inspect);
          }
        };
        inspect();
        return { finished: await transfer.finished, initial, hidden, from, last, final: rect(image) };
      });
      assert.deepEqual(opening.initial, opening.from);
      assert.equal(opening.hidden, '0');
      assert.equal(opening.finished, true);
      opening.last.forEach((n, i) => assert.ok(Math.abs(n - opening.final[i]) < 0.5));
      const closing = await p.evaluate(async () => {
        const { image, card, transitionPhoto, rect } = env;
        const original = rect(image);
        const t = transitionPhoto(image, card, { closing: true, shade: true });
        const start = rect(t.frame);
        const shade = !!document.querySelector('.lg-photo-transfer-shade');
        image.remove();
        const ok = await t.finished;
        document.body.append(image);
        return { original, start, ok, shade };
      });
      assert.equal(closing.ok, true);
      assert.deepEqual(closing.original, closing.start);
      assert(closing.shade);
      const results = await p.evaluate(async () => {
        const { start, image, transitionPhoto } = env;
        const list = [];
        const a = start();
        const b = start();
        list.push(await a.finished);
        b.cancel();
        list.push(await b.finished);
        const c = start();
        image.remove();
        list.push(await c.finished);
        document.body.append(image);
        const d = start();
        window.dispatchEvent(new WheelEvent('wheel'));
        list.push(await d.finished);
        const e = start();
        image.removeAttribute('src');
        list.push(await e.finished);
        list.push(transitionPhoto(document.createElement('img'), image));
        return list;
      });
      assert.deepEqual(results, [false, false, false, false, false, null]);
      assert.equal(requests.length, before);
      await p.evaluate(() => {
        env.image.src = '/test/wait.svg';
        window.loading = env.start();
      });
      const timeout = await p.evaluate(() => loading.finished);
      assert.equal(timeout, false);
      complete();
      await p.evaluate(() => env.image.decode());
      await p.emulateMedia({ reducedMotion: 'reduce' });
      assert.equal(await p.evaluate(() => env.start()), null);
      assert.equal(await p.locator('.lg-photo-transfer,[data-lg-transfer-covered]').count(), 0);
      assert.equal(await p.evaluate(() => getComputedStyle(env.image).opacity), '1');
      assert.deepEqual(errors, []);
      console.log(
        key,
        'zoom geometry, retarget, reverse, interrupts, stalled loads and reduced motion OK'
      );
    } finally {
      complete();
      await p.close();
    }
  });
} finally {
  server.close();
}
