import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';

const clips = JSON.parse(await readFile('demo/phone-data.json', 'utf8'));
clips.tabs = JSON.parse(await readFile('demo/phone-tab.json', 'utf8'));
const swatches = JSON.parse(await readFile('demo/phone-crest.json', 'utf8'));
const recorded = JSON.parse(await readFile('demo/phone-color.json', 'utf8')).crests[1];
// The table displays rounded RGB but compares the unrounded channels.
// Compare every row to the saved survey, including background and crest.
function expectedDeltas(edge) {
  const { background, crest } = recorded[edge];
  const { off, base, neutral, on } = swatches[edge];
  return [background, off, base, neutral, on, crest].map(([r, g, b]) =>
    (edge === 'left' ? b - r : g - (r + b) / 2).toFixed(1)
  );
}
const { server, url } = await serve();
const local = pathToFileURL(resolve('dist/LiquidGlass-phone.html')).href;
await mkdir('.test-output', { recursive: true });
function rgb(src, x, y) {
  const p = 4 * (y * src.width + x);
  return Array.from(src.data.subarray(p, p + 3));
}
const delay = (page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
// Focus should brighten the magnifier, leaving every arc of the glass
// and the region that used to carry a second, blue outline unchanged.
// Sample the desktop and fitted mobile widths after the spring settles.
async function focusBorder(p, path) {
  const stage = p.locator('#liftStage');
  const shell = stage.locator('.lg-search');
  const field = p.locator('#liftSearch');
  await stage.evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await p.locator('#liftGuide').focus();
  await delay(p);
  const grab = async (name) =>
    PNG.sync.read(await stage.screenshot({ path: path + '-' + name + '.png', caret: 'hide' }));
  const base = await grab('rest');
  const restingSize = await p.locator('#liftNow').textContent();
  const layout = await stage.boundingBox();
  const box = await shell.boundingBox();
  const { width, height } = box;
  const compare = async (name) => {
    assert(await field.evaluate((n) => document.activeElement === n));
    const current = await grab(name);
    assert.equal(base.width, current.width);
    assert.equal(base.height, current.height);
    assert.deepEqual(await shell.boundingBox(), box);
    const cx = box.x - layout.x + width / 2;
    const cy = box.y - layout.y + height / 2;
    let pixels = 0,
      altered = 0,
      changedIcon = 0,
      max = 0;
    for (let y = 0; y < base.height; y++)
      for (let x = 0; x < base.width; x++) {
        const dx = x + 0.5 - cx,
          dy = y + 0.5 - cy;
        const edge = Math.hypot(Math.max(0, Math.abs(dx) - (width - height) / 2), dy) - height / 2;
        if (edge > 7) continue;
        const i = (y * base.width + x) * 4;
        let delta = 0;
        for (let c = i; c < i + 3; c++)
          delta = Math.max(delta, Math.abs(current.data[c] - base.data[c]));
        if (edge >= -4) {
          pixels++;
          max = Math.max(max, delta);
          if (delta > 3) altered++;
        } else if (dx < -width / 2 + 0.8 * height && delta > 10) changedIcon++;
      }
    console.log(path, name, { pixels, altered, max, changedIcon });
    assert(pixels > 3000 && altered === 0, 'focus changed the glass edge');
    assert(changedIcon > 20, 'missing magnifier focus indication');
  };
  await p.keyboard.press('Tab');
  await compare('keyboard');
  await field.blur();
  await field.click({ delay: 85 });
  // A spring can cross the identity before the following undershoot.
  // The driver clears its inline matrix only at rest. Wait for light and
  // the demo's live dimensions too, then let the compositor present them.
  await p.waitForFunction((size) => {
    const shell = document.querySelector('#liftRack .lg-search');
    return (
      shell.querySelector('[data-liquid-glass]').style.transform === '' &&
      shell.querySelector('[data-glass-light]').style.opacity === '0' &&
      document.getElementById('liftNow').textContent === size
    );
  }, restingSize);
  await delay(p);
  await compare('click');
  assert.equal(await p.locator('#liftNow').textContent(), restingSize);
  await field.blur();
}
async function verify(browser, key, offline) {
  const p = await browser.newPage({
    viewport: { width: 1280, height: 910 },
    colorScheme: 'dark',
    hasTouch: true,
  });
  const errors = [],
    remote = [];
  p.setDefaultTimeout(6500);
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.stack);
  });
  p.on('request', (r) => {
    const u = r.url();
    if (!/^(blob|data|about):/.test(u) && u !== local && (offline || !u.startsWith(url)))
      remote.push(u.slice(0, 120));
  });
  const tag = '.test-output/' + key + '-reference-' + (offline ? 'file' : 'module');
  await p.goto(offline ? local : url + '/demo/phone.html');
  await p.waitForSelector('body[data-ready]');
  const frame = p.frames()[1];
  await p.evaluate(() => document.fonts.ready);
  await frame.evaluate(() => document.fonts.ready);
  const scene = (name) => p.click('[data-key=' + name + ']');
  const mark = (name) => p.locator('#jump button').getByText(name, { exact: true }).click();
  const pose = async (selector) =>
    frame
      .locator(selector)
      .first()
      .evaluate((el) => {
        const r = el.getBoundingClientRect(),
          s = getComputedStyle(el);
        return {
          x: r.x,
          y: r.y,
          w: r.width,
          h: r.height,
          m: new DOMMatrix(s.transform === 'none' ? undefined : s.transform).toJSON(),
          color: s.color,
          opacity: +s.opacity,
        };
      });
  const snapshot = async (name) => {
    await delay(p);
    return PNG.sync.read(await p.locator('#frame').screenshot({ path: tag + '-' + name + '.png' }));
  };
  const open = () => frame.waitForSelector('.lg-menu-layer:popover-open[data-state=open]');
  const dormant = () => frame.waitForSelector('.lg-menu-layer:popover-open', { state: 'hidden' });
  const press = () => p.click('#live');
  const face = '#more [data-liquid-glass]';
  assert.equal(await p.textContent('#frames'), '4432');
  assert.equal(await p.textContent('#black50'), '3.83');
  assert.equal(await p.textContent('#gray95'), '6.53');
  assert.equal((await pose('.lg-morph-frame')).h, 150);
  await p.screenshot({ path: tag + '-lab.png', fullPage: true });
  await mark('最亮');
  assert.equal(await p.textContent('#peak'), '740.9');
  assert.equal(await p.textContent('#pool'), '650.6');
  const peak = await pose(face);
  assert(peak.w >= 54 && peak.w <= 57);
  await p.click('#prev');
  assert((await pose(face)).w > peak.w + 2);
  await p.click('#next');
  assert.equal(await p.locator('#seek').inputValue(), '1274');
  await p.focus('#seek');
  await p.keyboard.press('ArrowRight');
  assert.equal(await p.locator('#seek').inputValue(), '1300');
  assert((await pose('.lg-morph-frame')).w > 80);
  await mark('图标重现');
  assert((await pose('.lg-return-symbol')).opacity > 0.45);
  await scene('slide');
  const end = await pose('.lg-menu-capsule');
  assert(end.w === 230 && end.h === 36 && end.y > 151 && end.opacity === 1);
  await mark('跨过分隔线');
  const mid = await pose('.lg-menu-capsule');
  assert(Math.abs(mid.y - 88.5) < 1);
  await mark('拉住');
  const pulled = await pose('.lg-morph-frame');
  assert(pulled.w < 242 && pulled.h > 155 && !pulled.m.b && !pulled.m.c);
  await scene('toolbar');
  let image = await snapshot('merge');
  assert.equal(image.width, 375);
  // A mask on the pane alone can fail inside a clipped superellipse.
  // In particular check *outside* the lens and inside its box.
  assert(Math.max(...rgb(image, 240, 48)) < 3, 'toolbar leaked outside a continuous clip');
  await mark('短滑松手');
  assert.equal(await p.inputValue('#seek'), '2789');
  const quick = await pose('#entries');
  assert(Math.abs(quick.x / quick.w - 329 / 1126) < 0.001);
  await mark('首次分开');
  assert.equal(await p.inputValue('#seek'), '3020');
  await mark('并拢');
  assert.equal(await p.inputValue('#seek'), '3622');
  await mark('左侧探出');
  assert.equal(await p.inputValue('#seek'), '5568');
  await mark('向右滑');
  // The transparent margin around a fused lens changes with overshoot.
  // Compare its visible midline at 4906/600 s instead. Source pixels
  // [857,1078) are above 0.45 nit on the black background, y=216.
  image = await snapshot('bar-pull');
  const solid = [];
  for (let x = 230; x < image.width; x++) if (rgb(image, x, 72)[0] > 14) solid.push(x);
  assert(Math.abs(solid.length - 221 / 3) < 1.1);
  assert(Math.abs(solid[0] - 857 / 3) < 1.1);
  assert(Math.abs(solid.at(-1) + 1 - 1078 / 3) < 1.1);
  await mark('落定');
  assert((await pose('#create')).w === 44);
  await scene('accent');
  image = await snapshot('blue');
  assert(Math.max(...rgb(image, 124, 19)) < 3, 'pressed toolbar painted a rectangle');
  assert.equal(await p.textContent('#peak'), '1492.7');
  assert.equal(await p.textContent('#pool'), '1407.8');
  const bright = '#addHost [data-liquid-glass]';
  assert((await pose(bright)).w > 130);
  await mark('向左拉');
  const left = await pose(bright);
  assert(left.m.e < -4 && !left.m.b && !left.m.c);
  await mark('松手');
  const sizes = async () =>
    frame.evaluate(() => {
      return ['#fps', '.lg-range .lg-knob'].map((k) => {
        const r = document.querySelector(k).getBoundingClientRect();
        return [r.width, r.height, r.y + r.height / 2];
      });
    });
  await scene('alert');
  const rest = await pose('#address');
  assert(Math.abs(rest.w - 320) < 1 && Math.abs(rest.h - 274) < 2);
  await mark('出现');
  const entering = await pose('#address');
  assert(Math.abs(entering.w - 352) < 2 && Math.abs(entering.opacity - 0.506) < 0.028);
  await mark('按住确认');
  assert(Math.abs((await pose('#address')).w - 324) < 1.5);
  await mark('淡出');
  const leaving = await pose('#address');
  assert(Math.abs(leaving.w - 321) < 2 && Math.abs(leaving.opacity - 0.4) < 0.035);
  await mark('提示');
  assert(await frame.locator('#warning').isVisible());
  await scene('sidebar');
  assert(Math.abs((await pose('#home')).x - 664 / 3) < 1.8);
  assert.equal((await pose('#pixels')).x, 55);
  await mark('落定');
  assert.equal((await pose('#home')).x, 407);
  await scene('tip');
  const bubble = await pose('.lg-callout');
  assert(Math.abs(bubble.x - 103) < 1 && Math.abs(bubble.y - 102) < 1);
  assert(Math.abs(bubble.w - 240) < 1.5 && Math.abs(bubble.h - 92) < 1);
  await p.click('#wide');
  await delay(p);
  assert((await p.locator('#frame').boundingBox()).width > 500);
  assert(await frame.locator('.lg-callout').isVisible());
  await p.click('#wide');
  await mark('消失');
  const tip = await pose('.lg-callout');
  assert(tip.w < 150 && tip.y > bubble.y + 32);
  assert(Math.abs(tip.y + tip.h - 194) < 1);
  await scene('segment');
  const lens = await frame.evaluate(() =>
    Array.from(document.querySelectorAll('#fps span')).map((el) => el.getBoundingClientRect().height)
  );
  assert(Math.max(...lens) > 37);
  await scene('slider');
  const at = await sizes();
  assert(at[1][0] > 48 && at[1][1] > 29);
  await mark('落下');
  await p.click('#next');
  assert((await sizes())[1][0] < 42);
  for (const [name, recording] of Object.entries({
    menu: 'menu',
    slide: 'menu',
    toolbar: 'folders',
    accent: 'controls',
    alert: 'controls',
    sidebar: 'controls',
    tip: 'controls',
    segment: 'controls',
    slider: 'controls',
    tabbar: 'tabs',
  })) {
    await scene(name);
    const actual = await p.evaluate(() =>
      [...document.querySelectorAll('#jump button')].map((b) => {
        b.click();
        return [
          +document.querySelector('#seek').value,
          +document.querySelector('#peak').textContent,
          +document.querySelector('#pool').textContent,
        ];
      })
    );
    for (const [time, max, avg] of actual) {
      const item = clips[recording].frames.find(([pts]) => time === pts);
      assert(item && Math.abs(item[1] - max) < 0.051 && Math.abs(item[2] - avg) < 0.051);
    }
  }
  await scene('menu');
  await p.selectOption('#speed', '1');
  await p.click('#restart');
  await p.waitForFunction(() => +document.getElementById('seek').value > 1300);
  await p.click('#play');
  assert.equal(await p.getAttribute('#play', 'aria-label'), '播放');
  await press();
  await dormant();
  await frame.tap('#more');
  await open();
  await frame.tap('#actions [data-value=grid]');
  await dormant();
  assert(await frame.locator('#entries').evaluate((el) => el.classList.contains('grid')));
  await frame.click('.lg-nav-bar .lg-back');
  await frame.waitForSelector('#notes:not([data-lg-moving]) #folderList');
  await frame.click('#folderList button:nth-child(1)');
  await frame.waitForSelector('#notes:not([data-lg-moving]) #entries');
  await frame.waitForSelector('[data-lg-tools=notes]:not([inert])');
  await frame.click('#more');
  await open();
  await p.keyboard.press('Escape');
  await dormant();
  await scene('slide');
  await frame.click('#actions [data-value=select]');
  await dormant();
  assert.equal(await p.getAttribute('#live', 'aria-pressed'), 'true');
  await scene('accent');
  await press();
  await frame.tap('#addHost');
  await frame.waitForSelector('#result:not(:empty)');
  await frame.waitForSelector('#address:modal');
  await frame.locator('#device').focus();
  assert.equal(
    await frame.locator('#device').evaluate((el) => getComputedStyle(el).outlineStyle),
    'none'
  );
  await frame.tap('#confirm');
  await frame.waitForSelector('#warning:modal');
  await frame.tap('#warning button');
  await frame.waitForSelector('#warning', { state: 'hidden' });
  await frame.tap('#addHost');
  await frame.tap('#example');
  await frame.waitForSelector('#address', { state: 'hidden' });
  assert.equal(await frame.textContent('#computer'), 'Studio 1');
  await scene('sidebar');
  await press();
  await frame.tap('#reveal');
  await frame.waitForSelector('#reveal[aria-expanded=true]');
  await frame.waitForFunction(
    () => Math.abs(document.getElementById('home').getBoundingClientRect().x - 407) < 0.5
  );
  await frame.tap('#favorite');
  await open();
  await frame.tap('#saveFps');
  await dormant();
  assert.equal(await frame.textContent('#saveFps'), '取消收藏');
  await frame.tap('#fps button:first-child');
  assert.equal(await frame.getAttribute('#fps button:first-child', 'aria-pressed'), 'true');
  await frame.focus('#rate');
  await p.keyboard.press('Home');
  assert.equal(await frame.locator('#rate').inputValue(), '0');
  await scene('menu');
  for (const paper of ['light', 'color', 'gray', 'black']) {
    await p.click('[data-paper=' + paper + ']');
    await delay(p);
    assert.equal(
      await frame.getAttribute('html', 'data-lg-theme'),
      paper === 'light' ? 'light' : 'dark'
    );
    if (paper === 'color') await snapshot('color');
  }
  const bands = await p.locator('#bands').screenshot();
  await p.focus('#offset');
  await p.keyboard.press('End');
  assert(!bands.equals(await p.locator('#bands').screenshot()));
  const buttons = await p
    .locator('#bands button')
    .evaluateAll((ls) => ls.map((el) => +el.querySelector('feDisplacementMap').getAttribute('scale')));
  assert.deepEqual(buttons, [0, 38]);
  const rim = p.locator('#rimDetails');
  await rim.locator('summary').click();
  assert.equal(await rim.locator('#rimPart option').count(), 9);
  const rimSlider = rim.locator('#rimStep');
  let seen = 0;
  for (const { profiles } of Object.values(clips)) {
    for (const [kind, rows] of Object.entries(profiles || {})) {
      await p.selectOption('#rimPart', kind);
      await rimSlider.focus();
      await p.keyboard.press('Home');
      for (const row of rows) {
        await p.selectOption('#rimFrame', String(row.pts));
        assert.equal(await rimSlider.inputValue(), '1');
        assert.equal(await p.textContent('#rimNit'), row.peaks[0].toFixed(2));
        assert.equal(await rim.locator('#rimPoints path').count(), row.peaks.length);
        assert((await p.textContent('#rimLocation')).includes(row.pixels[0].join(', ')));
        seen += row.peaks.length;
      }
    }
  }
  assert.equal(seen, 4087);
  await p.selectOption('#rimPart', 'add');
  await p.click('#rimPeak');
  const add = clips.controls.profiles.add[0];
  assert.equal(Number(await rimSlider.inputValue()), 1 + add.peaks.indexOf(Math.max(...add.peaks)));
  await p.focus('#rimSlice');
  await p.keyboard.press('End');
  assert.equal(await p.textContent('#rimSliceValue'), add.across.at(-1).toFixed(3) + ' nit');
  await p.locator('#rimMap').scrollIntoViewIfNeeded();
  const mapBox = await p.locator('#rimMap').boundingBox();
  await p.touchscreen.tap(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2);
  const picked = Number(await rimSlider.inputValue());
  assert(picked > 1 && picked < add.peaks.length);
  await p.selectOption('#rimPart', 'sidebar');
  await p.selectOption('#rimFrame', '9671');
  await p.locator('#rimBars').click({ position: { x: 6, y: 8 } });
  assert.equal(await p.locator('#rimSlice').inputValue(), '-2');
  await p.locator('#rimDetails').screenshot({ path: tag + '-ring.png' });
  await p.setViewportSize({ width: 320, height: 820 });
  await p.selectOption('#rimPart', 'add');
  await delay(p);
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await p.locator('#rimDetails').screenshot({ path: tag + '-ring-phone.png' });
  await rim.locator('summary').click();
  await p.setViewportSize({ width: 1280, height: 910 });
  await delay(p);
  const swatch = p.locator('#rgbAfter');
  assert.equal(await p.locator('#before i').count(), 48);
  assert((await p.textContent('#crestNote')).includes('11.54'));
  const blue = await swatch.textContent();
  assert.equal(await p.locator('#crestTable tbody tr').count(), 6);
  const diffs = () => p.locator('#crestTable tbody td:last-child').allTextContents();
  const leftDiff = await diffs();
  assert.deepEqual(leftDiff, expectedDeltas('left'));
  assert(+leftDiff[1] < 3 && +leftDiff[3] > 55 && Math.abs(+leftDiff[4] - +leftDiff[5]) < 1.5);
  const crestBlock = p.locator('#crestExperiment');
  await crestBlock.screenshot({ path: tag + '-crest.png' });
  await p.click('#edgePick [data-edge="1"]');
  assert.equal(await crestBlock.locator('[data-edge="1"]').getAttribute('aria-pressed'), 'true');
  const bottomDiff = await diffs();
  assert.deepEqual(bottomDiff, expectedDeltas('bottom'));
  assert(+bottomDiff[1] > 65 && +bottomDiff[4] < 1 && +bottomDiff[5] < 0);
  await crestBlock.locator('[data-edge="0"]').click();
  assert.deepEqual(await diffs(), leftDiff);
  await crestBlock.locator('[data-edge="1"]').click();
  await p.setViewportSize({ width: 320, height: 820 });
  await delay(p);
  await crestBlock.screenshot({ path: tag + '-crest-phone.png' });
  await p.setViewportSize({ width: 1280, height: 910 });
  assert((await p.textContent('#crestNote')).includes('6.74'));
  assert.notEqual(blue, await swatch.textContent());
  await p.focus('#probe');
  await p.keyboard.press('End');
  assert.equal(await p.textContent('#probeDepth'), '15.67 pt');
  assert.equal(await p.textContent('#pressFill'), '64.40');
  assert.equal(await p.textContent('#pressInk'), '650.60');
  assert.equal(await p.textContent('#restFill'), '0.99');
  assert.equal(await p.textContent('#restA'), '3.73');
  assert.equal(await p.textContent('#pressA'), '157.34');
  assert.equal(await p.textContent('#pressB'), '288.14');
  assert.equal(await p.textContent('#pressPeak'), '314.00');
  assert.equal(await p.textContent('#edgeNit'), '314.00');
  assert.equal(await p.locator('#edgePoints path').count(), 104);
  assert.match(await p.textContent('#edgeScope'), /26 \/ 104/);
  await p.locator('#edgeMap').scrollIntoViewIfNeeded();
  const disc = await p.locator('#edgeMap').boundingBox();
  await p.mouse.click(disc.x + disc.width / 2, disc.y + 15);
  assert([1, 104].includes(+(await p.inputValue('#edgeStep'))));
  await p.click('#edgePeak');
  assert.equal(await p.textContent('#edgeNit'), '314.00');
  await p.locator('#zones').screenshot({ path: tag + '-active-circle.png' });
  await p.click('[data-zone="accent"]');
  assert.equal(await p.textContent('#pressFill'), '33.94');
  assert.equal(await p.textContent('#pressA'), '101.06');
  assert.equal(await p.textContent('#pressB'), '140.03');
  assert.equal(await p.locator('#edgePoints path').count(), 220);
  assert.match(await p.textContent('#edgeScope'), /0 \/ 220/);
  await p.focus('#edgeStep');
  await p.keyboard.press('End');
  assert.match(await p.textContent('#edgeCount'), /下边 110 \/ 110/);
  await p.locator('#zones').screenshot({ path: tag + '-active-button.png' });
  assert(await p.isVisible('#spotDetail'));
  assert.equal(await p.textContent('#spread'), '31.9 pt');
  assert.equal(await p.textContent('#pressInk'), '1407.76');
  await p.focus('#contactStep');
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowRight');
  assert.equal(await p.textContent('#pressFill'), '9.23');
  assert.equal(await p.textContent('#spread'), '70.1 pt');
  assert.equal(await p.textContent('#pressA'), '28.28');
  assert.equal(await p.textContent('#pressB'), '30.32');
  assert.match(await p.textContent('#edgeLocation'), /2050, /);
  assert.equal(await p.inputValue('#edgeStep'), '220');
  await p.click('#seeContact');
  assert.equal(await p.locator('#seek').inputValue(), '2839');
  assert.equal(await p.locator('body').getAttribute('data-chapter'), 'accent');
  await p.click('[data-zone="menu"]');
  assert(await p.isVisible('#spotDetail'));
  assert.match(await p.textContent('#spotNote'), /44\.3/);
  await p.click('#seeContact');
  assert.equal(await p.locator('#seek').inputValue(), '1274');
  assert.equal(await p.locator('body').getAttribute('data-chapter'), 'menu');
  await p.focus('#contactStep');
  await p.keyboard.press('End');
  assert.match(await p.textContent('#spotNote'), /26\.0/);
  assert.match(await p.textContent('#edgeScope'), /40 \/ 104/);
  assert.equal(await p.textContent('#pressA'), '174.73');
  assert.equal(await p.textContent('#pressB'), '266.35');
  await p.click('#seeContact');
  assert.equal(await p.inputValue('#seek'), '3010');
  assert((await pose(face)).w > 54);
  await snapshot('second');
  await p.keyboard.press('ArrowRight');
  assert.equal(await p.inputValue('#seek'), '3020');
  assert(Math.abs((await pose('.lg-morph-frame')).w - 157 / 3) < 1);
  await mark('再次收回');
  assert((await pose('.lg-return-symbol')).opacity > 0.45);
  const lift = p.locator('#pressScale');
  const egg = p.locator('#liftRack');
  await lift.scrollIntoViewIfNeeded();
  assert.equal(await p.textContent('#roundGain'), '15.92');
  assert.equal(await p.textContent('#captionCount'), '16');
  assert.equal(await p.textContent('#captionGain'), '16.02');
  assert.equal(await p.textContent('#captionRange'), '15.95–16.07');
  const guide = p.getByRole('checkbox', { name: '原始轮廓' });
  await focusBorder(p, tag + '-focus');
  const stroke = () => egg.evaluate((n) => getComputedStyle(n, '::after').borderTopStyle);
  assert.equal(await stroke(), 'none');
  await guide.check();
  assert.equal(await stroke(), 'dashed');
  for (const [w, hold, ratio] of [
    [44, '60 × 60', '+36.36%'],
    [116, '132 × 50.07', '+13.79%'],
    [320, '336 × 46.2', '+5%'],
  ]) {
    await p.locator('#liftExamples [data-width="' + w + '"]').click();
    await delay(p);
    assert.equal(await p.textContent('#longFactor'), ratio);
    const box = await egg.boundingBox();
    await p.mouse.move(box.x + box.width * 0.34, box.y + box.height / 2);
    await p.mouse.down();
    await p.waitForFunction((target) => document.getElementById('liftNow').textContent === target, hold);
    assert.deepEqual(await egg.boundingBox(), box, 'rest outline moved');
    if (w === 320) await lift.screenshot({ path: tag + '-lift.png' });
    await p.mouse.up();
    await p.waitForFunction((n) => document.getElementById('liftNow').textContent === n + ' × 44', w);
  }
  await guide.uncheck();
  assert.equal(await stroke(), 'none');
  assert.equal(await p.textContent('#areaSize'), '334.95 × 46.06');
  assert.equal(await p.textContent('#shortSize'), '336 × 46.2');
  await p.locator('#liftShort').press('End');
  assert.equal(await p.textContent('#longSize'), '336 × 84');
  assert.notEqual(await p.textContent('#areaSize'), '334.95 × 46.06');
  assert.equal(await p.textContent('#shortSize'), '349.09 × 87.27');
  await p.locator('#liftShort').press('Home');
  for (let i = 0; i < 4; i++) await p.locator('#liftShort').press('ArrowRight');
  assert.equal(await p.textContent('#longSize'), '336 × 37.8');
  assert.equal(await p.textContent('#shortSize'), '333.09 × 37.47');
  assert.equal((await p.locator('#liftRack .lg-search').boundingBox()).height, 36);
  await p.locator('#liftExamples [data-width="320"]').click();
  for (const width of [1024, 820, 768, 390, 320]) {
    await p.setViewportSize({ width, height: 820 });
    await delay(p);
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(overflow <= 1, width + ' overflowed ' + overflow);
    await scene('tip');
    await delay(p);
    assert(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1));
    await scene('menu');
    if (width === 390) {
      await p.screenshot({ path: tag + '-phone.png', fullPage: true });
      await focusBorder(p, tag + '-focus-390');
    }
  }
  const remain = await p.evaluate(() => document.querySelectorAll('#stage').length);
  assert.equal(remain, 1);
  assert.deepEqual(errors, []);
  assert.deepEqual(remote, []);
  await p.close();
  console.log(
    (offline ? 'offline' : 'module') +
      ' phone replay, gestures, theme, optical controls and responsive layout OK'
  );
}
try {
  await browsers(async (browser, key) => {
    await verify(browser, key, true);
    await verify(browser, key, false);
  });
} finally {
  server.close();
}
