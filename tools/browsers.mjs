import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
if (existsSync('.cache/browsers')) process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('.cache/browsers');
const { chromium, firefox, webkit } = await import('playwright');
const configurations = {
  chrome: [chromium, { channel: 'chrome' }],
  'chrome-experimental': [
    chromium,
    { channel: 'chrome', args: ['--enable-experimental-web-platform-features'] },
  ],
  edge: [chromium, { channel: 'msedge' }],
  firefox: [firefox, {}],
  webkit: [webkit, {}],
  software: [
    chromium,
    { channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] },
  ],
  chromium: [chromium, {}],
};

export async function browsers(run, args = []) {
  const list = process.argv.slice(2);
  for (const key of list.length ? list : ['chrome', 'edge']) {
    let browser;
    try {
      const [engine, config] = configurations[key];
      browser = await engine.launch({
        ...config,
        args: [...(config.args || []), ...args],
        headless: !process.env.GLASS_HEADED,
        ignoreDefaultArgs: ['--force-color-profile=srgb'],
      });
      console.log(key, browser.version());
      await run(browser, key);
    } catch (e) {
      console.error(key, e.stack || e.message);
      process.exitCode = 1;
    } finally {
      await browser?.close();
    }
  }
}
