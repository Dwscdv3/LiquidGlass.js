import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import { readFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
await mkdir('.test-output', { recursive: true });
import assert from 'node:assert/strict';
import * as source from '../src/liquid-glass.js';

const { url, server } = await serve();
const output = process.env.GLASS_DIST_DIR || 'dist';
if (!/^(dist|\.test-output\/unpacked(?:-[a-z0-9]+)?)$/.test(output))
  throw Error('Unexpected output directory');
const files = [
  'liquid-glass.js',
  'liquid-glass.global.js',
  'liquid-glass.css',
  'NotoSansSC-UI.woff2',
  'NotoSansSC.woff2',
];
const resources = new Map();
for (const key of files) resources.set(key, await readFile(output + '/' + key));
try {
  await browsers(async (browser, key) => {
    const example = await browser.newPage({ offline: true, viewport: { width: 340, height: 730 } });
    const pageErrors = [];
    example.on('pageerror', (e) => pageErrors.push(e.message));
    example.on('request', (r) => {
      if (/^https?:/.test(r.url())) pageErrors.push(r.url().slice(0, 80));
    });
    example.setDefaultTimeout(6500);
    await example.goto(pathToFileURL(output + '/quickstart.html').href);
    await example.evaluate(() => document.fonts.ready);
    await example.locator('#like').click();
    assert.equal(await example.getAttribute('#like', 'aria-pressed'), 'true');
    await example.locator('#theme button').last().click();
    assert.equal(await example.getAttribute('html', 'data-lg-theme'), 'dark');
    await example.locator('#amount').focus();
    await example.keyboard.press('ArrowRight');
    assert.equal(await example.locator('#amount').inputValue(), '25');
    await example.locator('#more').click();
    await example.waitForSelector('.lg-menu-layer[data-state=open]');
    await example.locator('[data-lg-submenu]').click();
    await example.locator('[value=clear]').click();
    await example.waitForSelector('.lg-menu-layer:popover-open', { state: 'hidden' });
    assert.equal(await example.locator('output').textContent(), '透明');
    assert.equal(
      await example.evaluate(
        () => LiquidGlassJS.glassFor(document.querySelector('#like')).options.variant
      ),
      'clear'
    );
    assert(await example.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await example.screenshot({ path: '.test-output/' + key + '-quickstart.png' });
    assert.deepEqual(pageErrors, []);
    await example.close();
    for (const esm of [false, true]) {
      const p = await browser.newPage({ viewport: { width: 412, height: 800 }, colorScheme: 'dark' });
      const errors = [],
        fonts = [],
        external = [];
      p.on('pageerror', (e) => errors.push(e.message));
      p.on('request', (r) => {
        if (!r.url().startsWith(url + '/') && !r.url().startsWith('data:'))
          external.push(r.url().slice(0, 80));
      });
      await p.route('**/pkg/*', (route) => {
        const filename = route.request().url().split('/').at(-1);
        const contentType = filename.endsWith('.js')
          ? 'text/javascript'
          : filename.endsWith('.css')
            ? 'text/css'
            : 'font/woff2';
        if (filename.endsWith('.woff2')) fonts.push(filename);
        return route.fulfill({ body: resources.get(filename), contentType });
      });
      await p.goto(url + '/test/blank.html');
      await p.addStyleTag({ url: url + '/pkg/liquid-glass.css' });
      if (!esm) await p.addScriptTag({ url: url + '/pkg/liquid-glass.global.js' });
      const result = await p.evaluate(async (esm) => {
        const lib = esm ? await import('/pkg/liquid-glass.js') : globalThis.LiquidGlassJS;
        document.body.innerHTML =
          '<section class="lg-ui" data-lg-theme="auto"><button type="button" data-lg="button" id="save">保存</button><button type="button" data-lg="menu" id="more" aria-controls="options">更多</button><div id="options" hidden><button type="button" value="copy">复制</button><button type="button" value="save">另存为</button></div></section>';
        const section = document.querySelector('section');
        window.markup = section.innerHTML;
        window.ui = lib.enhance(section);
        window.chosen = [];
        section.addEventListener('glassaction', (e) => window.chosen.push(e.detail.value));
        const theme = lib.resolveTheme(section);
        await document.fonts.ready;
        return { theme, names: Object.keys(lib).sort() };
      }, esm);
      assert.deepEqual(result.names, Object.keys(source).sort());
      assert.equal(result.theme, 'dark');
      await p.locator('#more').click();
      await p.waitForSelector('.lg-menu-layer[data-state=open]');
      await p.evaluate(() => document.fonts.ready);
      assert.deepEqual(
        fonts,
        ['NotoSansSC-UI.woff2'],
        'Common Chinese labels should need only the small font'
      );
      await p.locator('#options button').last().click();
      await p.waitForSelector('.lg-menu-layer:popover-open', { state: 'hidden' });
      assert.deepEqual(await p.evaluate(() => window.chosen), ['save']);
      assert.ok(
        await p.evaluate(() => {
          ui.destroy();
          return document.querySelector('section').innerHTML === markup;
        })
      );
      await p.evaluate(async () => {
        const extra = document.createElement('p');
        extra.id = 'extra';
        extra.className = 'lg-ui';
        extra.textContent = '鲲鹏';
        document.body.append(extra);
        extra.getBoundingClientRect();
        await document.fonts.ready;
      });
      assert.deepEqual(
        fonts,
        ['NotoSansSC-UI.woff2', 'NotoSansSC.woff2'],
        'Characters outside the UI font should load the complete face'
      );
      const cdp = await p.context().newCDPSession(p);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      const { root } = await cdp.send('DOM.getDocument');
      const { nodeId } = await cdp.send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: '#extra',
      });
      const faces = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      assert.ok(
        faces.fonts.some(
          (f) => f.isCustomFont && f.glyphCount >= 2 && /Noto/i.test(f.familyName + f.postScriptName)
        ),
        JSON.stringify(faces)
      );
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      await p.close();
      console.log(
        key,
        esm ? 'ESM' : 'global',
        'public API, menu, teardown, UI subset, extended glyphs, no external requests OK'
      );
    }
  });
} finally {
  server.close();
}
