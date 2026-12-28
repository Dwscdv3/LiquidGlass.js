// Freeze only the real menu's animation clock. A settled screenshot misses
// the entire interval where the projected name used to travel alone.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { waitForStartup } from './gallery-checks.mjs';
import { PNG } from 'pngjs';
import { galleryFixture, galleryOrigin, routeGallery } from './gallery-fixture.mjs';

const avatar =
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180">' +
  '<rect width="240" height="180" fill="#f00999"/><rect width="40" height="180" fill="#33ee11"/></svg>';
async function avatarPixels(page, clip) {
  const { data } = PNG.sync.read(await page.screenshot({ clip }));
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2];
    if (r > 150 && g < 95 && b > 99 && r - b > 30) count++;
  }
  return count;
}

function advance({ action, ms }) {
  const menu = glassUI.account;
  const surface = menu.surface;
  if (action) menu[action]();
  cancelAnimationFrame(surface.raf);
  surface.raf = 0;
  while (ms > 0 && menu.visible) {
    const step = Math.min(1000 / 120, ms);
    surface.tick(surface.time + step);
    cancelAnimationFrame(surface.raf);
    surface.raf = 0;
    ms -= step;
  }
  const name = document.getElementById('accountName');
  const ink = surface.symbol.querySelector('span');
  return {
    visible: menu.visible,
    bitmap: !!surface.symbol.querySelector('canvas'),
    duplicate: !!surface.symbol.querySelector('[src], [id], [href]'),
    text: surface.symbol.textContent,
    caption: name.clientWidth > 1 ? name.textContent : '',
    offset: ink && ink.getBoundingClientRect().left - name.getBoundingClientRect().left,
    truncated: ink && getComputedStyle(ink).textOverflow === 'ellipsis',
  };
}

async function check(browser, width, mode) {
  const page = await browser.newPage({
    viewport: { width, height: 810 },
    colorScheme: 'dark',
    locale: 'zh-CN',
    serviceWorkers: 'block',
    offline: true,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const fixture = galleryFixture(width < 500);
  const long = mode === 'long' || mode === 'narrow';
  if (long) fixture.data('/api/accounts').accounts[0].name = '山野与湖边的清晨漫游日记';
  const { art } = fixture;
  fixture.art = (path) => (path === '/api/avatar/1001' ? avatar : art(path));
  await routeGallery(page, fixture, errors);
  // The app independently probes /api/avatar/* and retries pending images.
  // Count only the isolated replacement, outside that namespace.
  let requests = 0;
  await page.route(galleryOrigin + '/replacement.svg', (route) => {
    requests++;
    return route.fulfill({ contentType: 'image/svg+xml', body: avatar });
  });
  await page.goto(galleryOrigin, { waitUntil: 'domcontentloaded' });
  await waitForStartup(page);
  await page.waitForFunction(() => document.getElementById('accountAvatar').naturalWidth === 240);
  await page.evaluate(() => document.fonts.ready);
  // Exercise the toolbar's own container query, even with short fixture names.
  if (mode === 'compact')
    await page.locator('.toolbar .meta').evaluate((el) => (el.style.maxWidth = '23em'));
  if (mode === 'long') await page.locator('#btnAccount').evaluate((el) => (el.style.maxWidth = '8em'));
  const box = await page.locator('#btnAccount').boundingBox();
  const clip = {
    x: Math.floor(box.x) - 8,
    y: 0,
    width: Math.ceil(box.width) + 16,
    height: Math.ceil(box.y + box.height) + 8,
  };
  const frame = (ms, action) => page.evaluate(advance, { action, ms });
  const pixels = () => avatarPixels(page, clip);
  const still = await pixels();
  assert.ok(still > 400);
  await frame(4, 'open');
  assert.ok((await pixels()) > still * 0.9, 'avatar at lift');
  await frame(600);
  // Swap the decoded image while the menu owns the trigger.
  await page.locator('#accountAvatar').evaluate(async (img) => {
    img.src = '/replacement.svg';
    await img.decode();
  });
  await frame(260, 'close');
  const mid = await pixels();
  const end = await frame(190);
  const late = await pixels();
  assert.ok(end.visible && !end.duplicate);
  assert.equal(end.text, end.caption);
  // Narrow layouts can use an avatar-only circle. Exercise the truncated
  // label independently on desktop, even when the narrow layout omits it.
  const iconOnly =
    mode === 'compact' ||
    (mode === 'narrow' &&
      (await page
        .locator('.toolbar .meta')
        .evaluate((el) => getComputedStyle(el).display === 'contents')));
  assert.equal(!!end.caption, !iconOnly);
  if (end.caption) {
    assert.ok(Math.abs(end.offset) < 1, 'caption lands beside the avatar');
    assert.equal(end.truncated, long);
  }
  assert.ok(mid > still * 0.75 && late > still * 0.9, JSON.stringify({ width, still, mid, late }));
  assert.equal(requests, 1, 'the projected avatar must not refetch the source');
  const settled = await frame(80);
  assert.ok(!settled.visible && !settled.bitmap);
  await frame(600, 'open');
  assert.ok((await frame(260, 'close')).bitmap);
  assert.ok(!(await frame(600, 'open')).bitmap, 'release on reversal');
  await frame(600, 'close');
  assert.deepEqual(errors, []);
  console.log({ width, mode, still, mid, late });
  await page.close();
}

const channels = process.argv.slice(2);
if (!channels.length) channels.push('chrome', 'msedge');
for (const channel of channels) {
  const browser = await chromium.launch({ channel });
  try {
    await check(browser, 1376, 'normal');
    await check(browser, 1024, 'compact');
    await check(browser, 1376, 'long');
    await check(browser, 390, 'narrow');
  } finally {
    await browser.close();
  }
}
