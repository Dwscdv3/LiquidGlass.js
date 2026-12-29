// Only synthetic accounts and intercepted requests. Even author profile
// launches and clipboard writes terminate in this page's in-memory log.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { waitForStartup } from './gallery-checks.mjs';
import { galleryFixture, galleryOrigin, routeGallery } from './gallery-fixture.mjs';

const channels = process.argv.slice(2);
if (!channels.length) channels.push('chrome', 'msedge');
await mkdir('.test-output', { recursive: true });

function contextFixture() {
  const fixture = galleryFixture();
  const { data } = fixture;
  const { authors } = data('/api/authors');
  for (let i = 0; i < 60; i++) {
    authors.push({ ...authors[0], author_id: String(4000 + i), name: '测试作者 ' + i });
  }
  authors[0].name = '枫与深夜的森林 (Illustrator)';
  const groups = Array.from({ length: 28 }, (_, i) => {
    const a = i === 0 ? '晴日' : i === 1 ? '微风' : '季节 ' + i;
    const b = i === 0 ? '晴天' : i === 1 ? '清风' : '时节 ' + i;
    return {
      id: 'group-' + i,
      representative: a,
      tags: [a, b],
      union: 92 - i,
      total: 125,
      members: [
        { tag: a, count: 80 },
        { tag: b, count: 45 },
      ],
    };
  });
  const tags = [
    { tag: '山野', count: 100 },
    ...groups.flatMap((g) => g.members.map((m) => ({ ...m, groupId: g.id }))),
  ];
  const writes = [];
  fixture.data = (url, method, body) => {
    const { pathname } = new URL(url, galleryOrigin);
    if (pathname === '/api/authors') return { authors };
    if (pathname === '/api/tags') return { tags, groups };
    if (method === 'POST' && pathname !== '/api/settings') {
      const payload = JSON.parse(body);
      writes.push([pathname, payload]);
      if (pathname === '/api/tag-groups') return payload;
      if (pathname === '/api/artist-ratings') return { score: payload.score };
    }
    return data(url, method, body);
  };
  return { fixture, writes };
}

for (const channel of channels) {
  const browser = await chromium.launch({ channel });
  const page = await browser.newPage({
    viewport: { width: 1376, height: 850 },
    colorScheme: 'dark',
    hasTouch: true,
    serviceWorkers: 'block',
    offline: true,
  });
  const { fixture, writes } = contextFixture();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  await routeGallery(page, fixture, errors);
  await page.addInitScript(() => {
    window.calls = [];
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value) => window.calls.push(['copy', value]),
      },
    });
    window.open = (url) => {
      window.calls.push(['open', url]);
      return null;
    };
  });
  const at = (s) => page.locator(s);
  const author = at('#sideList [data-author="3001"]');
  const next = at('#sideList [data-author="3002"]');
  const tag = at('#sideList [data-tag="山野"]');
  const group = at('#sideList [data-group-card="group-0"]');
  const member = group.locator('[data-tag="晴天"]');
  const panel = at('#glassSideActions');
  const groups = at('#glassSideGroups');
  const groupAction = (name) => groups.getByRole('menuitem', { name });
  const opener = panel.locator('[data-lg-submenu]');
  const classic = at('#sideMenu');
  const key = (k) => page.keyboard.press(k);
  const shot = (label) =>
    page.screenshot({ path: '.test-output/' + channel + '-gallery-actions-' + label + '.png' });
  const rest = () =>
    page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    );
  const hidden = () => panel.waitFor({ state: 'hidden' });
  const escape = async () => {
    await key('Escape');
    await hidden();
  };
  const action = (label) => panel.getByRole('menuitem', { name: label });
  const focused = (node) => node.evaluate((el) => el === document.activeElement);
  async function checkCapsule(node) {
    const metrics = await node.evaluate((el) => {
      const row = el.getBoundingClientRect();
      return {
        height: row.height,
        capsule: parseFloat(getComputedStyle(el).borderTopLeftRadius) >= row.height / 2,
        overflow: el.scrollWidth - el.clientWidth,
        offCenter: Array.from(el.children)
          .filter((child) => {
            const box = child.getBoundingClientRect();
            return box.height && Math.abs(box.top + box.bottom - row.top - row.bottom) > 1;
          })
          .map((child) => child.className),
      };
    });
    assert.deepEqual(metrics, { height: 44, capsule: true, overflow: 0, offCenter: [] });
  }
  async function checkListEnd(label) {
    const list = at('#sideList');
    await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await rest();
    await rest();
    const end = await list.evaluate((el) => {
      const rows = el.querySelectorAll(':scope > .vitem');
      const last = rows[rows.length - 1];
      return {
        last: last.dataset.vkey,
        expected: sidebarView.items.at(-1).key,
        gap: el.scrollHeight - el.clientHeight - el.scrollTop,
        bottom: last.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom,
        rendered: rows.length,
        total: sidebarView.items.length,
      };
    });
    assert.equal(end.last, end.expected, label);
    assert.ok(
      end.rendered < end.total && end.bottom <= 1 && Math.abs(end.gap) <= 1,
      label + ' lost the bottom of the list ' + JSON.stringify(end)
    );
    await list.evaluate((el) => (el.scrollTop = 0));
    await rest();
    await rest();
    assert.equal(await list.evaluate((el) => el.scrollTop), 0, label);
  }
  async function scrollAndReturn() {
    const start = await page.evaluate(() => {
      const top = els.sideList.scrollTop;
      els.sideList.scrollTop += 2;
      return top;
    });
    await rest();
    assert.notEqual(await page.evaluate(() => els.sideList.scrollTop), start);
    await page.evaluate((top) => {
      els.sideList.scrollTop = top;
    }, start);
    await rest();
  }
  // Reopening normally starts a silent refresh. Keep exactly the same
  // rows here so a replacement cannot hide a stale menu or gesture.
  async function collapseAndReturn() {
    await page.evaluate(() => {
      for (const open of [false, true]) {
        if (glassUI.compactSides.matches) openDrawer = open ? 'left' : '';
        else settings.leftOpen = open;
        syncSidePanels();
      }
    });
  }
  async function opened() {
    await at(
      '.lg-menu-layer[data-state=open]:popover-open #glassSideActions.lg-menu[role=menu]'
    ).waitFor();
    assert.equal(await classic.isVisible(), false);
    assert.equal(await panel.count(), 1);
    const fit = await panel.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return (
        r.x >= 7 &&
        r.y >= 7 &&
        r.right <= innerWidth - 7 &&
        r.bottom <= innerHeight - 7 &&
        el.scrollWidth <= el.clientWidth + 1
      );
    });
    assert.ok(fit, 'context menu exceeds viewport or clips a row');
  }
  async function right(row) {
    await row.click({ button: 'right' });
    await opened();
  }
  async function dots(row) {
    await row.hover();
    await row.locator('.author-more,.tag-more').first().click();
    await opened();
  }
  try {
    await page.goto(galleryOrigin);
    await waitForStartup(page);
    await author.waitFor();
    await rest();
    await checkListEnd('authors');
    // Move an author up three virtual slots (two peers and a group title).
    // The new row is still in overscan, but has left the visible area.
    await page.evaluate(() => {
      settings.authorSort = 'score';
      state.authors.forEach((a, i) => {
        a.score = i < 6 ? 9 : i < 8 ? 8 : i === 8 ? 7 : 0;
        a.count = i === 8 ? 100 : 10;
      });
      renderAuthors();
      scrollSidebarToAuthor('3009');
    });
    await rest();
    const ranked = at('#sideList [data-author="3009"] [role=slider]');
    await ranked.evaluate((el) => {
      const list = els.sideList;
      list.scrollTop += el.getBoundingClientRect().top - list.getBoundingClientRect().top - 55;
      el.focus({ preventScroll: true });
    });
    await rest();
    assert.ok(await focused(ranked));
    const savedRating = page.waitForResponse(/\/api\/artist-ratings$/);
    await key('ArrowUp');
    await (await savedRating).finished();
    await rest();
    assert.ok(
      await ranked.evaluate(
        (el) => el.getBoundingClientRect().bottom <= els.sideList.getBoundingClientRect().top
      )
    );
    assert.ok(await focused(at('#sideLeft')), 'offscreen rating kept focus after sorting');
    await key('ArrowUp');
    await rest();
    assert.deepEqual(
      writes.splice(0).map(([, body]) => [body.artist_id, body.score]),
      [['3009', 8]]
    );
    await page.evaluate(() => {
      settings.authorSort = 'count';
      return loadSidePanel();
    });
    await rest();
    // Only the trailing part of a long name yields to the touch targets.
    // Previewing half a star and moving to "more" in the same row
    // restores the real value without writing or changing the filter.
    const name = author.locator('.name');
    await checkCapsule(author);
    assert.ok((await author.getAttribute('title')).includes(await name.innerText()));
    const before = await name.boundingBox();
    const moreBox = await author.locator('.author-more').boundingBox();
    await author.getByRole('slider').tap();
    assert.equal(await author.getByRole('slider').getAttribute('aria-valuenow'), '5');
    const lastStar = author.locator('[data-star="5"]');
    const box = await lastStar.boundingBox();
    const active = await name.boundingBox();
    await checkCapsule(author);
    assert.deepEqual(await author.locator('.author-more').boundingBox(), moreBox);
    assert.deepEqual({ ...active, width: before.width }, before);
    // At DPR 1 Chromium can lay out 100 painted pixels as 99 + 63/64.
    // Keep fractional coordinates for the position check above.
    const covers = (rect, pixels) =>
      rect.width + 1 / 64 >= pixels && Math.round(rect.x + rect.width) - Math.round(rect.x) >= pixels;
    assert.ok(covers(before, 100) && covers(active, 42), JSON.stringify({ before, active }));
    assert.ok(box.width >= 20 && box.height >= 24);
    assert.ok(
      await name.evaluate(
        (el) => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis'
      )
    );
    await shot('author-rating');
    const preview = () => author.locator('.stars').getAttribute('data-rating');
    for (const [at, score] of [
      [0.25, '9'],
      [0.75, '10'],
    ]) {
      await page.mouse.move(box.x + at * box.width, box.y + box.height / 2);
      assert.equal(await preview(), score);
      assert.deepEqual(await name.boundingBox(), active);
    }
    await author.locator('.author-more').hover();
    assert.equal(await preview(), '5');
    assert.deepEqual(writes, []);
    // The author still on screen keeps the same button in both directions.
    // A retained, overscanned rating cannot keep writing from off screen.
    const kept = at('#sideList [data-author="3005"] .name');
    await kept.focus();
    assert.deepEqual(await name.boundingBox(), before);
    const originalButton = await kept.elementHandle();
    const scrollList = async (top) => {
      await at('#sideList').evaluate((el, value) => (el.scrollTop = value), top);
      await rest();
    };
    for (const top of [130, 0]) {
      await scrollList(top);
      assert.ok(await originalButton.evaluate((el) => el.isConnected && el === document.activeElement));
    }
    await originalButton.dispose();
    await author.getByRole('slider').focus();
    await scrollList(130);
    assert.equal(await author.count(), 1);
    assert.ok(await focused(at('#sideLeft')));
    await key('ArrowRight');
    await rest();
    assert.deepEqual(writes, []);
    await scrollList(0);
    // Half-stars are a single keyboard control. Saving (twice) repaints
    // the virtual row. Keep focus on the same author throughout.
    await author.locator('.name').focus();
    await key('Tab');
    const rating = author.getByRole('slider');
    assert.ok(await focused(rating));
    for (const [k, score] of [
      ['ArrowRight', 6],
      ['End', 10],
      ['Home', 0],
      ['ArrowUp', 1],
    ]) {
      const updated = page.waitForResponse(/\/api\/artist-ratings$/);
      await key(k);
      await (await updated).finished();
      await rest();
      assert.equal(await rating.getAttribute('aria-valuenow'), String(score));
      assert.ok(await focused(rating), 'lost focus on rating ' + score);
      if (k === 'Home' || k === 'End') await key(k);
    }
    assert.deepEqual(
      writes.splice(0).map(([p, b]) => [p, b.artist_id, b.score]),
      [6, 10, 0, 1].map((n) => ['/api/artist-ratings', '3001', n])
    );
    assert.equal(await page.evaluate(() => state.authorId), '');
    await key('Tab');
    assert.ok(await focused(author.locator('.author-more')));
    // Touch has no hover. The reveal tap and tapping an actual half-star
    // have different effects even at the same screen position.
    assert.ok(await lastStar.isHidden());
    const tapRight = { position: { x: box.width * 0.75, y: box.height / 2 } };
    const bounds = await rating.boundingBox();
    await page.touchscreen.tap(bounds.x + bounds.width - box.width * 0.25, bounds.y + bounds.height / 2);
    assert.ok(await lastStar.isVisible());
    assert.equal(await rating.getAttribute('aria-valuenow'), '1');
    assert.deepEqual(writes, []);
    const savedTouch = page.waitForResponse(/\/api\/artist-ratings$/);
    await lastStar.tap(tapRight);
    await (await savedTouch).finished();
    await rest();
    assert.deepEqual(
      writes.splice(0).map(([, body]) => [body.artist_id, body.score]),
      [['3001', 10]]
    );
    assert.equal(await rating.getAttribute('aria-valuenow'), '10');
    assert.equal(await page.evaluate(() => state.authorId), '');
    await right(author.locator('.name'));
    assert.equal(await panel.getByRole('menuitem').count(), 3);
    assert.equal(await panel.locator('button svg').count(), 3);
    assert.equal(await author.locator('.author-more').getAttribute('aria-expanded'), 'true');
    await shot('author');
    await escape();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await dots(author);
    await action('打开 pixiv 主页').click();
    await hidden();
    const more = next.locator('.author-more');
    await more.focus();
    await key('Shift+F10');
    await opened();
    assert.ok(await focused(action('立即更新此作者')));
    await key('End');
    await key('Enter');
    await hidden();
    assert.ok(await focused(more), 'keyboard source lost focus');
    assert.deepEqual(await page.evaluate(() => window.calls), [
      ['open', 'https://www.pixiv.net/users/3001'],
      ['copy', '3002'],
    ]);
    assert.equal(await page.evaluate(() => state.authorId), '');
    // A recycled row cannot send a command, even inside the mutation
    // observer's own delivery window. A normal repaint closes the popup.
    await right(author.locator('.name'));
    await author.evaluate((el) => {
      el.dataset.author = '3002';
      document.querySelector('#glassSideActions button').click();
      renderAuthors();
    });
    await hidden();
    assert.deepEqual(writes, []);
    await right(author.locator('.name'));
    await page.evaluate(() => renderAuthors());
    await hidden();
    await right(author.locator('.name'));
    await page.evaluate(() => els.sideList.dispatchEvent(new Event('scroll')));
    await opened();
    await page.evaluate(() => {
      els.sideList.scrollTop = 80;
    });
    await hidden();
    await page.evaluate(() => {
      els.sideList.scrollTop = 0;
    });
    await rest();
    await dots(next);
    const updated = page.waitForResponse(/\/api\/artist-fetch\/start$/);
    await action('立即更新此作者').click();
    await updated;
    await hidden();
    assert.deepEqual(writes.splice(0), [
      ['/api/artist-fetch/start', { artist_id: '3002', mode: 'incremental', skipHours: 0 }],
    ]);

    await at('#sideTabs [data-panel=tags]').click();
    await tag.waitFor();
    await rest();
    await checkCapsule(tag);
    await checkCapsule(group.locator('.tag-group-head'));
    await checkListEnd('tag groups');
    // Font fallback or resized content can differ from a cached height.
    // The unseen last group must still land at the bottom on the first jump.
    const taller = await page.addStyleTag({
      content: '#sideList [data-group-card="group-27"] .tag-group-head { min-height: 90px }',
    });
    await checkListEnd('taller last group');
    await taller.evaluate((el) => el.remove());
    const tagButton = tag.locator('.tag-more');
    await tagButton.focus();
    await key('Enter');
    await opened();
    assert.ok(await focused(action('新建标签组')));
    assert.equal(await groups.locator('button').count(), 0, 'eagerly rendered the group list');
    await key('ArrowDown');
    await key('ArrowRight');
    await groups.waitFor();
    // The original experiment scrolls the root panel to navigate a subpage.
    // A second pane must keep its parent visible and scroll independently.
    const cascade = (await groups.getAttribute('role')) === 'menu';
    if (cascade) {
      assert.ok(await opener.isVisible());
      assert.equal(await opener.getAttribute('aria-expanded'), 'true');
      assert.equal(await opener.getAttribute('aria-controls'), 'glassSideGroups');
      assert.equal(await groups.locator('[data-lg-back]').count(), 0);
      assert.ok(await focused(groupAction('晴日')));
    } else assert.ok(await focused(groups.locator('[data-lg-back]')));
    await key('End');
    assert.ok(await focused(groupAction('新建标签组')));
    assert.ok(
      await (cascade ? groups : panel).evaluate((el) => {
        const r = el.getBoundingClientRect();
        const last = document.activeElement.getBoundingClientRect();
        return el.scrollTop > 0 && last.top >= r.top - 1 && last.bottom <= r.bottom + 1;
      }),
      'End did not reveal the last group action'
    );
    if (cascade) assert.equal(await panel.evaluate((el) => el.scrollTop), 0);
    await key('Escape');
    await groups.waitFor({ state: 'hidden' });
    assert.equal(await opener.getAttribute('aria-expanded'), 'false');
    assert.ok(await focused(action('添加到组')));
    await key('Escape');
    await hidden();
    assert.ok(await focused(tagButton));
    await right(group.locator('.tag-group-title'));
    assert.equal(await action('解散组').getAttribute('data-destructive'), '');
    await action('按整组筛选').click();
    await hidden();
    assert.equal(await at('#search').inputValue(), 'tag:晴日');
    const toggleGroup = group.locator('[data-toggle-group]');
    await toggleGroup.focus();
    for (const [button, expanded] of [
      ['Enter', 'true'],
      ['Space', 'false'],
      ['Enter', 'true'],
    ]) {
      await key(button);
      await rest();
      assert.equal(await toggleGroup.getAttribute('aria-expanded'), expanded);
      assert.ok(await focused(toggleGroup), 'group toggle lost focus during resize');
    }
    await member.waitFor();
    await checkCapsule(member);
    await right(member.locator('.name'));
    assert.equal(await panel.getByRole('menuitem').count(), 5);
    assert.equal(await action('按整组筛选').count(), 0);
    await shot('member');
    await action('移到其它组').click();
    await groupAction('微风').waitFor();
    assert.equal(await groupAction('晴日').count(), 0);
    if (cascade) await key('ArrowLeft');
    else await groups.locator('[data-lg-back]').click();
    await groups.waitFor({ state: 'hidden' });
    assert.ok(await focused(opener));
    await action('编辑成员').click();
    await hidden();
    await at('#tgModal').waitFor();
    assert.equal(await page.evaluate(() => state.editingGroup.id), 'group-0');
    await key('Escape');
    await at('#tgModal').waitFor({ state: 'hidden' });

    // A late conversion estimate for A cannot appear over B. Changing the
    // source after a valid estimate must not submit a different operation.
    const plan = /\/api\/tag-convert\/plan\?/;
    const sendPlan = (route) =>
      route.fulfill({ json: { groupId: 'group-0', target: '晴天', total: 4 } });
    for (const interrupt of [scrollAndReturn, collapseAndReturn, () => right(tag.locator('.name'))]) {
      const held = Promise.withResolvers();
      await page.route(
        plan,
        async (route) => {
          await held.promise;
          await sendPlan(route);
        },
        { times: 1 }
      );
      await dots(member);
      const waiting = page.waitForRequest(plan);
      await action('将所有同组收藏标签迁移').click();
      const req = await waiting;
      assert.equal(new URL(req.url()).searchParams.get('sources'), 'illustPublic');
      assert.equal(new URL(req.url()).searchParams.get('target'), '晴天');
      await hidden();
      const origin = await member.elementHandle();
      await interrupt();
      const delivered = page.waitForResponse(plan);
      held.resolve();
      await (await delivered).finished();
      await rest();
      assert.ok(await origin.evaluate((el) => el.isConnected), 'target row was replaced');
      await origin.dispose();
      assert.equal(await at('#tcModal').isVisible(), false, interrupt.name);
    }
    await escape();
    await page.route(plan, sendPlan);
    await dots(member);
    await action('将所有同组收藏标签迁移').click();
    await at('#tcModal').waitFor();
    assert.ok(await focused(at('#tcCancel')));
    await page.evaluate(() => state.filters.sources.add('private'));
    await at('#tcStart').click();
    await at('#tcModal').waitFor({ state: 'hidden' });
    assert.deepEqual(writes, []);
    await right(member.locator('.name'));
    assert.ok(await action('将所有同组收藏标签迁移').isDisabled());
    await escape();
    await page.evaluate(() => state.filters.sources.delete('private'));

    await dots(member);
    await action('将所有同组收藏标签迁移').click();
    await at('#tcModal').waitFor();
    await page.evaluate(() => state.tagGroups[0].tags.push('云开'));
    await at('#tcStart').click();
    await at('#tcModal').waitFor({ state: 'hidden' });
    assert.deepEqual(writes, []);
    await page.evaluate(() => state.tagGroups[0].tags.pop());

    await dots(member);
    await action('将所有同组收藏标签迁移').click();
    await at('#tcModal').waitFor();
    await page.evaluate(() => {
      state.tagGroups = structuredClone(state.tagGroups);
    });
    const started = page.waitForResponse(/\/api\/tag-convert\/start$/);
    await at('#tcStart').click();
    await started;
    await at('#tcModal').waitFor({ state: 'hidden' });
    assert.deepEqual(writes.splice(0), [
      ['/api/tag-convert/start', { source: 'illustPublic', target: '晴天' }],
    ]);

    await dots(tag);
    await action('添加到组').click();
    const saved = page.waitForResponse(/\/api\/tag-groups$/);
    const refreshed = page.waitForResponse(/\/api\/tags\?/);
    await groupAction('微风').click();
    await hidden();
    await groups.waitFor({ state: 'hidden' });
    await saved;
    await (await refreshed).finished();
    assert.equal(writes.length, 1);
    assert.equal(writes[0][0], '/api/tag-groups');
    assert.deepEqual(writes[0][1].groups.find((g) => g.id === 'group-1').tags, ['微风', '清风', '山野']);
    await group.waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light' });
    const loaded = page.waitForResponse(/\/api\/tags\?/);
    await at('#btnLeft').click();
    await (await loaded).finished();
    await tag.waitFor();
    await rest();
    await checkListEnd('drawer');
    const cdp = await page.context().newCDPSession(page);
    const touch = async (type, el) => {
      const b = el && (await el.boundingBox());
      const touchPoints = b ? [{ id: 1, x: b.x + b.width / 2, y: b.y + b.height / 2 }] : [];
      await cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    };
    for (const interrupt of [scrollAndReturn, collapseAndReturn]) {
      await touch('touchStart', tag.locator('.name'));
      await interrupt();
      // Keep a stationary contact beyond GlassMenu's 510 ms hold delay.
      await page.waitForTimeout(600);
      assert.equal(await panel.isVisible(), false, 'stale hold after ' + interrupt.name);
      await touch('touchCancel');
    }
    await touch('touchStart', tag.locator('.name'));
    await opened();
    await touch('touchMove', action('新建标签组'));
    await touch('touchEnd');
    await rest();
    await opened();
    assert.equal(await at('#tgModal').isVisible(), false);
    assert.equal(await at('#search').inputValue(), 'tag:晴日');
    // Let the preceding desktop transfer notifications expire. A touch
    // release must leave the menu open even after the list settles.
    await page.waitForFunction(() => els.toast.childElementCount === 0);
    await opened();
    await shot('touch');
    await escape();
    assert.ok(await tag.isVisible(), 'Escape dismissed the drawer under the menu');
    await right(tag.locator('.name'));
    await page.evaluate(() => closeDrawer());
    await hidden();
    assert.equal(await tag.isVisible(), false);

    await page.setViewportSize({ width: 1376, height: 850 });
    await page.goto(galleryOrigin + '/?glass=off');
    await author.locator('.name').click({ button: 'right' });
    await classic.waitFor();
    assert.equal(await panel.count(), 0);
    assert.equal(await classic.getByRole('menuitem').count(), 3);
    await key('Escape');
    await at('#sideTabs [data-panel=tags]').click();
    await tag.locator('.name').click({ button: 'right' });
    await classic.getByRole('menuitem', { name: '添加到组' }).click();
    assert.ok(await classic.getByRole('menuitem', { name: '微风' }).isVisible());
    await key('Escape');
    assert.deepEqual(errors, []);
    console.log(
      channel,
      'author, tag and group actions, keyboard, hold, stale commands and fallback OK'
    );
  } catch (error) {
    await shot('failure').catch(() => {});
    console.error(channel, errors);
    throw error;
  } finally {
    await browser.close();
  }
}
