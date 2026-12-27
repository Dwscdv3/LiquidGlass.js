// Run after npm run build. The SDR reference clips remain optional and local.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { browsers } from './browsers.mjs';

const dir = '.test-output/light-review/';
await mkdir(dir, { recursive: true });
const source = await readFile('test/light-review.html', 'utf8');
await writeFile(dir + 'index.html', source.replace('<base href="../"', '<base href="../../"'));

await browsers(async (browser, key) => {
  const p = await browser.newPage({ viewport: { width: 1380, height: 1150 }, colorScheme: 'light' });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => {
    if (r.url().startsWith('http')) errors.push(r.url());
  });
  await p.goto(pathToFileURL(dir + 'index.html').href);
  await p.waitForSelector('#steps [aria-pressed=true]');
  for (const [file, selector] of [
    ['.cache/light-review/notes.mp4', '.notes-crop video'],
    ['.cache/light-review/slider.mp4', '.slider-crop video'],
    [dir + 'phone.png', '.tabs-crop img'],
  ]) {
    if (!existsSync(file)) continue;
    await p.waitForFunction((s) => {
      const el = document.querySelector(s);
      return el && (el.naturalWidth || (el.readyState >= 2 && !el.seeking));
    }, selector);
  }
  async function checkPhoto(file, index) {
    await p.waitForFunction(
      (name) =>
        [...document.querySelectorAll('.scene img')].every(
          (img) => img.src.endsWith('/' + name + '.webp') && img.naturalWidth && img.complete
        ),
      file
    );
    const selected = '.scene .lg-tabs button:nth-child(' + index + ')[aria-pressed="true"]';
    assert.equal(await p.locator(selected).count(), 2);
    const views = await p
      .locator('.scene img')
      .evaluateAll((images) =>
        images.map((im) => [im.width, im.height, getComputedStyle(im).objectPosition])
      );
    assert.equal(views.length, 3);
    assert.deepEqual(views[1], views[2]);
  }
  await checkPhoto('coast', 1);
  await p.waitForTimeout(650);
  const hdr = await p.evaluate(() => matchMedia('(dynamic-range: high)').matches);
  if (!hdr) await p.screenshot({ path: dir + key + '-preview.png', fullPage: true });
  const level = async () => p.getAttribute('#steps [aria-pressed=true]', 'data-n');
  assert.equal(await level(), hdr ? '15' : '0');
  assert.equal(await p.locator('#steps button').count(), 7);
  assert.equal(await p.locator('#steps :disabled').count(), hdr ? 0 : 6);
  const face = '[data-glass-face-light]';
  const current = p.locator('.item:last-child ' + face);
  const reference = p.locator('.item:nth-child(2) ' + face);
  assert.equal(await current.count(), hdr ? 5 : 0);
  assert.equal(await reference.count(), hdr ? 5 : 0);
  const alphas = (layers) =>
    layers.evaluateAll((els) => els.map((el) => Number(getComputedStyle(el).opacity)));
  for (const [n, alpha] of [
    [0, 0],
    [2, 0.01],
    [4, 0.02],
    [6, 0.03],
    [10, 0.052],
    [15, 0.077],
    [20, 0.101],
  ]) {
    if (n && !hdr) continue;
    await p.click('[data-n="' + n + '"]');
    assert.equal(await level(), String(n));
    assert.deepEqual(await alphas(current), hdr ? Array(5).fill(alpha) : []);
    assert.deepEqual(await alphas(reference), hdr ? Array(5).fill(0) : []);
    if (n === 15)
      assert.equal(
        await p.evaluate(() => document.body.style.getPropertyValue('--lg-hdr-face-opacity')),
        ''
      );
  }
  await p.click('#photos .item:last-child .lg-tabs button:nth-child(2)');
  await checkPhoto('alpine', 2);
  const tint = () =>
    p
      .locator('.scene .lg-button [data-glass-tint]')
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
  const regular = await tint();
  assert.equal(regular.length, 4);
  await p.selectOption('#variant', 'clear');
  assert.deepEqual(await tint(), Array(4).fill('rgba(0, 0, 0, 0)'));
  await p.locator('.scene .next').first().click();
  await checkPhoto('dunes', 3);
  await p.locator('.scene .prev').last().click();
  await checkPhoto('alpine', 2);
  await p.press('#pan', 'End');
  assert.deepEqual(
    await p
      .locator('.scene img')
      .evaluateAll((imgs) => imgs.map((img) => getComputedStyle(img).objectPosition)),
    Array(3).fill('100% 50%')
  );
  await p.click('#hold');
  await p.press('.trial .track input', 'ArrowRight');
  const values = () => p.locator('.track input').evaluateAll((els) => els.map((el) => el.value));
  assert.deepEqual(await values(), ['27', '27']);
  await p.click('.trial .lg-tabs button:nth-child(1)');
  await p.click('#home');
  await checkPhoto('coast', 1);
  assert.equal(await p.inputValue('#variant'), 'regular');
  assert.deepEqual(await tint(), regular);
  assert.equal(await p.inputValue('#pan'), '50');
  assert.equal(await level(), hdr ? '15' : '0');
  assert.deepEqual(await values(), ['26', '26']);
  assert.equal(await p.getAttribute('#hold', 'aria-pressed'), 'true');
  assert.equal(await p.locator('#rows .lg-tabs button:nth-child(4)[aria-pressed=true]').count(), 2);
  // Exercise the production material without the preview's comparison overrides.
  const appearance = () =>
    p
      .locator('.trial .back > [data-liquid-glass]')
      .evaluate((el) => [
        getComputedStyle(el).boxShadow,
        getComputedStyle(el.querySelector('[data-glass-tint]')).boxShadow,
      ]);
  const light = await appearance();
  assert.match(light[0], /6px 21px/);
  assert.match(light[1], /1.5px/);
  await p.evaluate(() => LiquidGlassJS.setTheme(document.documentElement, 'dark'));
  assert.equal(await p.locator(face).count(), 0);
  const dark = await appearance();
  assert.match(dark[0], /9px 28px/);
  assert.equal(dark[1], 'none');
  await p.evaluate(() => LiquidGlassJS.setTheme(document.documentElement, 'light'));
  assert.deepEqual(await appearance(), light);
  assert.deepEqual(await alphas(current), hdr ? Array(5).fill(0.077) : []);
  if (hdr) {
    const states = await p.evaluate(async () => {
      const { glassFor } = LiquidGlassJS;
      const button = document.querySelector('.trial .back');
      const glass = glassFor(button);
      const result = [];
      for (const options of [
        { peak: 1 },
        { peak: 2.4, shine: 0 },
        { shine: 1, light: 'sdr' },
        { light: 'avif' },
        { light: 'auto' },
      ]) {
        glass.set(options);
        await glass.syncLight();
        result.push(button.querySelectorAll('[data-glass-face-light]').length);
      }
      return result;
    });
    assert.deepEqual(states, [0, 0, 0, 0, 1]);
  }
  await p.evaluate(() => scrollTo(0, 0));
  for (const width of [1100, 853, 760, 390, 320]) {
    await p.setViewportSize({ width, height: 844 });
    await p.waitForTimeout(180);
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await checkPhoto('coast', 1);
    if (!hdr && width === 390) {
      await p.waitForFunction(() =>
        [...document.querySelectorAll('[data-glass-selector]')].every(
          (el) => +getComputedStyle(el).opacity === 0
        )
      );
      await p.screenshot({ path: dir + key + '-mobile.png', fullPage: true });
    }
  }
  assert.deepEqual(errors, []);
  console.log(key, hdr ? 'HDR' : 'SDR', 'photo and light controls passed');
});
