// Sample only a nonce-titled local gallery containing the generated fixtures.
// Windows Graphics Capture reads one registered region at a time in FP16.
// Run tools/compile-levels.cmd and tools/build-gallery.mjs first.
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const [channel = 'chrome', mode = 'normal'] = process.argv.slice(2);
const token = randomBytes(16).toString('hex');
const flag = '--enable-experimental-web-platform-features';
const experimental = mode === 'experimental';
const browser = await chromium.launch({
  channel,
  headless: false,
  ignoreDefaultArgs: ['--force-color-profile=srgb'],
  args: [
    '--enable-automation',
    '--window-position=68,48',
    '--window-size=1584,956',
    experimental ? flag : '--no-experiments',
  ],
});
try {
  const cdp = await browser.newBrowserCDPSession();
  const args = (await cdp.send('Browser.getBrowserCommandLine')).arguments;
  assert.equal(args.includes(flag), experimental);
  const p = await browser.newPage({ viewport: null, offline: true, colorScheme: 'light' });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(pathToFileURL('dist/ColorGallery-preview.html').href);
  await p.waitForFunction(() => document.querySelector('.card img')?.naturalWidth > 0);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(750);
  const data = await p.evaluate((id) => {
    document.title = 'LiquidGlass-HDR-' + id;
    return {
      w: innerWidth,
      h: innerHeight,
      dpr: devicePixelRatio,
      hdr: matchMedia('(dynamic-range:high)').matches,
    };
  }, token);
  Object.assign(data, { channel, experimental, version: browser.version(), samples: {} });
  console.log(data);
  assert.equal(data.dpr, 1);
  assert.equal(data.hdr, true);
  await p.clock.install();
  await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now() + 1600)));
  const frame = async (ms) => {
    await p.clock.runFor(ms);
    await p.waitForTimeout(100);
  };
  const box = async (selector) => {
    const b = await p.locator(selector).first().boundingBox();
    assert(b, selector);
    return [b.x + b.width / 2, b.y + b.height / 2, b.width, b.height].map(Math.round);
  };
  async function sample(label, [x, y, w, h]) {
    await p.evaluate(
      ([x, y, h]) => {
        const mark = document.createElement('i');
        mark.id = 'wgc-registration';
        mark.setAttribute('popover', 'manual');
        mark.style.cssText =
          'position:fixed;inset:auto;display:block;padding:0;border:0;margin:0;left:' +
          (x - 9) +
          'px;top:' +
          (y - Math.floor(h / 2) - 18) +
          'px;width:18px;height:6px;background:linear-gradient(to right,#f0f 6px,#0f0 6px 12px,white 12px);pointer-events:none';
        document.body.append(mark);
        mark.showPopover();
      },
      [x, y, h]
    );
    await p.waitForTimeout(125);
    let value;
    try {
      // The animation clock is stopped at this pose. A busy compositor
      // can delay closing a WGC session. Discard a timed-out process and
      // sample the same registered patch afresh, never its partial stdout.
      for (let attempt = 0; ; attempt++) {
        try {
          value = JSON.parse(
            execFileSync(
              '.test-output/levels.exe',
              [token, 'patch', data.w, data.h, x, y, w, h].map(String),
              { encoding: 'utf8', windowsHide: true, timeout: 18000 }
            )
          );
          assert(value.n > 0 && value.white > 0 && Number.isFinite(value.mean));
          break;
        } catch (error) {
          if (error.code !== 'ETIMEDOUT' || attempt >= 2) throw error;
          console.warn('Retrying timed out WGC sample', label);
        }
      }
    } finally {
      await p.evaluate(() => document.getElementById('wgc-registration')?.remove());
    }
    data.samples[label] = { x, y, w, h, ...value };
    console.log(label, [x, y, w, h], 'peak', value.peak, 'rim', value.rim, 'n>102', value.extended);
  }
  const setLevel = async (name, value) =>
    p.evaluate(
      ([name, value]) => {
        const el = document.getElementById('glass' + name);
        el.value = value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      },
      [name, value]
    );
  for (const theme of ['light', 'dark']) {
    const probe = (tag, rect) => sample(theme + '-' + tag, rect);
    await p.emulateMedia({ colorScheme: theme });
    await p.waitForTimeout(225);
    await frame(384);
    assert.equal(await p.locator('html').getAttribute('data-glass-appearance'), theme);
    const face = '#btnView > [data-liquid-glass]';
    const trigger = await box(face);
    for (const level of [0, 50, 100]) {
      await setLevel('Tint', level);
      await frame(48);
      await probe('rim-' + level, trigger);
    }
    await setLevel('Tint', 50);
    await frame(64);
    const [x, y] = trigger;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await frame(144);
    const joined = await p.locator('#btnView').evaluate((b) => b.hasAttribute('data-lg-joined'));
    data[theme + 'Linked'] = joined;
    await probe('pressed', await box(face));
    await probe('neighbour', await box('#btnConfig > [data-liquid-glass]'));
    await setLevel('Blur', 100);
    await frame(48);
    await probe('blurred', await box(face));
    await setLevel('Blur', 50);
    await p.mouse.up();
    await frame(1056);
    const pop = p.locator('#viewPopover');
    assert(await pop.isVisible());
    const rect = await pop.boundingBox();
    const sx = Math.round(rect.x + rect.width - 44),
      sy = Math.round(rect.y + 78);
    const blank = [sx, sy, 44, 44],
      far = [sx - 300, sy, 44, 44];
    await probe('menu', blank);
    await p.mouse.move(sx, sy);
    await p.mouse.down();
    await frame(176);
    await probe('spot', blank);
    await probe('far', far);
    await p.mouse.up();
    await frame(192);
    await probe('release', blank);
    await frame(544);
    await probe('settled', blank);
    const label = await p.locator('.glass-appearance .pop-label').evaluate((el) => {
      const text = new Range();
      text.selectNodeContents(el.firstChild);
      const b = text.getBoundingClientRect();
      return [
        Math.round(b.x + b.width / 2),
        Math.round(b.y + b.height / 2),
        Math.round(b.width + 8),
        Math.round(b.height + 6),
      ];
    });
    await probe('label', label);
    await p.mouse.move(label[0], label[1]);
    await p.mouse.down();
    await frame(144);
    await probe('label-lit', label);
    await probe('label-far', blank);
    await p.mouse.up();
    await frame(704);
    await probe('label-settled', label);
    await p.keyboard.press('Escape');
    await frame(1296);
    await probe('restored', await box(face));
    const category = '.sc-follow > [data-liquid-glass]';
    const follower = await box(category);
    await probe('follow', follower);
    await p.mouse.move(...follower.slice(0, 2));
    await p.mouse.down();
    await frame(176);
    await probe('follow-lit', await box(category));
    await p.mouse.move(120, 330);
    await p.mouse.up();
    await frame(1184);
    // The search field exceeds the registered window patch. Sample the
    // top edge directly and a blank area outside the 90px initial beam.
    const search = '.toolbar .lg-search > [data-liquid-glass]';
    const [mx, my] = await box(search);
    const border = async () => {
      const [x, y, , h] = await box(search);
      return [x, y - Math.floor(h / 2) + 4, 52, 12];
    };
    const outer = [mx + 127, my, 24, 16];
    await probe('search', await border());
    await probe('outer', outer);
    await p.mouse.move(mx, my);
    await p.mouse.down();
    await frame(176);
    await probe('search-lit', await border());
    await probe('outer-pressed', outer);
    await p.mouse.up();
    await frame(192);
    await probe('outer-release', outer);
    await frame(960);
    await probe('search-restored', await border());
    await probe('outer-settled', outer);
    await p.evaluate(() => document.activeElement.blur());
    await frame(256);
  }
  assert.deepEqual(errors, []);
  const name = (channel === 'msedge' ? 'edge' : channel) + (experimental ? '-experimental' : '');
  await writeFile('.test-output/' + name + '-gallery-hdr.json', JSON.stringify(data, null, 2) + '\n');
} finally {
  await browser.close();
}
