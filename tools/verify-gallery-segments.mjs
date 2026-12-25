// A backdrop-filter URL can be present while an opaque track still hides
// everything behind the lens. Compare the same held pose with just its SVG
// displacement scales zeroed, leaving blur, text, light and rim intact.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { galleryFixture, galleryOrigin, routeGallery } from './gallery-fixture.mjs';

const channels = process.argv.slice(2);
if (!channels.length) channels.push('chrome', 'msedge');
await mkdir('.test-output', { recursive: true });

async function compareLens(page, host, path) {
  await page.waitForFunction(() => {
    const el = document.querySelector('.media-seg');
    return el.dataset.lgLifted === 'held' && !LiquidGlassJS.controlFor(el).frame;
  });
  const lens = host.locator('[data-glass-selector]');
  const bounds = await host.boundingBox();
  const pose = await lens.boundingBox();
  const clip = {
    x: Math.floor(bounds.x) - 8,
    y: Math.floor(bounds.y) - 16,
    width: Math.ceil(bounds.width) + 16,
    height: Math.ceil(bounds.height) + 32,
  };
  const capture = async (name) =>
    PNG.sync.read(await page.screenshot({ clip, scale: 'css', path: path + name + '.png' }));
  const live = await capture('-live');
  const fields = lens.locator('feDisplacementMap');
  const scales = await fields.evaluateAll((nodes) => nodes.map((n) => +n.getAttribute('scale')));
  assert.equal(scales.length, 3);
  assert(scales.every((n) => n > 0));
  const set = (values) =>
    fields.evaluateAll((nodes, v) => nodes.forEach((n, i) => n.setAttribute('scale', v[i])), values);
  await set([0, 0, 0]);
  const flat = await capture('-flat');
  await set(scales);

  // Sample inside the left cap, away from its highlight and the track
  // boundary. The stripe poses also stay clear of both text labels.
  let changed = 0;
  const x = Math.round(pose.x - clip.x);
  const y = Math.round(pose.y + pose.height / 2 - clip.y);
  assert(x >= bounds.x - clip.x + 4);
  for (let j = y - 4; j <= y + 4; j++) {
    for (let i = x + 2; i < x + 18; i++) {
      const pixel = 4 * (j * live.width + i);
      if (Math.abs(live.data[pixel] - flat.data[pixel]) > 24) changed++;
    }
  }
  return changed;
}

async function checkTracks(page, colorScheme, contrast = 'no-preference') {
  await page.emulateMedia({ colorScheme, contrast });
  await page.waitForFunction(
    (mode) => document.documentElement.dataset.glassAppearance === mode,
    colorScheme
  );
  const tracks = await page.locator('.lg-segment').evaluateAll((nodes) =>
    nodes.map((el) => ({
      id: el.id || el.className,
      track: getComputedStyle(el).backgroundColor,
      fill: getComputedStyle(el.querySelector('[data-glass-inset]')).backgroundColor,
      buttons: [...el.querySelectorAll('button')].map((b) => getComputedStyle(b).backgroundColor),
    }))
  );
  const clear = 'rgba(0, 0, 0, 0)';
  assert(tracks.length >= 4);
  for (const track of tracks) {
    const hint = JSON.stringify({ colorScheme, contrast, track });
    if (contrast === 'more') {
      assert.notEqual(track.track, clear, hint);
      continue;
    }
    const alpha = Number(track.track.match(/^rgba\(.*?, ([\d.]+)\)$/)?.[1]);
    assert.ok(alpha >= 0.05 && alpha < 0.5, hint);
    assert(
      track.buttons.every((bg) => bg === clear),
      hint
    );
    assert.match(track.fill, /^rgba\(/, hint);
    assert.notEqual(track.fill, clear, hint);
  }
}

async function verify(browser, channel) {
  const page = await browser.newPage({
    viewport: { width: 1376, height: 850 },
    offline: true,
    serviceWorkers: 'block',
    colorScheme: 'dark',
  });
  const path = '.test-output/' + channel + '-gallery-segment-';
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await routeGallery(page, galleryFixture(), errors);
  await page.goto(galleryOrigin, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth > 0);
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    const field = page.locator('#sideQuery');
    await field.focus();
    assert.equal(await field.evaluate((n) => getComputedStyle(n).backgroundColor), 'rgba(0, 0, 0, 0)');
    await field.blur();
  }
  await page.locator('.card .frame').first().click();
  const host = page.locator('.media-box:not([inert]) .media-seg.lg-segment');
  await host.waitFor();
  await page.waitForSelector('.lg-photo-transfer', { state: 'detached' });
  await page.evaluate(() => document.fonts.ready);
  await page.locator('#lbPanel').screenshot({ path: path + 'panel.png' });
  const option = host.locator('[data-media-version=compressed]');
  const rect = await option.boundingBox();
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.waitForFunction(() => document.querySelector('.media-seg')?.dataset.lgLifted === 'held');
  // Draw on the *panel*, behind the entire media tray. Do not paint the
  // selector or its descendants, or remove an ancestor's backdrop filter.
  const stripes = await page.addStyleTag({
    content:
      '#lbPanel {background-image:repeating-linear-gradient(90deg,#17182f 0 4px,#ff8152 4px 8px)!important}',
  });
  const held = await compareLens(page, host, path + 'held');
  await page.mouse.move(cx - rect.width * 0.69, cy, { steps: 6 });
  const dragged = await compareLens(page, host, path + 'dragged');
  // On the unmodified viewer, move the cap across the original-quality
  // label. This exercises the real ink even on an almost uniform panel.
  await stripes.evaluate((style) => style.remove());
  await page.mouse.move(cx - rect.width * 0.42, cy, { steps: 4 });
  const label = await compareLens(page, host, path + 'label');
  await page.mouse.move(cx - rect.width, cy);
  await page.mouse.up();
  await page.waitForSelector('.media-seg [data-media-version=orig].on[aria-pressed=true]');
  await page.waitForSelector('.media-seg[data-lg-lifted]', { state: 'detached' });
  await option.click();
  await page.waitForSelector('.media-seg [data-media-version=compressed].on[aria-pressed=true]');
  await page.waitForSelector('.media-seg[data-lg-lifted]', { state: 'detached' });
  console.log(channel, 'changed cap pixels out of 144', { held, dragged, label });
  assert(held > 18 && dragged > 18, 'The held and dragged lens must displace visible background pixels');
  assert(label > 6, 'The moving edge should refract the original-quality label');
  await checkTracks(page, 'dark');
  await checkTracks(page, 'light');
  await checkTracks(page, 'light', 'more');
  assert.deepEqual(errors, []);
}

for (const channel of channels) {
  const browser = await chromium.launch({ channel, headless: true });
  try {
    await verify(browser, channel);
  } finally {
    await browser.close();
  }
}
