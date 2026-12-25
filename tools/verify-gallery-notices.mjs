// Exercise the real status renderers against a live, entirely local queue.
// Status updates can reflow the notice, never the virtual scroller.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { checkGlassPanel } from './gallery-checks.mjs';
import { galleryFixture, galleryOrigin, routeGallery } from './gallery-fixture.mjs';

const channels = process.argv.slice(2);
if (!channels.length) channels.push('chrome', 'msedge');
await mkdir('.test-output', { recursive: true });
for (const channel of channels) {
  const browser = await chromium.launch({ channel });
  const page = await browser.newPage({
    viewport: { width: 1536, height: 900 },
    locale: 'zh-CN',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    offline: true,
    serviceWorkers: 'block',
  });
  const fixture = galleryFixture(false);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(9000);
  Object.assign(fixture.data('/api/settings').settings, { leftOpen: true, rightOpen: true });
  const stats = fixture.data('/api/stats');
  const { media } = await routeGallery(page, fixture, errors);
  const at = (s) => page.locator(s);
  const panel = at('#gridNotices');
  const wrap = at('.grid-wrap');
  const settle = () =>
    page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    );
  const shot = (label) =>
    page.screenshot({ path: '.test-output/' + channel + '-notices-' + label + '.png' });
  const state = () =>
    page.evaluate(() => {
      const g = document.querySelector('.grid-wrap');
      const bounds = (s) => {
        const r = document.querySelector(s).getBoundingClientRect();
        return [r.x, r.y, r.width, r.height];
      };
      return {
        grid: bounds('.grid-wrap'),
        left: bounds('#sideLeft'),
        right: bounds('#sideRight'),
        top: g.scrollTop,
        card: bounds('.grid-wrap .card'),
        edge: document.querySelector('.toolbar > .lg-scroll-edge').getBoundingClientRect().height,
      };
    });
  async function check(label) {
    await settle();
    const p = await checkGlassPanel(page, '#gridNotices');
    const grid = await wrap.boundingBox();
    const toolbar = await at('.toolbar').boundingBox();
    assert.ok(
      p.y >= toolbar.y + toolbar.height && p.x >= grid.x + 6 && p.right <= grid.x + grid.width - 6,
      label
    );
    assert.ok(Math.abs(p.x + p.width / 2 - grid.x - grid.width / 2) < 1, label + ' grid centre');
    assert.ok(Math.abs(grid.y) <= 1 && p.bottom < grid.y + grid.height, label + ' bounds');
    assert.ok(
      Math.abs(grid.y + grid.height - page.viewportSize().height) <= 1,
      label + ' grid stopped at ' + (grid.y + grid.height)
    );
    assert.ok(
      await panel.evaluate((el) =>
        [...el.children].filter((c) => !c.hidden).every((c) => c.scrollWidth <= c.clientWidth + 1)
      ),
      label + ' overflow'
    );
    await panel.evaluate((el) => (el.scrollTop = 0));
    await shot(label);
    for (const button of await panel.locator('button:visible').all())
      await button.click({ trial: true });
  }
  try {
    await page.goto(galleryOrigin);
    await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth);
    await page.evaluate(() => document.fonts.ready);
    await panel.waitFor({ state: 'hidden' });
    await wrap.evaluate((g) => (g.scrollTop = 320));
    await page.waitForSelector('.toolbar > .lg-scroll-edge:not([hidden])');
    await page.waitForFunction(() => !document.querySelector('.grid-wrap.is-scrolling'));
    const before = await state();
    assert.ok(before.edge > 0 && before.top === 320);
    stats.queue.pacer = {
      enabled: true,
      paused: true,
      remainingMs: 125000,
      pauseMs: 250000,
      pauseRequests: 132,
      limits: {
        pauseChance: 0.015,
        perRequestMs: 1500,
        decayMs: 5000,
        minPauseMs: 180000,
        maxPauseMs: 900000,
      },
    };
    // Give the app a single snapshot as on reload. It must subscribe to
    // queue updates itself even when the only active task is a break.
    await page.evaluate(() => pollQueue());
    await at('#pacerText .left:text-is("2:05")').waitFor();
    await check('countdown');
    assert.deepEqual(await state(), before);
    const pill = await panel.boundingBox();
    assert.ok(pill.height <= 48 && pill.width <= 300, JSON.stringify(pill));
    assert.ok(
      await panel.evaluate((el) => parseFloat(getComputedStyle(el).borderRadius) >= el.offsetHeight / 2)
    );
    assert.match(await at('#pacerText').getAttribute('title'), /连续请求 132 次/);
    assert.doesNotMatch(await panel.innerText(), /概率|连续请求/);
    const timer = await panel.getByRole('timer').elementHandle();
    const fill = () => at('#pacerFill').evaluate((el) => el.offsetWidth / el.parentElement.clientWidth);
    await page.waitForFunction(() => document.querySelector('#pacerFill').offsetWidth > 0);
    stats.queue.pacer.remainingMs = 50000;
    await at('#pacerText .left:text-is("0:50")').waitFor();
    assert.equal(await timer.textContent(), '0:50');
    await page.waitForFunction(() => document.querySelector('#pacerFill').getAnimations().length === 0);
    assert.ok(Math.abs((await fill()) - 0.2) < 0.01);
    stats.guard = { blocked: true };
    stats.convert = {
      id: 1,
      source: 'illustPublic',
      target: '雪山',
      running: true,
      done: 37,
      ok: 36,
      failedCount: 1,
      total: 100,
    };
    await at('#guardResume').waitFor();
    await at('#convertStop').waitFor();
    await check('stack');
    assert.deepEqual(await state(), before);
    await page.emulateMedia({ colorScheme: 'dark' });
    await at('#btnLeft').click();
    await at('#sideLeft').waitFor({ state: 'hidden' });
    await check('asymmetric');
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height });
      await check(width);
      await at('#btnLeft').click();
      await at('#sideLeft').waitFor();
      await panel.waitFor({ state: 'hidden' });
      await page.keyboard.press('Escape');
      await panel.waitFor();
    }
    // The configurable upper limit is a full day. The hour/minute format
    // must leave space for the action even on the narrowest stacked row.
    stats.queue.pacer.pauseMs = stats.queue.pacer.remainingMs = 86400000;
    await at('#pacerText .left:text-is("24 小时 00 分")').waitFor();
    const timeBox = await timer.boundingBox();
    const skipBox = await at('#pacerSkip').boundingBox();
    assert.ok(timeBox.x + timeBox.width < skipBox.x, JSON.stringify({ timeBox, skipBox }));
    assert.ok((await at('#pacerBanner').boundingBox()).height <= 49);
    await shot('hours');
    // Opening an editor above a busy queue must leave its choices on top.
    await at('#search').focus();
    await at('#searchSuggest').waitFor();
    await settle();
    assert.ok(
      await panel.evaluate((el) => {
        const choices = document.getElementById('searchSuggest');
        const a = el.getBoundingClientRect();
        const b = choices.getBoundingClientRect();
        const bottom = Math.min(a.bottom, b.bottom);
        const top = Math.max(a.top, b.top);
        return (
          bottom > top &&
          choices.contains(document.elementFromPoint((a.left + a.right) / 2, (top + bottom) / 2))
        );
      }),
      'floating notice intercepted a suggestion'
    );
    await page.keyboard.press('Escape');
    await at('#searchSuggest').waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 1536, height: 900 });
    stats.guard = { dailyExhausted: true, daily: { files: 1200 } };
    let skipped = 0;
    await page.route(galleryOrigin + '/api/pacer/skip', (route) => {
      skipped++;
      stats.queue.pacer.paused = false;
      return route.fulfill({ json: { skipped: true, pacer: stats.queue.pacer } });
    });
    await at('#pacerSkip').click();
    await at('#guardResume').waitFor({ state: 'hidden' });
    await at('#pacerBanner').waitFor({ state: 'hidden' });
    assert.equal(skipped, 1);
    await check('limit');
    // Reapply the end position after the virtualiser replaces its height
    // estimate with the last loaded row. No fixed gutter or tail spacer.
    await page.waitForFunction(() => {
      const g = document.querySelector('.grid-wrap');
      g.scrollTop = g.scrollHeight;
      const rows = [...g.querySelectorAll('.grid-row')];
      return (
        !g.querySelector('.card-skel') &&
        rows.some((row) => Math.abs(row.getBoundingClientRect().bottom - innerHeight) < 1.5)
      );
    });
    await page.waitForFunction(() => {
      const g = document.querySelector('.grid-wrap');
      return [...g.querySelectorAll('.card img')]
        .filter((img) => img.getBoundingClientRect().bottom > 0)
        .every((img) => img.naturalWidth > 0);
    });
    await settle();
    await shot('last');
    assert.ok(
      !media.some(([method, path]) => method === 'POST' && /\/(pacer|guard|tag-convert)\//.test(path))
    );
    assert.deepEqual(errors, []);
    console.log(
      channel,
      'countdown, progress, stacked notices, drawer, warning, anchor and scroll geometry OK',
      JSON.stringify(before)
    );
  } finally {
    await browser.close();
  }
}
