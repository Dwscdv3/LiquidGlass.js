import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
import { topics } from '../demo/inventory.js';

// Use the actual project prefix. A root-relative URL would work on localhost
// but fetch the account owner's homepage assets on a project site.
const published = process.env.GLASS_PAGES_URL;
const local = published ? null : await serve(0, { pages: true });
const base = published || local.url + '/';
const out = '.test-output/pages';
await mkdir(out, { recursive: true });
try {
  if (local) {
    const redirect = await fetch(local.url + '?component=toggles', { redirect: 'manual' });
    assert.equal(redirect.status, 308);
    assert.equal(new URL(redirect.headers.get('location'), base).href, base + '?component=toggles');
  }
  await browsers(async (browser, key) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, locale: 'zh-CN' });
    page.setDefaultTimeout(published ? 35000 : 10000);
    const errors = [];
    const assets = new Set();
    const hosting = new Set();
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('response', (r) => {
      if (!r.url().startsWith('http')) return;
      const url = new URL(r.url());
      // Cloudflare injects its own performance beacon on the public domain.
      // Keep these distinct from files shipped by the project. Never accept
      // them on localhost, count them as assets or suppress failed requests.
      if (
        published &&
        r.ok() &&
        ((url.origin === 'https://static.cloudflareinsights.com' &&
          /^\/beacon\.min\.js(?:\/|$)/.test(url.pathname)) ||
          (url.origin === new URL(base).origin &&
            url.pathname === '/cdn-cgi/rum' &&
            r.request().method() === 'POST'))
      ) {
        hosting.add(url.origin + url.pathname);
        return;
      }
      if (r.status() >= 400 || !r.url().startsWith(base)) errors.push(r.status() + ' ' + r.url());
      assets.add(url.pathname.split('/').pop());
    });
    const open = async (path = '') => {
      const result = await page.goto(base + path);
      assert.equal(result.status(), 200, result.url());
      await page.evaluate(() => document.fonts.ready);
    };
    const shot = (suffix) =>
      page.screenshot({ path: out + '/' + key + (published ? '-live-' : '-') + suffix + '.png' });
    const checkCatalog = async (example) => {
      await page.waitForSelector('#catalog-query');
      assert.equal(await page.locator('.ui-landscape').count(), 0);
      assert.equal(await page.locator('link[rel=preload][as=image][href$=".webp"]').count(), 0);
      const card = page.locator('.case-card:visible').first();
      assert.equal(await card.getAttribute('data-example'), example);
      assert(
        await card.evaluate((el) => {
          const { top, bottom } = el.getBoundingClientRect();
          return scrollY === 0 && top >= 0 && (top + bottom) / 2 < innerHeight;
        }),
        'The catalog should open directly on ' + example
      );
    };
    await open();
    await checkCatalog('buttons');
    assert.equal(await page.evaluate(() => typeof window.html2canvas), 'function');
    assert.equal(
      await page.evaluate(async () => typeof (await import('./liquid-glass.js')).enhance),
      'function'
    );
    for (const selector of [
      'header nav.lg-tabs',
      'header .lg-picker-button',
      '#code',
      '#compare-toggle',
      '.catalog-scale .lg-picker-button',
      '#catalog-filters [aria-pressed="true"]',
      '[data-example=menus] #menu-source',
      '[data-example=menus] #menu-more',
      '.album-launch',
    ]) {
      assert.equal(await page.locator(selector + ' > [data-liquid-glass]').count(), 1, selector);
    }
    const repo = page.locator('header .project-repo');
    assert.equal(await repo.getAttribute('href'), 'https://github.com/Dwscdv3/LiquidGlass.js');
    assert(await repo.isVisible());
    const preview = page.locator('.gallery-launch');
    if (await preview.count()) {
      const href = await preview.getAttribute('href');
      assert.equal(href, './ColorGallery-preview.html?overlay=1');
      const gallery = await browser.newPage({ viewport: { width: 1440, height: 940 } });
      try {
        const failures = [];
        gallery.on('pageerror', (e) => failures.push(e.message));
        gallery.on('request', (r) => {
          if (new URL(r.url()).pathname.startsWith('/api/')) failures.push(r.url());
        });
        const result = await gallery.goto(new URL(href, base).href);
        assert.equal(result.status(), 200);
        await gallery.waitForSelector('body.overlay-info .card img');
        await gallery.locator('.grid-wrap').evaluate((node) => (node.scrollTop = 650));
        await gallery.waitForSelector('.toolbar .lg-scroll-edge:not([hidden])');
        // An opacity transition above the glass isolates its backdrop and
        // makes the expanding editor flash black, even close to opacity 1.
        for (const opening of [true, false]) {
          const transition = await gallery.locator('.glass-search-pair').evaluate((pair) => {
            const editor = pair.querySelector('#filterBox');
            const glass = editor.querySelector('.lg-search');
            document.querySelector('#btnFilter').click();
            const effects = pair
              .getAnimations({ subtree: true })
              .filter((a) => a instanceof CSSTransition);
            const fades = effects.filter((a) => a.transitionProperty === 'opacity');
            const result = {
              open: !editor.hidden,
              slides: effects.some((a) => a.transitionProperty === 'grid-template-columns'),
              fadesContent: fades.some((a) => a.effect.target.matches('.lg-search-content')),
              fadesGlass: fades.some((a) => a.effect.target.contains(glass)),
            };
            for (const effect of effects) effect.finish();
            return result;
          });
          assert.deepEqual(transition, {
            open: opening,
            slides: true,
            fadesContent: true,
            fadesGlass: false,
          });
          await gallery.waitForSelector('#filterBox', { state: opening ? 'visible' : 'hidden' });
        }
        await gallery.click('#btnView');
        await gallery.waitForSelector('.lg-menu-layer[data-state=open]');
        await gallery.locator('#glassEdgeDim').scrollIntoViewIfNeeded();
        assert.equal(await gallery.locator('#glassEdgeBlur').inputValue(), '4');
        assert.equal(await gallery.locator('#glassEdgeDim').inputValue(), '40');
        await gallery.screenshot({ path: out + '/' + key + '-gallery.png' });
        assert.deepEqual(failures, []);
      } finally {
        await gallery.close();
      }
    }
    await shot('home');
    await page.click('#menu-source');
    await page.waitForSelector('.lg-menu-layer:popover-open[data-state=open]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.lg-menu-layer:popover-open', { state: 'hidden' });
    await page.click('#code');
    await page.waitForSelector('#snippet.lg-overlay:modal');
    assert.match(await page.textContent('#sample'), /enhance/);
    await page.click('#close');
    await page.click('[data-category="all"]');
    assert.equal(await page.locator('.case-card:visible').count(), topics.length);
    const pictures = page.locator('[data-example=image-views] img[data-landscape]');
    assert.equal(await pictures.count(), 3);
    await pictures.evaluateAll((images) => Promise.all(images.map((img) => img.decode())));
    const tabs = page.locator('[data-example=tab-bars] .lg-tabs button');
    await tabs.nth(1).click();
    assert.equal(await tabs.nth(1).getAttribute('aria-pressed'), 'true');
    await tabs.nth(1).press('Home');
    assert.equal(await tabs.first().getAttribute('aria-pressed'), 'true');
    await page.click('.album-launch');
    await page.click('#album-back');
    await page.waitForSelector('header [data-page="components"][aria-pressed="true"]');
    await page.locator('[data-page="components"]').press('ArrowRight');
    await page.waitForSelector('#glass [data-liquid-glass]', { state: 'attached' });
    assert.equal(await page.getAttribute('[data-page="lab"]', 'aria-pressed'), 'true');
    await page.waitForSelector('#lab .lg-range #refraction');
    await page.goBack();
    await page.waitForSelector('#components:not([hidden])');
    assert.equal(await page.getAttribute('[data-page="components"]', 'aria-pressed'), 'true');
    await page.click('[data-page="motion"]');
    await page.click('#motion-grid');
    await page.click('[data-page="hdr"]');
    await page.waitForSelector('#strips > *');
    const phone = await page.getAttribute('#hdr a', 'href');
    assert.equal(phone, await page.getAttribute('.motion-links a', 'href'));
    await open(phone);
    await page.waitForSelector('body[data-ready]');
    await page.click('[data-key=tabbar]');
    assert.equal(await page.getAttribute('[data-key=tabbar]', 'aria-pressed'), 'true');
    await page.click('footer a');
    await page.waitForSelector('#catalog-query');
    assert.equal(page.url(), base);
    await open('quickstart.html');
    await page.click('#like');
    assert.equal(await page.getAttribute('#like', 'aria-pressed'), 'true');
    await open('?component=toggles#components');
    await checkCatalog('toggles');
    assert.equal(await page.locator('.case-card:visible').count(), 1);
    const input = page.locator('[data-example=toggles] .lg-switch input').last();
    const before = await input.isChecked();
    await input.click();
    assert.equal(await input.isChecked(), !before);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await open();
    await page.waitForSelector('html[data-appearance=dark] .catalog-heading');
    await checkCatalog('buttons');
    await shot('compact');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    for (const name of [
      'main.js',
      'liquid-glass.css',
      'liquid-glass.global.js',
      'NotoSansSC-UI.woff2',
    ]) {
      assert(assets.has(name), 'Missing request for ' + name);
    }
    assert(!assets.has('NotoSansSC.woff2'), 'Static demo text should fit the UI font subset');
    if (hosting.size) console.log(key, 'Hosting analytics', [...hosting]);
    assert.deepEqual(errors, []);
    console.log(
      key,
      base,
      topics.length,
      'examples, menus, tabs, album, labs, phone, switch, starter OK',
      [...assets]
    );
  });
} finally {
  local?.server.close();
}
