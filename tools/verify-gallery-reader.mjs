// Local novels, backed by an in-memory reading history. Exercise the real
// drawer, focus and virtual scrollbar paths without accessing an account.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { checkPanelCorner } from './gallery-checks.mjs';
import { galleryFixture, galleryOrigin, routeGallery } from './gallery-fixture.mjs';

const titles = [
  '出发的清晨',
  '水面以下',
  '桥下的旧钟',
  '列车经过时',
  '风从北面来',
  '浮岛',
  '图书室的灯',
  '午后的雨',
  '星图',
  '返航',
];
const lines = [
  '　　薄雾还挂在渡口。小船停在桥的另一边，码头旁一棵老树把最后几滴露水抖进了河里。',
  '　　窗台上的白瓷杯只剩下一圈浅褐色的茶渍。她摸了摸杯沿，想起昨日没来得及寄出的那封信。',
  '　　“不必等我，先沿岸边走吧。”他从口袋里掏出一张折了四次的地图，压平了左下角。',
  '　　远处几声短笛，河水里便多了一道长长的白线。两只飞鸟一前一后钻入云层，转眼就不见了。',
];
function novels(compact) {
  const fixture = galleryFixture(compact);
  const data = fixture.data;
  const records = data('/api/records').items.slice(0, 2);
  const settings = data('/api/settings').settings;
  Object.assign(settings, { filterTypes: ['novel'], reader: {} });
  const account = data('/api/accounts').current;
  const books = new Map();
  const saved = [];
  for (const [i, record] of records.entries()) {
    Object.assign(record, {
      type: 'novel',
      source: 'novelPublic',
      localNovel: true,
      hasCover: true,
      hasImage: false,
      localPages: [],
      title: ['河上的图书室', '群岛来信'][i],
      author: '林清和',
      bookmark_tags: ['旅行', '幻想', '9/10'],
    });
    const paragraphs = Array.from({ length: 30 }, (_, n) => {
      const name = '第 ' + (n + 1) + ' 章　' + titles[n % titles.length];
      return (
        '[chapter:' +
        name +
        ']\n' +
        Array.from({ length: 12 }, (_, j) => lines[(j + n + i) % lines.length]).join('\n')
      );
    });
    const content = paragraphs.join('\n[newpage]\n');
    const marks = paragraphs
      .filter((_, n) => n % 2 === 0)
      .map((p, n) => {
        const position = content.indexOf(p) + p.indexOf('\n') + 2;
        return { position, end: position + 15, note: '旅途札记 · ' + (n + 1), updated: n + 1 };
      });
    books.set(record.pid, {
      pid: record.pid,
      cover: true,
      content,
      reading: { uid: account, position: 0, percent: 0, marks },
    });
  }
  for (const source of data('/api/state').sources) {
    source.count = source.total = source.done = records.filter((r) => r.source === source.key).length;
  }
  fixture.data = (url, method, raw) => {
    const path = new URL(url, galleryOrigin).pathname;
    const pid = path.split('/').at(-1);
    if (path.startsWith('/api/novel/')) return books.get(pid);
    if (path.startsWith('/api/series-work/')) return records.find((r) => r.pid === pid);
    if (path.startsWith('/api/series/'))
      return {
        id: '900',
        title: '浮岛手记',
        entries: records.map((r, n) => ({
          title: r.title,
          pid: r.pid,
          order: n + 1,
          local: true,
        })),
      };
    if (method === 'POST') {
      const body = JSON.parse(raw);
      if (path === '/api/settings') {
        Object.assign(settings, body.patch);
        if (body.patch.reader) saved.push(body.patch.reader);
      } else if (path.startsWith('/api/novel-reading/')) {
        const reading = books.get(pid).reading;
        assert.equal(body.uid, account);
        if (body.op === 'progress')
          Object.assign(reading, { position: body.position, percent: body.percent });
        return { ...reading, ok: true };
      }
    }
    return data(url, method, raw);
  };
  return { fixture, saved, books, records };
}

const channels = process.argv.slice(2);
if (!channels.length) channels.push('chrome', 'msedge');
await mkdir('.test-output', { recursive: true });
for (const channel of channels) {
  const errors = [];
  const prefix = '.test-output/' + channel + '-gallery-reader';
  const browser = await chromium.launch({ channel });
  try {
    for (const width of [1440, 390]) {
      const compact = width < 881;
      const height = compact ? 844 : 900;
      const page = await browser.newPage({
        viewport: { width, height },
        locale: 'zh-CN',
        hasTouch: compact,
        colorScheme: 'light',
        serviceWorkers: 'block',
        offline: true,
        reducedMotion: 'reduce',
      });
      page.setDefaultTimeout(8000);
      page.on('pageerror', (err) => errors.push(err.message));
      const { fixture, records, saved, books } = novels(compact);
      const { paths } = await routeGallery(page, fixture, errors);
      await page.route(galleryOrigin + '/api/cover/**', (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: fixture.art('/api/thumb/' + records[0].pid + '/0'),
        })
      );
      const shot = (name) => page.screenshot({ path: prefix + '-' + width + '-' + name + '.png' });
      const settle = () =>
        page.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
        );
      const open = async () => {
        await page.locator('.card[data-pid="10000"] .frame').click();
        await page.locator('#reader:not(.rd-wait) #rdBody article').waitFor();
        await page.evaluate(() => document.fonts.ready);
        await settle();
      };
      const eventually = async (predicate) => {
        const until = Date.now() + 6000;
        while (!predicate() && Date.now() < until) await page.waitForTimeout(40);
        return predicate();
      };
      const check = (pass, message) => assert.ok(pass, [channel, width, message].join(' '));
      const key = (name) => page.keyboard.press(name);
      const focus = (sel) => page.locator(sel).focus();
      const click = async (sel) => {
        if (sel.startsWith('#rd') && (await page.locator('#reader.rd-quiet').count()))
          await page.mouse.move(4, 4);
        if (compact) await page.locator(sel).tap();
        else await page.locator(sel).click();
      };
      async function scrollPanel(sel, end) {
        await page.locator(sel).evaluate((el, end) => {
          el.scrollTop = end ? el.scrollHeight : 0;
        }, end);
        await settle();
      }
      async function capture(name, screenshot = true) {
        await settle();
        const state = await page.evaluate(() => {
          const rect = (sel) => {
            const el = document.querySelector(sel);
            if (!el?.getClientRects().length) return null;
            const r = el.getBoundingClientRect(),
              style = getComputedStyle(el);
            return [r.x, r.y, r.right, r.bottom, parseFloat(style.borderRadius) || 0].map(Math.round);
          };
          const reader = document.getElementById('reader');
          const under = (sel) => {
            const el = document.querySelector(sel);
            if (!el?.getClientRects().length) return null;
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return hit && (hit.closest('button') || hit).id;
          };
          return {
            width: innerWidth,
            classes: reader.className,
            active: document.activeElement.id || document.activeElement.tagName,
            theme: reader.dataset.theme,
            mode: reader.dataset.mode,
            spread: rdBody.dataset.spread,
            page: rdPage.value,
            buttons: [rdMenu.ariaExpanded, rdBookmarks.ariaExpanded],
            focus: rdFocus.ariaPressed,
            side: rect('#rdSide'),
            shelf: rect('#rdShelf'),
            bar: rect('.rd-bar'),
            tabs: rect('.rd-tabs'),
            top: rect('.rd-shelf-title'),
            fold: rect('#rdFold'),
            body: rect('#rdBody'),
            foot: rect('#rdFoot'),
            paper: rect('.rd-binding'),
            dim: rect('#rdDim'),
            grid: rect('#reader'),
            chrome: document.documentElement.dataset.glassAppearance,
            hits: ['#rdContents', '#rdSeriesTab', '#rdFold', '#rdMenu', '#rdBookmarks', '#rdClose'].map(
              under
            ),
            scrollbars: [...document.querySelectorAll('.edge-scroll.es-on')]
              .filter((n) => getComputedStyle(n).zIndex === '62')
              .map((n) => {
                const r = n.getBoundingClientRect();
                return [r.left, r.top, r.right, r.bottom];
              }),
          };
        });
        if (screenshot) await shot(name);
        const small = state.width <= 880;
        const present = [state.side, state.shelf].map(Boolean);
        const zen = state.focus === 'true';
        if (!zen)
          check(
            state.buttons.join() === present.join(),
            name + ' aria-expanded and visible panels differ'
          );
        check(
          state.body && state.body[2] - state.body[0] >= 250 && state.body[3] > 250,
          name + ' body clipped'
        );
        check(Boolean(state.dim) === (small && present.some(Boolean)), name + ' dim mismatch');
        check(!small || !present.every(Boolean), name + ' two drawers at once');
        for (const panel of [state.side, state.shelf].filter(Boolean)) {
          check(
            panel[0] > 0 &&
              panel[1] > 0 &&
              panel[2] < state.width &&
              panel[3] < height &&
              panel[4] >= 22,
            name + ' panel is not floating'
          );
        }
        if (!small) {
          if (state.side) check(state.body[0] >= state.side[2] - 1, name + ' left overlaps body');
          if (state.shelf) check(state.body[2] <= state.shelf[0] + 1, name + ' right overlaps body');
        } else
          check(state.body[2] - state.body[0] === state.width, name + ' drawer changes content width');
        if (state.mode === 'book' && state.paper) {
          const [l, t, r, b] = state.paper;
          check(
            l >= state.body[0] - 1 &&
              r <= state.body[2] + 1 &&
              b <= state.body[3] + 1 &&
              t >= state.body[1] - 1,
            name + ' paper overlap'
          );
          check(
            Math.abs(((b - t) * Number(state.spread)) / (r - l) - Math.SQRT2) < 0.01,
            name + ' paper ratio'
          );
        }
        return state;
      }
      try {
        await page.goto(galleryOrigin);
        await open();
        const first = await capture('open');
        check(first.active === 'rdBody', 'opening did not focus the body');
        check(first.chrome && first.mode === 'scroll' && first.theme === 'night', 'initial appearance');
        check(!first.shelf && Boolean(first.side) === !compact, 'initial sidebar state');
        assert.equal(await page.locator('#rdToc button').count(), 30);
        assert.equal(await page.locator('#rdSide .rd-tabs .lg-segment').count(), 1);
        assert.equal(await page.locator('#rdContents').getAttribute('aria-pressed'), 'true');
        assert.equal(await page.locator('#rdMarks .rd-place').count(), 15);
        assert.equal(paths.has('/api/series/10000'), false, 'unrequested series preload');
        if (compact) {
          await click('#rdMenu');
          await capture('contents');
          await focus('#rdToc button:last-child');
          await key('Tab');
          check(await page.evaluate(() => document.activeElement.id === 'rdMenu'), 'Tab escaped drawer');
          await scrollPanel('#rdSide', true);
          await capture('contents-end');
          await scrollPanel('#rdSide', false);
        }
        await checkPanelCorner(page, '#rdSide', '#rdCoverBox', 'tl', true);
        await click('#rdBookmarks');
        const both = await capture('bookmarks');
        await checkPanelCorner(page, '#rdShelf', '#rdFold', 'tr');
        check(both.shelf && Boolean(both.side) === !compact, 'opening bookmarks changes left panel');
        const trackX = both.shelf[2] - 9;
        const trackY = Math.round(both.shelf[1] + 0.78 * (both.shelf[3] - both.shelf[1]));
        await page.mouse.click(trackX, trackY);
        await settle();
        const [bodyTop, shelfTop] = await page.evaluate(() => [rdBody.scrollTop, rdShelf.scrollTop]);
        if (bodyTop || !shelfTop) {
          const message =
            'click shelf scrollbar at ' +
            [trackX, trackY] +
            ' -> body ' +
            bodyTop +
            ', shelf ' +
            shelfTop;
          check(false, message);
        }
        await scrollPanel('#rdBody', false);
        await scrollPanel('#rdShelf', false);
        await key('Home');
        if (!compact) await scrollPanel('#rdSide', true);
        await scrollPanel('#rdShelf', true);
        const end = await capture('bookmarks-end');
        if (
          end.scrollbars.some((a, i) =>
            end.scrollbars
              .slice(i + 1)
              .some(
                (b) =>
                  Math.min(a[2], b[2]) > Math.max(a[0], b[0]) &&
                  Math.min(a[3], b[3]) > Math.max(a[1], b[1])
              )
          )
        )
          check(false, 'scrollbar tracks overlap');
        if (!compact) await scrollPanel('#rdSide', false);
        await scrollPanel('#rdShelf', false);
        check(
          end.hits[2] === 'rdFold' && (compact || end.hits[0] === 'rdContents'),
          'sticky controls covered'
        );
        await click('#rdMarks .rd-bookmark:nth-child(3) .rd-place');
        const jumped = await capture('jump', false);
        check(
          jumped.page === '5' && jumped.active === 'rdBody' && Boolean(jumped.shelf) === !compact,
          'bookmark jump'
        );
        if (compact) await key('m');
        await click('#rdSeriesTab');
        await page.locator('#rdSeries .series-entry').first().waitFor();
        assert.equal(await page.locator('#rdSeriesTab').getAttribute('aria-pressed'), 'true');
        check((await page.locator('#rdSeries .series-entry').count()) === 2, 'series not loaded');
        await click('#rdContents');
        assert.equal(await page.locator('#rdContents').getAttribute('aria-pressed'), 'true');
        await click('#rdToc button:nth-child(2)');
        const chapter = await capture('chapter', false);
        check(
          chapter.page === '2' && chapter.active === 'rdBody' && Boolean(chapter.side) === !compact,
          'chapter jump'
        );
        if (compact) {
          await key('m');
          await focus('#rdContents');
          await key('Escape');
          const dismissed = await capture('esc-left', false);
          check(!dismissed.side && dismissed.active === 'rdMenu', 'Escape focus from contents');
          await key('m');
          await key('Control+f');
          await page.locator('#rdQuery').fill('水面以下');
          await page.waitForFunction(() => document.getElementById('rdHits').textContent.includes('/'));
          const found = await capture('find-from-drawer', false);
          check(!found.side && !found.dim && found.active === 'rdQuery', 'drawer covers search results');
          await key('Escape');
          check(
            await page.evaluate(() => document.activeElement.id === 'rdBody'),
            'search did not restore the text'
          );
          await key('b');
          await click('#rdView');
          check(
            (await page.isVisible('#rdOptions')) && !(await page.isVisible('#rdDim')),
            'drawer covers preferences'
          );
          await key('Escape');
          await key('b');
          await page.touchscreen.tap(32, 270);
          const dimmed = await capture('dim-close', false);
          check(!dimmed.shelf && !dimmed.dim, 'backdrop tap');
          check(dimmed.active === 'rdBookmarks', 'backdrop focus return');
          await key('b');
        }
        await focus('#rdFold');
        await key('Enter');
        const folded = await capture('folded', false);
        check(!folded.shelf && folded.active === 'rdBookmarks', 'fold did not restore trigger focus');
        if (!compact) {
          await focus('#rdContents');
          await key('m');
          const hidden = await capture('fold-left', false);
          check(!hidden.side && hidden.active === 'rdMenu', 'M focus from contents');
          await key('m');
          await key('b');
        }
        await key('f');
        const zen = await capture('zen', false);
        check(
          zen.active === 'rdBody' && !zen.side && !zen.shelf && !zen.foot && zen.focus === 'true',
          'focus mode'
        );
        await key('Escape');
        const restored = await capture('restored', false);
        check(
          restored.active === 'rdBody' && Boolean(restored.side && restored.shelf) === !compact,
          'leaving focus mode'
        );
        await focus('#rdMode');
        await key('Tab');
        check(await page.evaluate(() => document.activeElement.id === 'rdMenu'), 'forward Tab trap');
        await key('Shift+Tab');
        check(await page.evaluate(() => document.activeElement.id === 'rdMode'), 'reverse Tab trap');
        await key('Control+f');
        check(await page.evaluate(() => document.activeElement.id === 'rdQuery'), 'search focus');
        await key('Escape');
        check(await page.evaluate(() => document.activeElement.id === 'rdBody'), 'dismiss search');
        if (compact) check(saved.length === 0, 'mobile drawer was persisted');
        await click('#rdView');
        await click('#rdOptions [data-theme="paper"]');
        await click('#rdOptions [data-mode="pages"]');
        await page.selectOption('#rdFont', 'sans');
        await key('Escape');
        const paged = await capture('paper');
        check(
          paged.mode === 'pages' && paged.theme === 'paper' && paged.page === '2',
          'paper and author pages'
        );
        check(
          (await page.locator('#rdBody article > section:visible').count()) === 1,
          'author pages hidden'
        );
        if (compact) {
          await key('b');
          await capture('paper-shelf');
          await key('Escape');
        }
        await key('ArrowRight');
        check((await page.inputValue('#rdPage')) === '3', 'author page step');
        await click('#rdView');
        await click('#rdOptions [data-mode="book"]');
        await click('#rdSpread [data-spread="two"]');
        await page.selectOption('#rdEffect', 'none');
        await key('Escape');
        const paper = await capture('book');
        check(paper.mode === 'book' && paper.spread === (compact ? '1' : '2'), 'book spread');
        await key('ArrowRight');
        check(+(await page.inputValue('#rdPage')) === +paper.page + +paper.spread, 'book step');
        check(await eventually(() => saved.at(-1)?.effect === 'none'), 'reader write');
        const prefs = saved.at(-1) || {};
        check(
          prefs.theme === 'paper' &&
            prefs.mode === 'book' &&
            prefs.font === 'sans' &&
            prefs.spread === 'two',
          'reader settings patch'
        );
        if (compact) check(prefs.left == null && prefs.right == null, 'mobile overwrote desktop prefs');
        else {
          check(prefs.left && prefs.right, 'wide panel preferences');
          await page.setViewportSize({ width: 880, height });
          await page.locator('#rdSide').waitFor({ state: 'hidden' });
          const small = await capture('880', false);
          check(!small.shelf && !small.side && small.spread === '2', '880px should hide panels');
          await key('b');
          const drawer = await capture('880-drawer', false);
          check(drawer.shelf && !drawer.side && drawer.dim, '880px overlay mode');
          await page.setViewportSize({ width: 881, height });
          await page.locator('#rdSide').waitFor();
          const large = await capture('881');
          check(
            large.side && large.shelf && !large.dim && large.spread === '1',
            '881px did not restore both desktop panels'
          );
          await page.setViewportSize({ width, height });
          await settle();
        }
        await key('Escape');
        await page.locator('#reader').waitFor({ state: 'hidden' });
        await settle();
        check(
          await eventually(() => books.get(records[0].pid).reading.position > 0),
          'progress not saved'
        );
        check(
          await page.evaluate(() => !document.querySelector('#reader').contains(document.activeElement)),
          'focus remained in hidden reader'
        );
        await page.reload();
        await open();
        const again = await capture('reopen', false);
        check(
          again.active === 'rdBody' &&
            again.theme === 'paper' &&
            again.mode === 'book' &&
            +again.page > 1,
          'reader settings/progress lost after reload'
        );
        check(Boolean(again.side) === !compact && Boolean(again.shelf) === !compact, 'reopen panels');
        if (compact) await key('m');
        await click('#rdSeriesTab');
        await click('#rdSeries .series-entry:enabled');
        await page
          .locator('#reader:not(.rd-wait) #rdTitle')
          .filter({ hasText: records[1].title })
          .waitFor({ state: 'attached' });
        const other = await capture('switch', false);
        check(
          other.active === 'rdBody' && other.page === '1',
          'switching novels retained focus or progress'
        );
        check(
          !(await page.isVisible('#rdSeries')) && Boolean(other.shelf) === !compact,
          'series selection leaked to next novel'
        );
        await key('Escape');
        await page.locator('#reader').waitFor({ state: 'hidden' });
        assert.deepEqual(errors, []);
        console.log(channel, width, 'reader panels, scrolling, themes and reading position OK');
      } catch (error) {
        await shot('error');
        throw error;
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}
