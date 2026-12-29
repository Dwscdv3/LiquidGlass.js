import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import {
  checkGridOffsets,
  checkOverlayScroll,
  checkScale,
  checkGalleryEdge,
  viewSection,
  waitForStartup,
} from './gallery-checks.mjs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const url = pathToFileURL('dist/ColorGallery-preview.html').href;
// Isolate both clipboard APIs before activating a command, including on
// older previews. A denied writeText also exercises the legacy fallback.
function mockClipboard() {
  const attempts = (window.clipboardAttempts = []);
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      async writeText() {
        attempts.push('writeText');
        throw new Error('Clipboard disabled in preview test');
      },
      async write() {
        attempts.push('write');
      },
    },
  });
  Object.defineProperty(document, 'execCommand', {
    value(command) {
      attempts.push('execCommand:' + command);
      return false;
    },
  });
}

async function checkReadOnlyMenu(page) {
  await page.evaluate(mockClipboard);
  const author = page.locator('#sideList [data-author]').first();
  const actions = page.locator('.lg-menu-layer[data-state=open] #glassSideActions');
  const hint = page.locator('#previewHint');
  const dismiss = async () => {
    await page.keyboard.press('Escape');
    await actions.waitFor({ state: 'hidden' });
  };
  if (!(await page.locator('#sideLeft').isVisible())) await page.locator('#btnLeft').click();
  await author.locator('.name').focus();
  await page.keyboard.press('Tab');
  const rating = author.getByRole('slider');
  const score = await rating.getAttribute('aria-valuenow');
  assert.equal(await rating.evaluate((el) => document.activeElement === el), true);
  await page.keyboard.press('ArrowRight');
  assert.equal(await rating.getAttribute('aria-valuenow'), score);
  await author.locator('.author-more').focus();
  await page.keyboard.press('Shift+F10');
  await actions.waitFor();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => window.clipboardAttempts), []);
  await dismiss();
  await page.locator('#sideTabs [data-panel=tags]').click();
  const tag = page.locator('#sideList [data-tag] .name').first();
  await tag.click({ button: 'right' });
  await actions.getByRole('menuitem', { name: '添加到组' }).click();
  // Scope to the picker. A cascade keeps the parent's similarly named
  // command visible, while an inline subpage replaces its parent rows.
  const groups = page.locator('#glassSideGroups');
  const create = groups.getByRole('menuitem', { name: '新建标签组' });
  await groups.waitFor();
  if ((await groups.getAttribute('role')) === 'menu')
    assert.ok(await actions.locator('[data-lg-submenu][aria-expanded=true]').isVisible());
  else await groups.locator('[data-lg-back]').waitFor();
  for (const keyboard of [false, true]) {
    await hint.evaluate((el) => (el.textContent = ''));
    if (keyboard) await create.press('Enter');
    else await create.click();
    assert.match(await hint.textContent(), /不执行账号、复制或下载操作/);
    assert.equal(await page.locator('#tgModal').isVisible(), false);
    assert.ok(await groups.isVisible());
  }
  await page.keyboard.press('Escape');
  await groups.waitFor({ state: 'hidden' });
  assert.ok(await actions.isVisible());
  await dismiss();
  await page.locator('#sideTabs [data-panel=authors]').click();
  const card = page.locator('.card[data-pid]').first();
  const menu = page.locator('.lg-menu-layer[data-state=open] #glassCardActions');
  await card.locator('.frame').click({ button: 'right' });
  await menu.waitFor();
  await menu.getByText('复制 PID', { exact: true }).click();
  const mouse = await hint.textContent();
  await page.keyboard.press('Escape');
  await page.waitForSelector('.lg-menu-layer:popover-open', { state: 'hidden' });
  await card.locator('.card-bm').focus();
  await page.keyboard.press('Shift+F10');
  await menu.waitFor();
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), '复制 pixiv 链接');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => window.clipboardAttempts), []);
  assert.match(mouse, /不执行账号、复制或下载操作/);
  assert.match(await hint.textContent(), /不执行账号、复制或下载操作/);
  assert.ok(await card.evaluate((el) => el._record.pages > 1));
  await menu.getByText('分享指定页…', { exact: true }).click();
  assert.equal(await page.locator('#shareModal').isVisible(), false);
  // Blocking commands must leave the actual artwork preview usable.
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('.glass-card-preview:focus').count(), 1);
  await page.locator('.glass-card-preview').click();
  await page.waitForFunction(() => document.querySelector('#lbImage').naturalWidth === 720);
  await page.waitForSelector('.lg-photo-transfer', { state: 'detached' });
  // The original integration has only the grid menu. Newer galleries also
  // share a command panel between the viewer button and the image itself.
  if (await page.locator('#lbMore').count()) {
    const viewer = page.locator('.lg-menu-layer[data-state=open] #glassViewerActions');
    await page.locator('#lbMore').click();
    await viewer.getByText('复制 PID', { exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.clipboardAttempts), []);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.lg-menu-layer:popover-open', { state: 'hidden' });
    await page.locator('#lbImage').click({ button: 'right' });
    await viewer.getByText('分享指定页…', { exact: true }).click();
    assert.equal(await page.locator('#shareModal').isVisible(), false);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.lg-menu-layer:popover-open', { state: 'hidden' });
  }
  const original = page.locator('#lbPanel .media-row').first();
  assert.equal(await original.locator('.media-row-name').innerText(), '原图 SVG');
  const bytes = await page.locator('#lbImage').evaluate((image) => {
    const svg = decodeURIComponent(image.src.slice(image.src.indexOf(',') + 1));
    return new TextEncoder().encode(svg).length;
  });
  assert.equal(
    await original.locator('.media-row-size').innerText(),
    await page.evaluate((n) => formatBytes(n), bytes)
  );
  // Compare two local sources without a server. The synthetic compression
  // uses canvas, so the inspector must label its actual codec.
  const track = page.getByRole('group', { name: '图片版本' });
  const compressed = page.locator('#lbPanel .media-row').last();
  assert.equal(await compressed.locator('.media-row-name').innerText(), '压缩 WebP');
  assert.match(await compressed.locator('.media-row-note').innerText(), /省 [1-9]\d?%/);
  await track.getByRole('button', { name: '压缩' }).click();
  await page.waitForFunction(() => {
    const image = document.querySelector('#lbImage');
    return image.currentSrc.startsWith('blob:') && image.naturalWidth === 720;
  });
  assert.equal(await track.locator('.on[aria-pressed=true]').textContent(), '压缩');
  await track.getByRole('button', { name: '原图' }).click();
  await page.waitForFunction(() => {
    const image = document.querySelector('#lbImage');
    return image.currentSrc.startsWith('data:image/svg+xml') && image.naturalWidth === 720;
  });
  assert.equal(await track.locator('.on[aria-pressed=true]').textContent(), '原图');
  // Even with a simulated local original, the preview must never expose a write.
  for (const action of ['delete-orig', 'delete-compressed', 'compress']) {
    const blocked = await page.locator(`#lbPanel [data-media-action="${action}"]`).evaluate((button) => {
      let event;
      window.addEventListener('click', (e) => (event = e), { capture: true, once: true });
      button.click();
      return event?.defaultPrevented;
    });
    assert.equal(blocked, true);
  }
  assert.match(await hint.textContent(), /不执行账号、复制或下载操作/);
  await page.locator('#lbClose').focus();
  await page.keyboard.press('e');
  assert.equal(await page.locator('#bmModal').isVisible(), false);
  await page.keyboard.press('l');
  await page.locator('#lbCopy').click();
  assert.deepEqual(await page.evaluate(() => window.clipboardAttempts), []);
  await page.locator('#lbClose').click();
  await page.waitForSelector('.lg-photo-transfer', { state: 'detached' });
}

// A valid computed clip is insufficient. At fractional scale Chromium
// can composite the *whole* strip, including the gaps between cards.
async function checkTagMask(browser, channel, dpr) {
  const page = await browser.newPage({
    viewport: { width: 1678, height: 907 },
    deviceScaleFactor: dpr,
    colorScheme: 'light',
    offline: true,
  });
  try {
    await page.goto(url + '?overlay=1');
    await waitForStartup(page);
    const row = page.locator('.grid[data-tag-blur] .grid-row:has(.card-tag)').first();
    await row.waitFor();
    await page.evaluate(() => document.fonts.ready);
    // At fractional scale the same rounded clip can rasterize differently
    // from one capture to the next. Paint the test pattern and the actual
    // title wash once across the row. This also gives every gap its own
    // high-contrast signal without moving the cards or changing their mask.
    const { wash, height, gap, offset } = await row.evaluate((node) => {
      const [a, b] = node.querySelectorAll('.card');
      const info = a.querySelector('.info');
      const right = a.getBoundingClientRect().right;
      const left = b.getBoundingClientRect().left;
      return {
        wash: getComputedStyle(info).backgroundImage,
        height: info.getBoundingClientRect().height,
        gap: (right + left) / 2,
        offset: node.getBoundingClientRect().left,
      };
    });
    assert.match(wash, /gradient\(/);
    await page.addStyleTag({
      content: `
    .grid .card .card-bm, .grid .frame img {visibility:hidden!important}
    .grid .grid-row {
      background:${wash} 0 100% / 100% ${height}px no-repeat,
        repeating-linear-gradient(90deg,#fff 0 4px,#000 4px 8px)!important;
    }
    .grid .card, .grid .card .frame, .grid .card .info {
      background:transparent!important; border-color:transparent!important; box-shadow:none!important;
    }
    .grid .card, .grid .frame img {transition:none!important}
  `,
    });
    await page.waitForFunction(() => {
      const first = document.querySelector('.grid[data-tag-blur] .grid-row:has(.card-tag)');
      return first && parseFloat(getComputedStyle(first, '::before').height) > 0;
    });
    const tags = await row
      .locator('.card-tag')
      .evaluateAll((elements) => elements.map((tag) => tag.getBoundingClientRect().toJSON()));
    assert(tags.length > 1);
    // At fractional DPR, a cropped browser capture can shift the strip by a
    // physical pixel. Take the viewport and sample the tag rows in device space.
    const top = Math.floor((Math.min(...tags.map((tag) => tag.top)) - 4) * dpr);
    const bottom = Math.ceil((Math.max(...tags.map((tag) => tag.bottom)) + 4) * dpr);
    const take = async (name) => {
      // Require two consecutive identical strips for each filter state.
      const path = '.test-output/' + channel + '-gallery-tags-' + dpr + '-' + name + '.png';
      const captures = [];
      let previous;
      for (let i = 0; i < 5; i++) {
        const png = await page.screenshot({ path });
        captures.push(png);
        const frame = PNG.sync.read(png);
        const strip = frame.data.subarray(top * frame.width * 4, bottom * frame.width * 4);
        if (previous?.equals(strip)) return frame;
        previous = strip;
      }
      // The last capture can already equal a subsequent passing run. Keep
      // the preceding frames too so a changing column can be located.
      for (const [i, png] of captures.entries())
        await writeFile(path.replace('.png', '-unstable-' + i + '.png'), png);
      assert.fail(`Unstable ${name} tag strip in ${channel} at ${dpr}x`);
    };
    const glass = await take('glass');
    const toggle = await page.addStyleTag({
      content: '.grid .grid-row::before{backdrop-filter:none!important}',
    });
    const plain = await take('plain');
    // Deliberately open an 8px window in the first gap. A fixture that
    // no longer exposes the backdrop must fail even when outside === 0.
    await toggle.evaluate(
      (style, x) => {
        style.textContent = `.grid .grid-row::before {
        mask:linear-gradient(black,black) ${x}px 0 / 8px 100% no-repeat!important
      }`;
      },
      gap - offset - 4
    );
    const leak = await take('gap');
    let inside = 0,
      outside = 0,
      injected = 0;
    assert(top >= 0 && bottom <= glass.height);
    for (let i = top * glass.width * 4; i < bottom * glass.width * 4; i += 4) {
      const x = (((i / 4) % glass.width) + 0.5) / dpr;
      if (Math.abs(x - gap) < 4 && Math.abs(leak.data[i + 1] - plain.data[i + 1]) >= 8) injected++;
      if (Math.abs(glass.data[i + 1] - plain.data[i + 1]) < 8) continue;
      const y = (Math.floor(i / 4 / glass.width) + 0.5) / dpr;
      if (tags.some((t) => x >= t.left - 1 && x <= t.right + 1 && y >= t.top - 1 && y <= t.bottom + 1))
        inside++;
      else outside++;
    }
    console.log(channel, dpr, 'blur pixels', { inside, outside, injected });
    assert(inside > 300, 'Tag blur is missing');
    assert.equal(outside, 0, 'Blur spilled into the cover or the next card');
    assert(injected > 100, 'Missed a deliberate leak between two cards');
  } finally {
    await page.close();
  }
}
const channels = process.argv.slice(2);
if (!channels.length) channels.push('chrome', 'msedge');
await mkdir('.test-output', { recursive: true });
for (const channel of channels) {
  const browser = await chromium.launch({ channel, ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    for (const dpr of [1.25, 1.5]) await checkTagMask(browser, channel, dpr);
    const page = await browser.newPage({
      viewport: { width: 1512, height: 912 },
      colorScheme: 'light',
      offline: true,
    });
    const errors = [],
      network = [];
    page.on('pageerror', (e) => errors.push(e.stack?.slice(0, 500)));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 240));
    });
    page.on('request', (r) => {
      if (!r.url().startsWith(url) && !r.url().startsWith('data:') && !r.url().startsWith('blob:'))
        network.push(r.url().slice(0, 140));
    });
    page.setDefaultTimeout(6000);
    const ready = async () => {
      await waitForStartup(page);
      await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth > 0);
    };
    const image = async (name) => {
      await page.waitForTimeout(660);
      await page.screenshot({
        path: '.test-output/' + channel + '-gallery-offline-' + name + '.png',
        timeout: 18000,
      });
    };
    try {
      await page.goto(url);
      await ready();
      await page.evaluate(() => document.fonts.ready);
      await image('grid');
      await page.locator('#btnView').click();
      await page.waitForSelector('.lg-menu-layer[data-state=open]');
      await image('light');
      // Even with native scrollbars enabled, the thumb overlays the
      // original width and the whole scroll range remains reachable.
      const settings = page.locator('#viewPopover');
      const scrollbar = await settings.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return {
          width: el.offsetWidth - el.clientWidth,
          x: r.right - 8,
          top: r.top,
          bottom: r.bottom,
          max: el.scrollHeight - el.clientHeight,
        };
      });
      assert.equal(scrollbar.width, 0);
      if (scrollbar.max > 0) {
        await page.mouse.move(scrollbar.x, scrollbar.top + 78);
        await page.mouse.down();
        await page.mouse.move(scrollbar.x, scrollbar.bottom - 42, { steps: 6 });
        await page.mouse.up();
        await page.waitForFunction(() => {
          const el = document.querySelector('#viewPopover');
          return el.scrollTop >= el.scrollHeight - el.clientHeight - 2;
        });
        await settings.evaluate((el) => {
          el.scrollTop = 0;
        });
      }
      await viewSection(page, 'viewAppearance');
      await checkScale(page);
      await checkGalleryEdge(page);
      const tint = page.locator('#glassTint');
      await tint.press('Home');
      await image('clear');
      assert.equal(await tint.inputValue(), '0');
      await tint.press('End');
      await image('tinted');
      assert.equal(await tint.inputValue(), '100');
      await page.click('#glassTintReset');
      assert.equal(await tint.inputValue(), '50');
      const blur = page.locator('#glassBlur');
      await blur.press('Home');
      assert.equal(await blur.inputValue(), '0');
      await image('sharp');
      await blur.press('End');
      await image('blurred');
      assert.equal(await blur.inputValue(), '100');
      await page.click('#glassBlurReset');
      assert.equal(await blur.inputValue(), '50');
      await page.locator('#glassTheme [data-mode=dark]').click();
      await image('dark');
      assert.equal(await page.locator('html').getAttribute('data-glass-appearance'), 'dark');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.lg-menu-layer:popover-open', { state: 'hidden' });
      await checkReadOnlyMenu(page);
      await page.locator('.card .frame').first().click();
      await page.waitForFunction(() => document.querySelector('#lbImage').naturalWidth === 720);
      await page.waitForSelector('.lg-photo-transfer', { state: 'detached' });
      assert.equal(await page.locator('.lb-page-thumb').count(), 5);
      const first = await page.locator('#lbImage').getAttribute('src');
      await page.keyboard.press('ArrowDown');
      await page.waitForFunction(
        () =>
          document.querySelector('.lb-page-thumb:nth-child(2).active') &&
          document.querySelector('#lbImage').naturalWidth === 720
      );
      assert.notEqual(await page.locator('#lbImage').getAttribute('src'), first);
      await image('viewer');
      await page.locator('#lbClose').click();
      await page.locator('#scopeBar [data-v=novel]').click();
      const book = page.locator('.card[data-pid="21005"] .frame');
      await book.waitFor();
      await book.click();
      await page.waitForSelector('#reader:not(.rd-wait) #rdBody article');
      await page.locator('#rdBookmarks').click();
      assert.equal(await page.locator('#rdToc button').count(), 7);
      assert.equal(await page.locator('#rdMarks .rd-place').count(), 7);
      await image('reader');
      await page.locator('#rdMarks .rd-place').nth(2).click();
      assert.equal(await page.locator('#rdPage').inputValue(), '3');
      await page.keyboard.press('Control+d');
      assert.equal(await page.locator('#rdNoteDialog').isVisible(), false);
      await page.keyboard.press('Escape');
      await page.waitForSelector('#reader', { state: 'hidden' });
      await book.click();
      await page.waitForSelector('#reader:not(.rd-wait) #rdBody article');
      assert.equal(await page.locator('#rdPage').inputValue(), '3');
      await page.keyboard.press('Escape');
      assert.deepEqual(await page.evaluate(() => window.clipboardAttempts), []);
      await page.goto(url + '?overlay=1');
      await ready();
      await page.evaluate(() => document.fonts.ready);
      await checkGridOffsets(page);
      await checkOverlayScroll(page);
      await image('overlay');
      await page.locator('#previewSwap').click();
      await page.waitForURL(/glass=off/);
      await ready();
      assert.equal(await page.locator('[data-liquid-glass]').count(), 0);
      assert.ok(await page.locator('body.overlay-info').count());
      assert.equal(await page.locator('.grid[data-tag-blur]').count(), 0);
      await page.evaluate(mockClipboard);
      await page.locator('.card .frame').first().click({ button: 'right' });
      await page.locator('#ctxMenu').getByText('复制 PID', { exact: true }).click();
      assert.deepEqual(await page.evaluate(() => window.clipboardAttempts), []);
      await page.keyboard.press('Escape');
      await page.locator('#previewSwap').click();
      await page.waitForURL(/glass=on/);
      await ready();
      assert.ok((await page.locator('[data-liquid-glass]').count()) > 5);
      assert.ok(await page.locator('body.overlay-info .grid[data-tag-blur]').count());
      await page.goto(url + '?rest=1&panes=1');
      await ready();
      const timer = page.locator('#gridNotices [role=timer]');
      await timer.waitFor();
      const initialTime = await timer.textContent();
      assert.match(initialTime, /^\d+:\d\d$/);
      await page.waitForFunction(
        (value) => document.querySelector('#gridNotices [role=timer]').textContent !== value,
        initialTime
      );
      await image('rest');
      await page.locator('#pacerSkip').click();
      await page.locator('#gridNotices').waitFor({ state: 'hidden' });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(url + '?overlay=1');
      await ready();
      await image('mobile');
      assert.deepEqual(network, []);
      assert.deepEqual(errors, []);
      console.log(channel, 'offline gallery OK');
    } catch (error) {
      console.log(errors.slice(0, 4), network.slice(0, 4));
      await image('issue').catch((e) => console.warn('Diagnostic screenshot failed:', e.message));
      throw error;
    }
  } finally {
    await browser.close();
  }
}
