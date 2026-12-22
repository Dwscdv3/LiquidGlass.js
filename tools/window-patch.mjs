// Sample only a registered region of our own nonce-titled local browser
// window. The native helper returns FP16 luminance statistics, not images.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';

export async function measureWindow({ size = '1200,900', colorScheme = 'dark', kind, setup }, measure) {
  const [channel = 'chrome', mode = 'normal'] = process.argv.slice(2);
  assert(['chrome', 'msedge'].includes(channel));
  assert(['normal', 'experimental'].includes(mode));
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
      '--window-size=' + size,
      experimental ? flag : '--no-experiments',
    ],
  });
  try {
    const cdp = await browser.newBrowserCDPSession();
    const args = (await cdp.send('Browser.getBrowserCommandLine')).arguments;
    assert.equal(args.includes(flag), experimental);
    const p = await browser.newPage({ viewport: null, offline: true, colorScheme });
    const errors = [];
    p.on('pageerror', (e) => {
      console.error(e);
      errors.push(e.message);
    });
    await setup(p);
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
    const sample = patchSampler(p, token, data);
    await measure({ p, frame, sample, data });
    assert.deepEqual(errors, []);
    const name = (channel === 'msedge' ? 'edge' : channel) + (experimental ? '-experimental' : '');
    await writeFile(
      '.test-output/' + name + '-' + kind + '-hdr.json',
      JSON.stringify(data, null, 2) + '\n'
    );
    return data;
  } finally {
    await browser.close();
  }
}

function patchSampler(p, token, data) {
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
  return sample;
}
