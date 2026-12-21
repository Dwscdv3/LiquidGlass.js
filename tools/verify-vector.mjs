// A displacement field is data. Even a completely straight edge will
// look twisted when one component contaminates the other on the way
// through a colour-managed feImage. Probe the actual rendered material.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';

const live = process.env.GLASS_VECTOR_WGC === '1';
if (live) {
  assert.equal(process.platform, 'win32');
  process.env.GLASS_HEADED = '1';
}
const profiles = live ? ['windows'] : ['srgb', 'display-p3-d65', 'hdr10', 'rec2020'];
const { server, url } = await serve();
await mkdir('.test-output', { recursive: true });
const period = 24,
  k = (2 * Math.PI) / period;
const offset = (t) => ((t + period * 1.5) % period) - period / 2;

// Same 24px fundamental as the FP16 window probe. A DC change from
// the press light should not move the phase of a line.
function scan(image, columns) {
  const { width, height, data } = PNG.sync.read(image);
  const lines = [];
  const radius = columns ? 201 : 84,
    span = columns ? 24 : 96;
  for (let line = -radius; line <= radius; line++) {
    let a = 0,
      b = 0;
    for (let i = -span; i < span; i++) {
      const x = width / 2 + (columns ? line : i),
        y = height / 2 + (columns ? i : line);
      const g = data[4 * (y * width + x) + 1] / 255;
      a += Math.cos(k * (i + 0.5)) * g;
      b += Math.sin(k * (i + 0.5)) * g;
    }
    lines.push([Math.atan2(b, a) / k, Math.hypot(a, b) / span]);
  }
  return lines;
}

function measure(lines, columns, half) {
  // The FP16 registration mark sits just to the left of the glass.
  const center = lines.length >> 1,
    base = lines.at(-1)[0];
  const at = (i) => lines[center + i];
  const band = (sign) => {
    let worst = 0;
    for (let d = 4; d <= 26; d++) {
      const [phase, contrast] = at(sign * (half - d));
      assert(contrast > 0.045, `lost stripe contrast at ${sign * (half - d)}: ${contrast}`);
      const value = offset(phase - base);
      if (Math.abs(value) > Math.abs(worst)) worst = value;
    }
    return +worst.toFixed(3);
  };
  return {
    axis: columns ? 'Y' : 'X',
    negative: band(-1),
    positive: band(1),
    center: +offset(at(0)[0] - base).toFixed(3),
  };
}

async function probe(browser, key, profile) {
  const token = randomBytes(16).toString('hex');
  const page = await browser.newPage({
    viewport: { width: 1412, height: 910 },
    colorScheme: 'dark',
    deviceScaleFactor: 1,
  });
  const file = `.test-output/${key}-vector-${profile}`;
  const rows = [];
  if (!live) await page.clock.install();
  await page.goto(url + '/?probe=vertical#lab');
  await page.waitForFunction(() => document.querySelector('#active').textContent.includes('SVG'));
  const route = await page.locator('#active').textContent();
  assert.equal(await page.locator('#refraction').inputValue(), '50');
  assert.equal(await page.locator('#blur').inputValue(), '0');
  // Keep at least one period clear of the rounded ends of the short
  // side. Freeze compositor probes on known spring poses so the frame and
  // the bounding box cannot straddle the shrinking rim during release.
  await page.addStyleTag({ content: '#glass{border-radius:28px!important}' });
  if (!live) await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1800)));
  const glass = page.locator('#glass [data-liquid-glass]');
  const z = await page.locator('#glass').boundingBox();
  const x = Math.round(z.x + z.width / 2),
    y = Math.round(z.y + z.height / 2);
  assert.equal(z.width, 340);
  const clip = { x: x - 220, y: y - 90, width: 440, height: 180 };
  let args;
  if (live) {
    args = await page.evaluate(
      ({ token, x, y }) => {
        document.title = 'LiquidGlass-HDR-' + token;
        const m = document.createElement('i');
        m.style.cssText = `position:fixed;z-index:2147483646;left:${x - 212}px;top:${y - 3}px;width:18px;height:6px;background:linear-gradient(90deg,#f0f 0 6px,#0f0 6px 12px,#fff 12px);pointer-events:none`;
        document.body.append(m);
        return [innerWidth, innerHeight, x, y].map(String);
      },
      { token, x, y }
    );
  }
  for (const columns of [false, true]) {
    const stripes = columns ? 'horizontal' : 'vertical';
    if (columns) await page.locator('button[data-scene="6"]').evaluate((el) => el.click());
    assert.equal(await page.locator('#surface').getAttribute('data-scene'), columns ? '6' : '5');
    // Match the normal lab resize path after changing the border radius.
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    if (live) await page.waitForTimeout(220);
    else await page.clock.runFor(224);
    const read = async (state) => {
      const box = await glass.boundingBox();
      const half = Math.round((columns ? box.width : box.height) / 2);
      const lines = live
        ? JSON.parse(
            execFileSync('.test-output/levels.exe', [token, columns ? 'columns' : 'rows', ...args], {
              encoding: 'utf8',
              windowsHide: true,
              timeout: 15000,
            })
          )
        : scan(await page.screenshot({ clip, path: `${file}-${stripes}-${state}.png` }), columns);
      const row = { state, half, ...measure(lines, columns, half) };
      rows.push(row);
      return row;
    };
    await page.mouse.move(x, y);
    await read('rest');
    await page.mouse.down();
    if (live) {
      await page.waitForFunction(
        () => document.querySelector('#glass [data-liquid-glass]').getBoundingClientRect().width > 359
      );
      await page.waitForTimeout(430);
    } else {
      await page.clock.runFor(48);
      await read('press');
      await page.clock.runFor(560);
    }
    const held = await read('held');
    assert(held.half > (columns ? 177 : 63), 'no press lift');
    const map = await glass
      .locator('feDisplacementMap')
      .first()
      .evaluate((el) => [
        el.getAttribute('xChannelSelector'),
        el.getAttribute('yChannelSelector'),
        +el.getAttribute('scale'),
      ]);
    assert.deepEqual(map.slice(0, 2), ['A', 'G']);
    assert(map[2] >= 100, 'lost refraction');
    await page.mouse.up();
    if (live)
      await page.waitForFunction(
        () =>
          new DOMMatrix(
            document.querySelector('#glass [data-liquid-glass]').style.transform || undefined
          ).isIdentity
      );
    else {
      await page.clock.runFor(48);
      await read('release');
      await page.clock.runFor(112);
      await read('rebound');
      await page.clock.runFor(1280);
      assert(await glass.evaluate((el) => new DOMMatrix(el.style.transform || undefined).isIdentity));
    }
    await read('restored');
  }
  // Make sure a "fix" which suppresses the displacement cannot pass.
  if (!live) {
    await page.clock.resume();
    const lit = PNG.sync.read(await page.screenshot({ clip }));
    await page.fill('#refraction', '0');
    await page.waitForTimeout(150);
    const flat = PNG.sync.read(await page.screenshot({ clip }));
    let diff = 0;
    for (let i = 164; i < 276; i++)
      for (let j = 32; j < 48; j++) {
        const p = 4 * (j * 440 + i) + 1;
        diff += Math.abs(lit.data[p] - flat.data[p]);
      }
    assert(diff / (112 * 16) > 20, `no normal displacement under the top edge: ${diff / (112 * 16)}`);
  }
  await writeFile(file + '.json', JSON.stringify({ route, rows }, null, 2) + '\n');
  const worst = Math.max(...rows.flatMap((r) => [r.negative, r.positive, r.center].map(Math.abs)));
  console.log(key, profile, route, 'cross-axis excursion', worst, 'px');
  assert(worst < 0.75, JSON.stringify(rows));
  await page.close();
}

try {
  for (const profile of profiles) {
    const args = live
      ? ['--window-position=60,40', '--window-size=1460,1030']
      : ['--force-color-profile=' + profile];
    await browsers((browser, key) => probe(browser, key, profile), args);
  }
} finally {
  server.close();
}
