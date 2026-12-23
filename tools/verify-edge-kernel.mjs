// Compare to the unmodified radius at the same position. Changing only
// Playwright's page DPR leaves the compositor at its original scale.
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import assert from 'node:assert/strict';

const distances = [6, 9, 13, 20, 28, 31, 46];
const height = 80;
const { server, url } = await serve();
try {
  for (const scale of [1, 1.25, 1.5, 2, 3])
    await browsers(
      async (browser, key) => {
        const page = await browser.newPage({
          viewport: { width: 420, height: height * distances.length },
          deviceScaleFactor: scale,
        });
        await page.goto(url + '/test/blank.html');
        await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
        await page.addStyleTag({
          content: `
        body {margin:0}
        section {position:relative;display:flex;height:${height}px;overflow:hidden}
        i {width:20%;background:repeating-linear-gradient(var(--dir,90deg),#141414 0 var(--s),#eee var(--s) calc(2 * var(--s)))}
        i:nth-child(4) {background:repeating-conic-gradient(#111 0 25%,#eee 0 50%) center/8px 8px}
        i:nth-child(5) {font:600 14px/19px sans-serif;color:white;background:#220a56}
        header {position:absolute;inset:0;--lg-edge-extra:0px}
        .lg-scroll-edge:not([data-lg-kernel])::after {
          background:linear-gradient(var(--lg-edge-direction),black,rgb(0 0 0 / .76) 34%,transparent);
          opacity:calc(var(--lg-edge-progress) * .4);
        }`,
        });
        await page.evaluate(async (distances) => {
          const { GlassScrollEdge } = await import('/src/edge.js');
          window.bands = distances.map((d) => {
            const row = document.createElement('section');
            row.innerHTML = `<i style="--s:1px"></i><i style="--s:3px;--dir:45deg"></i>
            <i style="--s:3px;--dir:0deg"></i><i></i><i>相册 收藏 125~# 5px 编辑相册 选择图像</i><header></header>`;
            document.body.append(row);
            const edge = new GlassScrollEdge(row.lastElementChild, { style: 'gradient' });
            edge.previewDistance = d;
            edge.refresh();
            return edge;
          });
          await document.fonts.ready;
        }, distances);
        const read = async (reference) => {
          const filters = await page.evaluate(async (reference) => {
            if (reference) for (const edge of bands) edge.veil.removeAttribute('data-lg-kernel');
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            return bands.flatMap((edge) =>
              Array.from(edge.veil.children, (e) => {
                const css = getComputedStyle(e);
                return [parseFloat(css.backdropFilter.slice(5)), +css.opacity];
              })
            );
          }, reference);
          const shot = PNG.sync.read(
            await page.screenshot({
              path:
                '.test-output/' +
                key +
                '-edge-kernel-' +
                scale +
                (reference ? '-reference' : '') +
                '.png',
            })
          );
          return { filters, shot };
        };
        const actual = await read(false);
        const reference = await read(true);
        assert.equal(actual.filters.length, distances.length * 3);
        for (const [i, [sigma, opacity]] of actual.filters.entries()) {
          const original = reference.filters[i][0];
          assert(Math.abs(sigma - Math.max(original, Math.SQRT1_2 / scale)) < 0.0001);
          if (original * scale >= Math.SQRT1_2) assert.equal(opacity, 1);
          else assert(opacity >= 0 && opacity < 1);
        }
        const { width, data } = actual.shot;
        const stride = width * height * scale * 4;
        assert.equal(data.length, distances.length * stride);
        const rows = distances.map((distance, index) => {
          const histogram = new Uint32Array(256);
          let sum = 0,
            max = 0;
          for (let i = index * stride; i < (index + 1) * stride; i += 4) {
            let d = 0;
            for (let j = i; j < i + 3; j++) d = Math.max(d, Math.abs(data[j] - reference.shot.data[j]));
            histogram[d]++;
            max = Math.max(max, d);
            sum += d;
          }
          let n = 0;
          const p99 = histogram.findIndex((v) => (n += v) >= (0.99 * stride) / 4);
          return { distance, mean: +((sum * 4) / stride).toFixed(3), p99, max };
        });
        console.log(key, scale, rows);
        for (const r of rows) assert(r.mean < 1.5 && r.p99 <= 9 && r.max <= 16, JSON.stringify(r));
        const zoom = await page.evaluate(async () => {
          const edge = bands.at(-1);
          edge.veil.toggleAttribute('data-lg-kernel', true);
          const changes = [];
          for (const [width, zoom] of [
            ['auto', 1.5],
            ['200px', 1],
            ['200px', 1.25],
          ]) {
            edge.host.style.width = width;
            edge.host.style.zoom = zoom;
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            changes.push(zoom * parseFloat(edge.veil.style.getPropertyValue('--lg-edge-min')));
          }
          return changes;
        });
        for (const min of zoom) assert(Math.abs(min * scale - Math.SQRT1_2) < 0.001);
        await page.close();
      },
      ['--force-device-scale-factor=' + scale]
    );
} finally {
  server.close();
}
