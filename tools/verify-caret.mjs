import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';

// Compare the two painted carets in the same field. Measuring the DOM range
// in the test would also reproduce any range or scroll error in the widget.
async function position(page, name, native = false) {
  const style = native
    ? `.lg-caret { visibility:hidden!important }
       input,textarea { caret-color:#f0f!important; caret-animation:manual!important }`
    : '';
  const { data, width } = PNG.sync.read(await page.screenshot({ caret: 'initial', style }));
  let x = 0,
    y = 0,
    count = 0,
    minY = Infinity,
    maxY = -1;
  for (let i = 0; i < data.length; i += 4) {
    // Weight antialiased edge pixels by their magenta coverage on this
    // neutral background. A hard threshold drops both half-pixel columns.
    const coverage = (Math.min(data[i], data[i + 2]) - data[i + 1]) / 255;
    if (coverage > 0.1) {
      x += ((i / 4) % width) * coverage;
      const row = Math.floor(i / 4 / width);
      minY = Math.min(row, minY);
      maxY = Math.max(row, maxY);
      y += row * coverage;
      count += coverage;
    }
  }
  assert(count > 8, name + ': missing ' + (native ? 'native' : 'glass') + ' caret');
  if (!native) {
    // A correct centre can still hide a clipped half-stem at either edge.
    const meanWidth = count / (maxY - minY + 1) / (width / page.viewportSize().width);
    assert(meanWidth > 2, name + ': clipped stem, painted width ' + meanWidth);
  }
  return [x / count, y / count];
}

const { server, url } = await serve();
try {
  await browsers(async (browser, key) => {
    const scale = key === 'edge' ? 1.5 : 1;
    const page = await browser.newPage({
      viewport: { width: 370, height: 255 },
      colorScheme: 'light',
      reducedMotion: 'reduce',
      deviceScaleFactor: scale,
    });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '/test/blank.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.addStyleTag({
      content: `:root { --lg-caret-color:#f0f }
        body { margin:26px }
        textarea { display:block; margin-top:16px; width:100%; font:inherit; padding:8px }`,
    });
    await page.evaluate(async () => {
      const { enhance } = await import('/src/liquid-glass.js');
      document.body.className = 'lg-ui';
      document.body.innerHTML = `<input type="search" data-lg="search" data-lg-caret value="玻璃 AVfi">
        <textarea data-lg="caret" rows="3">春天\n月色</textarea>`;
      window.ui = enhance();
      await document.fonts.ready;
    });
    const search = page.locator('input');
    const area = page.locator('textarea');
    const visible = page.locator('.lg-caret:visible');
    const hidden = () => visible.waitFor({ state: 'hidden' });
    const color = (el) => el.evaluate((field) => getComputedStyle(field).caretColor);
    const transparent = 'rgba(0, 0, 0, 0)';
    let maxError = 0;
    async function compare(field, name) {
      await visible.waitFor();
      assert.equal(await color(field), transparent, name + ': double caret');
      const point = await position(page, name);
      const reference = await position(page, name, true);
      const error = point.map((v, i) => Math.abs(v - reference[i]) / scale);
      assert(Math.max(...error) <= 1.5, JSON.stringify({ name, point, reference, error }));
      maxError = Math.max(maxError, ...error);
    }

    await search.press('End');
    await compare(search, 'Latin');
    await search.evaluate((el) => el.setSelectionRange(2, 2));
    await compare(search, 'Chinese');
    // The press scene scales the row but compensates just the input's x.
    const press = await page.addStyleTag({
      content:
        '.lg-search-content { transform:scale(1.08,1.12)!important; --lg-caret-x:12px!important }',
    });
    await compare(search, 'press scale and drag-selection compensation');
    await press.evaluate((el) => el.remove());
    await search.press('Shift+ArrowLeft');
    await hidden();
    await search.fill('');
    await compare(search, 'empty');
    assert.equal(await visible.evaluate((el) => el.getAnimations().length), 0);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'pin', selectionStart: 3, selectionEnd: 3 });
    await hidden();
    assert.notEqual(await color(search), transparent);
    await page.keyboard.insertText('拼');
    assert.equal(await search.inputValue(), '拼');
    await compare(search, 'IME commit');
    await search.fill('AB玻璃'.repeat(20));
    await search.press('End');
    await visible.waitFor();
    await position(page, 'end of scroll');
    // At the right edge Chromium sometimes clips its own one-pixel caret.
    await search.press('ArrowLeft');
    assert(await search.evaluate((el) => el.scrollLeft > 0));
    await compare(search, 'horizontal scroll');
    await search.blur();
    await hidden();
    await area.press('Control+End');
    await compare(area, 'line break');
    await area.press('Enter');
    await area.press('Enter');
    await compare(area, 'trailing blank lines');
    await area.fill('\n\n');
    await area.press('Control+End');
    await compare(area, 'empty lines');
    await area.fill('中文 abc '.repeat(16));
    await area.press('Control+End');
    await area.press('ArrowUp');
    assert(await area.evaluate((el) => el.scrollTop > 0));
    await compare(area, 'soft wrap and scroll');
    // A wrap boundary has two valid caret positions. Let Blink choose.
    await area.press('Home');
    assert(await area.evaluate((el) => el.selectionStart > 0));
    await hidden();
    assert.notEqual(await color(area), transparent);
    await area.press('ArrowRight');
    await compare(area, 'first letter after a soft wrap');
    await page.emulateMedia({ forcedColors: 'active' });
    await hidden();
    assert.notEqual(await color(area), transparent);
    await page.emulateMedia({ forcedColors: 'none', reducedMotion: 'no-preference' });
    await visible.waitFor();
    assert(
      await visible.evaluate((el) =>
        el.getAnimations().some((a) => a.animationName === 'lg-caret-blink')
      )
    );
    await area.fill('点击同一行的新位置');
    await area.press('Control+End');
    // Sample inside the first animation frame so that a slow screenshot
    // or a busy CI machine cannot miss a short glide.
    await area.evaluate((el) => {
      window.sawGlide = new Promise((resolve) =>
        el.addEventListener(
          'pointerdown',
          () => {
            requestAnimationFrame(() =>
              resolve(
                document
                  .querySelector('.lg-caret')
                  .getAnimations()
                  .some((a) => a.effect.getKeyframes().some((k) => k.transform))
              )
            );
          },
          { once: true }
        )
      );
    });
    await area.click({ position: { x: 40, y: 26 } });
    assert(await page.evaluate(() => window.sawGlide), 'expected a same-row glide');
    await area.press('ArrowLeft');
    await page.waitForFunction(
      () =>
        !document
          .querySelector('.lg-caret')
          .getAnimations()
          .some((a) => a.effect.getKeyframes().some((k) => k.transform))
    );
    await page.evaluate(() => ui.destroy());
    assert.equal(await page.locator('.lg-caret').count(), 0);
    assert.notEqual(await color(area), transparent);
    await page.evaluate(async () => {
      const { GlassCaret } = await import('/src/liquid-glass.js');
      const input = document.querySelector('input');
      Object.defineProperty(input, 'createValueRange', { value: undefined });
      new GlassCaret(input);
      input.focus();
    });
    assert.equal(await page.locator('.lg-caret-layer').count(), 0);
    assert.notEqual(await color(search), transparent);
    assert.deepEqual(errors, []);
    console.log(key, 'caret max axis error', maxError.toFixed(2), 'CSS px');
    await page.close();
  });
} finally {
  server.close();
}
