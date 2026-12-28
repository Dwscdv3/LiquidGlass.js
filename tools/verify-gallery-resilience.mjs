// Recovery paths for the optional gallery skin. The fixture intercepts every
// request including missing assets, account checks and full-size images.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { galleryFixture, galleryOrigin, galleryWeb, routeGallery } from './gallery-fixture.mjs';
import { viewSection, waitForStartup } from './gallery-checks.mjs';

const channels = process.argv.slice(2);
if (!channels.length) channels.push('chrome', 'msedge');
const failures = [];

for (const channel of channels) {
  const browser = await chromium.launch({ channel });
  async function check(name, prepare, run, off = false, ready = true) {
    const page = await browser.newPage({
      viewport: { width: 1260, height: 820 },
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const fixture = galleryFixture();
    const { media, paths } = await routeGallery(page, fixture, errors);
    try {
      await prepare(page, fixture);
      // Page startup includes the first browser render and fixture I/O.
      // Keep the 4 s deadline for each subsequent recovery action.
      const start = performance.now();
      await page.goto(galleryOrigin + (off ? '/?glass=off' : '/'), { timeout: 15000 });
      const elapsed = Math.round(performance.now() - start);
      if (elapsed > 4000) console.warn(channel, name, 'slow fixture navigation (ms)', elapsed);
      await waitForStartup(page);
      if (ready) {
        await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth > 0);
        assert.ok(paths.has('/api/records'));
      }
      await run(page, paths);
      assert.deepEqual(errors, []);
      assert.ok(!media.some(([, path]) => /telegram|^\/api\/accounts\b/.test(path)));
      console.log(channel, name, 'OK');
    } catch (error) {
      failures.push(channel + ' ' + name);
      console.error(channel, name, errors, error.stack?.slice(0, 650));
    } finally {
      await page.close();
    }
  }
  try {
    const classic = async (page) => {
      assert.equal(
        await page.locator('[data-glass-appearance],[data-liquid-glass],.glass-search-pair').count(),
        0
      );
      assert.ok(await page.locator('#sortMode').isVisible());
      await page.locator('#btnView').click();
      assert.ok(await page.locator('#viewPopover').isVisible());
      assert.equal(await page.locator('#glassScaleField').isVisible(), false);
      await page.locator('#btnView').click();
      assert.equal(await page.locator('#viewPopover').isVisible(), false);
    };
    for (const filename of ['liquid-glass.css', 'glass-ui.css', 'liquid-glass.js', 'glass-ui.js']) {
      await check(
        'missing ' + filename,
        (page) =>
          page.route('**/' + filename + '?*', (route) => route.fulfill({ status: 404, body: '' })),
        classic
      );
    }
    await check(
      'no scoped CSS',
      async (page) => {
        const css = await readFile(galleryWeb + '/glass-ui.css', 'utf8');
        await page.route('**/glass-ui.css?*', (route) =>
          route.fulfill({
            contentType: 'text/css',
            body: css.replaceAll('@scope ', '@unsupported '),
          })
        );
      },
      classic
    );
    await check(
      'partial runtime',
      (page) =>
        page.route('**/liquid-glass.js?*', (route) =>
          route.fulfill({ contentType: 'application/javascript', body: 'var LiquidGlassJS = {}' })
        ),
      classic
    );
    await check(
      'no popovers',
      (page) =>
        page.addInitScript(() => {
          delete HTMLElement.prototype.showPopover;
        }),
      classic
    );
    const blocked = (page) =>
      page.addInitScript(() => {
        for (const key of ['localStorage', 'sessionStorage']) {
          Object.defineProperty(window, key, {
            get() {
              throw new DOMException('blocked', 'SecurityError');
            },
          });
        }
      });
    await check('storage denied (classic)', blocked, classic, true);
    for (const off of [false, true]) {
      await check(
        'sidebar failed scope, delayed search and retry ' + (off ? 'classic' : 'glass'),
        () => {},
        async (page) => {
          const list = page.locator('#sideList');
          const query = page.locator('#sideQuery');
          const retry = list.getByRole('button', { name: '重试' });
          const failOnce = (url) =>
            page.route(
              url,
              (route) =>
                route.fulfill({
                  status: 503,
                  json: { error: '模拟侧栏离线' },
                }),
              { times: 1 }
            );
          await list.locator('[data-author]').first().waitFor();
          await failOnce('**/api/authors?*');
          await query.fill('远野');
          await page.locator('#scopeBar .sc-follow').click();
          await list.getByText(/模拟侧栏离线/).waitFor();
          await query.fill('白川');
          // Let the 150 ms debounced local filter run after the failure.
          await page.waitForTimeout(240);
          assert.equal(await list.locator('[data-author]').count(), 0);
          const reload = page.waitForRequest(/\/api\/authors\?/);
          await retry.focus();
          await page.keyboard.press('Enter');
          assert.equal(new URL((await reload).url()).searchParams.get('followed'), '1');
          await list.locator('[data-author]').first().waitFor();
          assert.equal(await query.inputValue(), '白川');
          assert.equal(await list.locator('[data-author]').count(), 1);
          assert.ok(await list.locator('[data-author="3002"]').isVisible());
          await failOnce('**/api/tags?*');
          await page.locator('#sideTabs [data-panel=tags]').click();
          await retry.waitFor();
          await query.fill('山野');
          await page.waitForTimeout(240);
          assert.equal(await list.locator('[data-tag],[data-author]').count(), 0);
          await retry.click();
          await list.locator('[data-tag="山野"]').waitFor();
          assert.equal(await query.inputValue(), '山野');
          assert.equal(await list.locator('[data-tag]').count(), 1);
          assert.ok(!(await retry.isVisible()));
        },
        off
      );
    }
    await check('storage denied (glass)', blocked, async (page) => {
      await page.locator('#btnView').click();
      await viewSection(page, 'viewAppearance');
      await page.locator('#glassTheme [data-mode=dark]').click();
      assert.equal(await page.locator('html').getAttribute('data-glass-appearance'), 'dark');
      const range = page.locator('#glassScale');
      await range.focus();
      await page.keyboard.press('Home');
      assert.equal(await range.inputValue(), '100');
    });
    await check(
      'missing account on initial state',
      (page) => page.route('**/api/state', (route) => route.fulfill({ json: {} }), { times: 1 }),
      async (page, paths) => {
        await page.locator('#toast').filter({ hasText: '载入失败' }).waitFor();
        assert.equal(paths.has('/api/records'), false);
        await Promise.all([page.waitForEvent('domcontentloaded'), page.locator('#reload').click()]);
        await page.waitForSelector('.card img');
        assert.ok(paths.has('/api/records'));
      },
      false,
      false
    );
    await check(
      'empty account menu focus',
      async (page, fixture) => {
        await page.route('**/api/accounts*', (route) =>
          route.fulfill({ json: { accounts: [], current: '' } })
        );
        await page.route('**/api/state', (route) =>
          route.fulfill({ json: { ...fixture.data('/api/state'), account: { uid: '' } } })
        );
      },
      async (page) => {
        await page.locator('#btnAccount').press('Enter');
        await page.waitForFunction(() => document.activeElement.matches('#accountPop .acct-add'));
        await page.keyboard.press('Enter');
        assert.ok(
          await page.locator('#accountPop .acct-cookie').evaluate((el) => el === document.activeElement)
        );
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => document.activeElement.id === 'btnAccount');
      }
    );
    const full = { status: 409, json: { code: 'TAGS_FULL', error: '标签已满', tags: ['风景', '旅行'] } };
    const delayed = Promise.withResolvers();
    const rated = [];
    await check(
      'late tag replacement prompt',
      (page) =>
        page.route('**/api/bookmark/rating', async (route) => {
          const { pid, drop } = route.request().postDataJSON();
          rated.push([pid, drop]);
          if (pid === '10000') await delayed.promise;
          await route.fulfill(full);
        }),
      async (page) => {
        await page.locator('.card .frame').first().click();
        const first = page.locator('.panel-rating .star').first();
        const sent = page.waitForRequest('**/api/bookmark/rating');
        await first.click();
        await sent;
        await page.keyboard.press('ArrowRight');
        await page.waitForFunction(() =>
          document.querySelector('#lbImage')?.src.includes('/api/full/10001/')
        );
        delayed.resolve();
        await page.waitForFunction(() => !ratingBusy.has('10000'));
        assert.equal(await page.locator('#bmPick').isVisible(), false);
        await first.click();
        await page.locator('#bmPick').waitFor();
        const text = await page.locator('#bmPickLead').textContent();
        assert.match(text, /10001/);
        assert.match(text, /盛夏列车/);
        assert.equal(await page.evaluate(() => document.activeElement.id), 'bmPickClose');
        await page.keyboard.press('Escape');
        assert.ok(
          !(await page.locator('#bmPick').isVisible()) && (await page.locator('#lightbox').isVisible())
        );
        assert.deepEqual(rated, [
          ['10000', undefined],
          ['10001', undefined],
        ]);
      }
    );
    delayed.resolve();
    for (const off of [false, true]) {
      const label = off ? 'classic' : 'glass';
      const attempts = [];
      await check(
        'stale rating and reload ' + label,
        (page) =>
          page.route('**/api/bookmark/rating', (route) => {
            attempts.push(route.request().headers()['x-perview-account']);
            return route.fulfill({ status: 409, json: { code: 'ACCOUNT_CHANGED' } });
          }),
        async (page) => {
          await page.locator('.card .frame').first().click();
          const img = page.locator('#lbImage');
          await page.waitForFunction(() => document.querySelector('#lbImage')?.naturalWidth);
          assert.equal(new URL(await img.evaluate((el) => el.src)).searchParams.get('uid'), '1001');
          const stars = page.locator('.panel-rating .star');
          await stars.first().click();
          await page.locator('#toast').filter({ hasText: '当前账号已变更' }).waitFor();
          await stars.nth(1).click();
          await page.keyboard.press('Escape');
          assert.deepEqual(attempts, ['1001']);
          await Promise.all([page.waitForEvent('domcontentloaded'), page.locator('#reload').click()]);
          await page.waitForSelector('.card img');
          assert.equal(await page.locator('#accountName').textContent(), '晴日');
        },
        off
      );
      const ready = Promise.withResolvers();
      await check(
        'delayed account list ' + label,
        (page, fixture) =>
          page.route(/\/api\/accounts\?check=1$/, async (route) => {
            await ready.promise;
            const data = fixture.data('/api/accounts');
            data.accounts[0].name = '远山';
            await route.fulfill({ json: data });
          }),
        async (page) => {
          await page.locator('#btnAccount').press('Enter');
          await page.locator('#accountPop .acct-add').click();
          const field = page.locator('#accountPop .acct-name-input');
          await field.fill('手动输入');
          ready.resolve();
          await page.waitForFunction(
            () => document.querySelector('#accountName').textContent === '远山'
          );
          assert.ok(await field.isVisible(), 'account refresh closed the form');
          assert.equal(await field.inputValue(), '手动输入');
          assert.ok(await field.evaluate((node) => document.activeElement === node));
          await page.locator('#accountPop [data-act=cancel]').click();
          assert.ok(
            await page.locator('#accountPop .acct-add').evaluate((el) => el === document.activeElement)
          );
          assert.equal(await page.locator('#accountPop .acct-name').first().textContent(), '远山');
        },
        off
      );
      ready.resolve();
      for (const modal of ['ctxMenu', 'shareModal']) {
        await check(
          'Escape ' + modal + ' ' + label,
          (_page, fixture) => {
            const first = fixture.data('/api/records').items[0];
            Object.assign(first, { pages: 2, localPages: [0, 1] });
          },
          async (page) => {
            await page.locator('.card .frame img').first().click();
            const image = page.locator('#lbImage');
            await page.waitForFunction(() => document.querySelector('#lbImage').naturalWidth > 0);
            const before = await image.getAttribute('src');
            if (modal === 'ctxMenu') await image.click({ button: 'right' });
            else await page.locator('#lbShare').click();
            const viewerMenu = modal === 'ctxMenu' && !off && (await page.locator('#lbMore').count());
            const layer = page.locator(viewerMenu ? '#glassViewerActions' : '#' + modal);
            await layer.waitFor();
            const focused = () => page.evaluate(() => document.activeElement.id);
            if (modal === 'shareModal') {
              assert.equal(await focused(), 'shareInput');
              await page.locator('#shareClose').focus();
              await page.keyboard.press('Shift+Tab');
              assert.equal(await focused(), 'shareGo');
              await page.keyboard.press('Tab');
              assert.equal(await focused(), 'shareClose');
            }
            await page.keyboard.press('Escape');
            assert.equal(await layer.isVisible(), false);
            if (modal === 'shareModal') assert.equal(await focused(), 'lbShare');
            assert.ok(await page.locator('#lightbox').isVisible(), 'Escape also closed the lightbox');
            assert.equal(await image.getAttribute('src'), before);
            await page.keyboard.press('Escape');
            assert.equal(await page.locator('#lightbox').isVisible(), false);
          },
          off
        );
      }
    }
  } finally {
    await browser.close();
  }
}
assert.deepEqual(failures, []);
