import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';

const { url, server } = await serve();
await mkdir('.test-output', { recursive: true });
function change(a, b) {
  assert.equal(a.width, b.width);
  assert.equal(a.height, b.height);
  let sum = 0;
  for (let i = 0; i < a.data.length; i += 4) sum += Math.abs(a.data[i] - b.data[i]);
  return Math.round((sum / (a.width * a.height)) * 1000) / 1000;
}
async function wait(page, ms = 160) {
  await page.waitForTimeout(ms);
}
async function frame(page, box) {
  return PNG.sync.read(await page.screenshot({ clip: box }));
}

async function demo(browser, key, source, scale, report) {
  const errors = [];
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: scale,
  });
  page.setDefaultTimeout(7000);
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' || /invalid|failed|Error while parsing/.test(m.text()))
      errors.push(m.text());
  });
  const external = [];
  page.on('request', (req) => {
    if (!req.url().startsWith(url) && /^(https?|wss?):/.test(req.url())) external.push(req.url());
  });
  await page.goto(source + '#lab');
  const click = async (sel) => page.locator(sel).click();
  // Keep the viewport fixed across the per-pixel comparisons. Change
  // the native value behind GlassPicker without scrolling to its menu.
  const route = async (kind) => page.selectOption('#route', kind, { force: true });
  const scene = async (index) => click('button[data-scene="' + index + '"]');
  const lens = page.locator('#glass');
  const box = async () => lens.boundingBox();
  const sceneCanvas = page.locator('canvas.scene-canvas[data-painted=true]');
  await lens.locator('[data-liquid-glass]').waitFor();
  await page.waitForFunction(() => document.querySelector('#active').textContent.includes('SVG'));
  await wait(page);
  await page.screenshot({ path: '.test-output/' + key + '-lab-' + scale + '.png', fullPage: true });
  const start = await box();
  await page.mouse.move(start.x + 46, start.y + 58);
  await page.mouse.down();
  await page.mouse.move(start.x + 146, start.y + 126, { steps: 6 });
  assert.deepEqual(await box(), start, 'an ordinary press must not reposition a control');
  await page.mouse.up();
  await click('#position');
  await page.mouse.move(start.x + 46, start.y + 58);
  await page.mouse.down();
  await page.mouse.move(start.x + 146, start.y + 126, { steps: 6 });
  await page.mouse.up();
  assert.ok(Math.abs((await box()).x - start.x - 100) < 2, 'drag');
  await click('#recenter');
  await click('[data-shape=circle]');
  const circle = await box();
  assert.equal(circle.width, circle.height);
  await click('[data-shape=box]');
  await click('[data-variant=regular]');
  assert.ok(+(await page.inputValue('#blur')) > 5);
  await click('#reset');
  await click('#text-toggle');
  await scene(1);
  await page.mouse.move(0, 0);
  await page.locator('#blur').fill('0');
  await wait(page);
  const clip = await box();
  const svg = await frame(page, clip);
  await route('css');
  await wait(page);
  const plain = await frame(page, clip);
  const diffs = { svg: change(plain, svg) };
  assert.ok(diffs.svg > 2, 'SVG should warp the grid');
  for (const mode of ['gpu', 'html', 'snapshot']) {
    await route(mode);
    await page.locator('canvas[data-painted=true]').first().waitFor();
    await wait(page, 250);
    const pic = await frame(page, clip);
    diffs[mode] = change(plain, pic);
    assert.ok(diffs[mode] > 1 && diffs[mode] < 40, mode + ' grid difference ' + diffs[mode]);
    console.log(key, scale, mode, 'vs CSS', diffs[mode], 'vs SVG', change(svg, pic));
  }
  report['gridDeltas' + scale] = diffs;
  await route('auto');
  await scene(2);
  const feed = page.locator('.feed');
  const bounds = await feed.boundingBox();
  const point = { x: bounds.x + 105, y: bounds.y + 165 };
  const lensPoint = { x: bounds.x + 195, y: bounds.y + 310 };
  await click('#position');
  await page.mouse.move(clip.x + clip.width / 2, clip.y + clip.height / 2);
  await page.mouse.down();
  await page.mouse.move(lensPoint.x, lensPoint.y, { steps: 4 });
  await page.mouse.up();
  await click('#position');
  await page.mouse.move(point.x, point.y);
  await wait(page, 400);
  const area = await box();
  const sample = { x: area.x + 44, y: area.y + 23, width: area.width - 88, height: area.height - 46 };
  const changes = {};
  for (const mode of ['svg', 'html', 'snapshot']) {
    await route('auto');
    await feed.evaluate((el) => (el.scrollTop = 0));
    await route(mode);
    if (mode === 'html') await sceneCanvas.waitFor();
    if (mode === 'snapshot') await page.locator('#glass canvas[data-painted=true]').waitFor();
    await wait(page, 320);
    assert.equal(Math.round(await feed.evaluate((el) => el.scrollTop)), 0);
    const row = feed.locator('button').first();
    const old = await row.getAttribute('aria-pressed');
    const rect = await row.boundingBox();
    await page.mouse.click(rect.x + 28, rect.y + 28);
    await wait(page);
    assert.notEqual(await row.getAttribute('aria-pressed'), old, mode + ' hit test');
    const before = await frame(page, sample);
    await page.mouse.wheel(0, 153);
    await wait(page, 450);
    const scroll = await feed.evaluate((el) => el.scrollTop);
    const after = await frame(page, sample);
    changes[mode] = change(before, after);
    console.log(key, scale, mode, 'scroll', scroll, changes[mode]);
    assert.ok(scroll > 60, mode + ' scroll');
    if (mode !== 'snapshot') {
      assert.ok(changes[mode] > 3, mode + ' should update');
      await page.mouse.move(lensPoint.x, lensPoint.y);
      await page.mouse.wheel(0, 65);
      await wait(page);
      assert.ok((await feed.evaluate((el) => el.scrollTop)) > scroll, mode + ' scroll over lens');
      await page.mouse.move(point.x, point.y);
    } else {
      assert.ok(changes[mode] < 0.5, 'snapshot should be frozen');
      await click('#capture');
      await wait(page, 650);
      changes.refresh = change(after, await frame(page, sample));
      console.log('refresh', changes.refresh);
      assert.ok(changes.refresh > 3, 'refresh should update');
    }
  }
  report['scrollDeltas' + scale] = changes;
  await route('gpu');
  assert.match(await page.innerText('#note'), /无法采样/);
  await route('auto');
  await scene(3);
  await page.selectOption('#light', 'gpu', { force: true });
  await page.waitForFunction(() => document.querySelector('#active').textContent.includes('WebGPU'));
  await page.selectOption('#light', 'avif', { force: true });
  await page.waitForFunction(() => document.querySelector('#active').textContent.includes('AVIF'));
  await page.selectOption('#light', 'css', { force: true });
  assert.ok(await page.isVisible('#note'));
  await click('[data-page=hdr]');
  await page.waitForFunction(() =>
    document.querySelector('[data-path=gpu] small')?.textContent.includes('读回 4')
  );
  await page.screenshot({ path: '.test-output/' + key + '-hdr-' + scale + '.png', fullPage: true });
  await click('[data-page=lab]');
  await click('#reset');
  await scene(0);
  await click('#code');
  assert.match(await page.innerText('#sample'), /new LiquidGlass/);
  await click('#close');
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await wait(page, 300);
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'mobile overflow'
    );
    if (width === 390)
      await page.screenshot({
        path: '.test-output/' + key + '-mobile-' + scale + '.png',
        fullPage: true,
      });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  await page.close();
}

async function integration(browser) {
  const page = await browser.newPage({ viewport: { width: 540, height: 330 } });
  await page.goto(url + '/test/host.html');
  await page.waitForFunction(() => window.Glass);
  const b = page.locator('#action');
  await b.click();
  assert.equal((await b.innerText()).trim(), 'Clicked');
  await page.getByRole('textbox').fill('新文字');
  assert.equal(await page.inputValue('input'), '新文字');
  await b.evaluate((e) => (e.style.width = '310px'));
  await page.waitForFunction(() => document.querySelector('feImage').getAttribute('width') === '310');
  assert.equal(
    await page.evaluate(
      () => new Set(Array.from(document.querySelectorAll('filter'), (f) => f.id)).size
    ),
    2
  );
  await page.evaluate(() => {
    a.set({ light: 'gpu' });
    a.destroy();
    a.destroy();
    b.destroy();
    const again = new Glass(document.querySelector('#action'));
    again.destroy();
  });
  await wait(page, 400);
  assert.equal(await page.locator('[data-liquid-glass]').count(), 0);
  assert.deepEqual(
    await page.evaluate(() =>
      ['#action', '#form'].map((s) => [
        document.querySelector(s).style.position,
        document.querySelector(s).style.zIndex,
      ])
    ),
    [
      ['', ''],
      ['', ''],
    ]
  );
  await page.close();
}
try {
  await browsers(async (browser, key) => {
    const report = { browser: key, version: browser.version() };
    await integration(browser);
    await demo(browser, key, url, 1, report);
    await demo(browser, key, pathToFileURL(resolve('dist/LiquidGlass.html')).href, 2, report);
    await writeFile('.test-output/' + key + '-verify.json', JSON.stringify(report, null, 2));
    console.log(key, 'ok');
  });
} finally {
  server.close();
}
