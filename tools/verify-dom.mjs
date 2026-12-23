import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';
import assert from 'node:assert/strict';
const { server, url } = await serve();
try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({
      viewport: { width: 1150, height: 820 },
      colorScheme: 'light',
      reducedMotion: 'reduce',
      hasTouch: true,
    });
    p.setDefaultTimeout(4300);
    const errors = [];
    p.on('pageerror', (e) => {
      console.error(e.stack);
      errors.push(e.message);
    });
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 80));
    });
    await p.goto(url + '/test/native.html');
    // The classic script runs synchronously on this fixture. Check the
    // mounted controller, not the named window property of <form id=ui>.
    assert(await p.evaluate(() => typeof window.ui?.get === 'function'), errors.join('\n'));
    const query = (q) => p.locator(q);
    const api = (callback) => p.evaluate(callback);
    const active = query('.lg-menu-layer:popover-open');
    const closed = () => active.waitFor({ state: 'hidden' });
    const data = () => api(() => Array.from(new FormData(document.querySelector('form'))));
    const baseline = await data();
    assert.deepEqual(baseline, [
      ['visible', 'on'],
      ['size', '50'],
      ['qty', '2'],
      ['locale', 'zh'],
      ['many', 'one'],
      ['date', '2024-02-28'],
      ['query', 'hello'],
    ]);
    const selection = await api(() => {
      const toolbar = document.createElement('div');
      toolbar.className = 'lg-toolbar';
      toolbar.innerHTML =
        '<label>数量<input value="demo"></label><span data-lg-selectable>编号</span><span contenteditable>可编辑</span>';
      const paragraph = document.createElement('p');
      paragraph.textContent = '正文';
      const form = document.querySelector('form');
      form.append(toolbar, paragraph);
      const modes = [
        '#caption b',
        'label',
        '.lg-toolbar label',
        '.lg-toolbar input',
        'input[name=query]',
        '[data-lg-selectable]',
        '[contenteditable]',
        'p',
      ].map((s) => getComputedStyle(form.querySelector(s)).userSelect);
      toolbar.remove();
      paragraph.remove();
      return modes;
    });
    assert.deepEqual(selection.slice(0, 3), ['none', 'none', 'none']);
    assert(
      selection.slice(3).every((s) => s !== 'none'),
      JSON.stringify(selection)
    );
    await query('input[name=query]').focus();
    await p.keyboard.press('Control+a');
    assert.deepEqual(
      await query('input[name=query]').evaluate((el) => [el.selectionStart, el.selectionEnd]),
      [0, 5]
    );
    await p.tap('#caption');
    assert(await api(() => original.first === document.querySelector('#caption b')));
    await p.click('#launch');
    await p.keyboard.press('End');
    await p.keyboard.press('Enter');
    await closed();
    assert.equal(await api(() => chooser), 1);
    await p.tap('#noir');
    assert.equal(await active.getAttribute('data-theme'), 'dark');
    await api(() => LiquidGlassJS.setTheme(document.querySelector('.night'), 'light'));
    assert.equal(await active.getAttribute('data-theme'), 'light');
    assert.equal(await api(() => document.activeElement.tagName), 'INPUT');
    await p.keyboard.press('Shift+Tab');
    assert.equal(await api(() => document.activeElement.textContent), '完成');
    await p.keyboard.press('Tab');
    assert.equal(await api(() => document.activeElement.tagName), 'INPUT');
    await p.keyboard.press('Escape');
    await closed();
    await p.tap('#dialog-trigger');
    assert.equal(await api(() => document.querySelector('#dialog').matches(':modal')), true);
    await p.tap('#dialog [data-lg-dismiss]');
    assert.equal(await api(() => document.querySelector('#dialog').returnValue), 'ok');
    await p.tap('[name=visible]');
    await p.locator('[name=size]').fill('120');
    await p.tap('.lg-stepper button:last-child');
    await p.tap('.lg-picker:has([name=locale]) .lg-picker-button');
    await active.getByText('日语').click();
    await closed();
    await p.tap('.lg-picker:has([name=many]) .lg-picker-button');
    await active.getByText('二').click();
    assert.equal(await active.locator('[aria-checked=true]').count(), 2);
    await p.keyboard.press('Escape');
    await closed();
    await p.tap('.lg-calendar-trigger button');
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('Enter');
    await closed();
    await p.fill('[name=query]', 'new');
    assert.deepEqual(await data(), [
      ['size', '120'],
      ['qty', '3'],
      ['locale', 'ja'],
      ['many', 'one'],
      ['many', 'two'],
      ['date', '2024-02-29'],
      ['query', 'new'],
    ]);
    await p.tap('#reset');
    await p.waitForTimeout(60);
    assert.deepEqual(await data(), baseline);
    assert.equal(await p.innerText('.lg-picker:has([name=locale]) .lg-picker-button'), '汉语');
    await p.click('#choice button:first-child');
    await query('#choice button').first().focus();
    await p.keyboard.press('ArrowLeft');
    assert.equal(await query('#choice button').last().getAttribute('aria-pressed'), 'true');
    assert.equal(await query('#choice button').nth(1).getAttribute('aria-pressed'), 'false');
    await api(() => {
      document.querySelector('#dynamic').innerHTML =
        '<button data-lg="button" type="button">添加</button>';
      ui.scan();
      ui.scan();
    });
    const dynamic = query('#dynamic button');
    assert.equal(await dynamic.locator('[data-liquid-glass]').count(), 1);
    await dynamic.evaluate((el) => {
      el.textContent = '恢复';
    });
    await p.waitForTimeout(40);
    assert.equal(await dynamic.locator('[data-glass-content]').textContent(), '恢复');
    assert.equal(await dynamic.locator('[data-liquid-glass]').count(), 1);
    await p.click('#launch');
    await api(() => {
      ui.destroy();
      ui.destroy();
    });
    assert.equal(
      await query(
        '[data-liquid-glass],[data-glass-light],.lg-control,.lg-menu-layer,[data-glass-selector]'
      ).count(),
      0
    );
    assert(
      await api(
        () =>
          original.first === document.querySelector('#caption b') &&
          original.lang === document.querySelector('select') &&
          !original.lang.hidden
      )
    );
    assert.equal(await query('#caption').innerHTML(), '<b>编辑</b>');
    assert.equal(await query('#launch').getAttribute('aria-expanded'), null);
    assert.equal(await query('#menu').getAttribute('role'), null);
    assert.equal(await query('#menu').getAttribute('hidden'), '');
    assert.equal(await query('#choice').getAttribute('class'), 'origin');
    assert.deepEqual(await data(), baseline);
    await api(() => {
      mount();
      ui.destroy();
    });
    assert.equal(
      await api(async () => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:8px;padding:16px;width:234px';
        const items = ['A', 'B', 'C'].map((t) => {
          const el = document.createElement('button');
          el.textContent = t;
          return el;
        });
        row.append(...items.slice(0, 2));
        document.body.append(row);
        const g = new LiquidGlassJS.GlassGroup(row);
        const wait = () => new Promise(requestAnimationFrame);
        row.append(items[2]);
        await wait();
        if (g.items.length !== 3 || row.querySelectorAll('[data-glass-light]').length !== 3)
          return 'insert';
        items[1].remove();
        g.refresh();
        if (g.items.length !== 2 || items[1].hasAttribute('style') || items[1].children.length)
          return 'detach';
        row.replaceChildren(items[1]);
        await wait();
        if (g.items.length !== 1 || row.querySelectorAll('[data-glass-group]').length !== 1)
          return 'replace';
        g.destroy();
        g.destroy();
        const actual = row.innerHTML;
        row.remove();
        return actual;
      }),
      '<button>B</button>'
    );
    assert.equal(
      await query('[data-liquid-glass],[data-glass-light],.lg-control,.lg-menu-layer').count(),
      0
    );
    // Unbreakable identifiers (direct text, nested labels, checked rows)
    // should wrap within the pane. A translucent fill is lost in forced colors.
    await p.setViewportSize({ width: 320, height: 480 });
    await p.goto(url + '/test/blank.html');
    await p.addStyleTag({ url: url + '/dist/liquid-glass.css' });
    await p.addScriptTag({ url: url + '/dist/liquid-glass.global.js' });
    await api(() => {
      document.body.innerHTML =
        '<button type="button" id="trigger" data-lg="menu" aria-controls="files">Files</button>' +
        '<div id="files" hidden><button>Save</button>' +
        '<a href="#detail">CollectionPhoto_20261218103615_p0_fullresolution.avif</a>' +
        '<button role="menuitemcheckbox" aria-checked="true"><span>Unbroken_file_name_202612170006.png</span></button>' +
        '<button lang="de">Benachrichtigungseinstellungen</button></div>';
      window.kit = LiquidGlassJS.enhance(document);
    });
    for (const forcedColors of ['none', 'active']) {
      await p.emulateMedia({ colorScheme: 'dark', forcedColors, reducedMotion: 'reduce' });
      await query('#trigger').focus();
      await p.keyboard.press('Enter');
      await p.waitForFunction(() => document.querySelector('#files').contains(document.activeElement));
      for (let i = 0; i < 4; i++) {
        if (i) await p.keyboard.press('ArrowDown');
        const row = await api(() => {
          const el = document.activeElement;
          const menu = el.parentElement;
          const style = getComputedStyle(el);
          return {
            index: Array.from(menu.children).indexOf(el),
            visible: el.matches(':focus-visible'),
            width: Math.max(el.scrollWidth - el.clientWidth, menu.scrollWidth - menu.clientWidth),
            ring: style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 2,
          };
        });
        assert.equal(row.index, i);
        assert.equal(row.visible, true);
        assert.equal(row.width, 0);
        if (forcedColors === 'active') assert.equal(row.ring, true);
      }
      await p.keyboard.press('Escape');
      await closed();
    }
    await api(() => window.kit.destroy());
    // Keep coverage of the other form helpers separate from the public demos.
    await p.setViewportSize({ width: 1024, height: 800 });
    await p.emulateMedia({ forcedColors: 'none', reducedMotion: 'no-preference' });
    await api(() => {
      document.body.innerHTML = `<main class="lg-ui">
        <select data-lg="wheel" aria-label="滤镜"><option>原图</option><option>暖调</option><option>黑白</option></select>
        <input type="number" data-lg="stepper" aria-label="数量" min="1" max="9" value="3">
        <div data-lg="sidebar" style="height:185px">
          <aside data-lg-side><div class="lg-rows" data-lg="list"><button>相册</button><button>收藏</button></div></aside>
          <section data-lg-main><button data-lg-sidebar-toggle>切换侧边栏</button><output></output></section>
        </div>
        <input data-lg="tokens" type="search" aria-label="筛选标签">
        <div data-lg="segment" aria-label="内容类型"><button aria-controls="pane-a">照片</button><button aria-controls="pane-b">文稿</button></div>
        <div id="pane-a">照片</div><div id="pane-b" hidden>文稿</div>
      </main>`;
      window.kit = LiquidGlassJS.enhance(document, { sidebar: { open: true } });
      kit.get(document.querySelector('input[type=search]')).setTokens(['风景']);
      document.querySelector('[data-lg=list]').addEventListener('glassselect', (e) => {
        document.querySelector('output').textContent = e.detail.item.textContent;
      });
    });
    const wheel = query('.lg-wheel-roll');
    await wheel.press('ArrowDown');
    await p.waitForFunction(() => document.querySelector('select').value === '暖调');
    await wheel.press('End');
    await p.waitForFunction(() => document.querySelector('select').value === '黑白');
    await query('.lg-stepper button').last().click();
    assert.equal(await query('input[type=number]').inputValue(), '4');
    const reveal = query('[data-lg-sidebar-toggle]');
    assert.equal(await reveal.getAttribute('aria-expanded'), 'true');
    await query('.lg-rows button').nth(1).click();
    assert.equal(await query('output').textContent(), '收藏');
    await p.keyboard.press('Escape');
    assert.equal(await reveal.getAttribute('aria-expanded'), 'false');
    await reveal.click();
    assert.equal(await reveal.getAttribute('aria-expanded'), 'true');
    const tokens = query('input[type=search]');
    await tokens.fill('夏天');
    await tokens.press('Enter');
    assert.equal(await query('.lg-token').count(), 2);
    await tokens.press('Backspace');
    assert.equal(await query('.lg-token').count(), 1);
    await query('[aria-controls=pane-b]').click();
    assert(await p.isVisible('#pane-b'));
    assert(!(await p.isVisible('#pane-a')));
    await api(() => window.kit.destroy());
    // A small scroll must not rewrite the full list. Count affected options
    // instead of asserting a wall-clock threshold on shared test machines.
    const step = await api(() => {
      document.body.innerHTML =
        '<form class="lg-ui"><select data-lg="wheel" name="month"></select></form>';
      const select = document.querySelector('select');
      const options = Array.from({ length: 1000 }, (_, i) => new Option(i, i, i === 500, i === 500));
      options[2].hidden = true;
      options[501].disabled = true;
      select.append(...options);
      window.kit = LiquidGlassJS.enhance(document, { wheel: { rowHeight: 40 } });
      const list = document.querySelector('.lg-wheel-roll');
      const observer = new MutationObserver(() => {});
      observer.observe(list, {
        attributes: true,
        subtree: true,
        attributeFilter: ['aria-selected', 'style'],
      });
      select.selectedIndex = 502;
      kit.get(select).refresh();
      const touched = new Set(observer.takeRecords().map((record) => record.target));
      observer.disconnect();
      return { touched: touched.size, first: list.firstElementChild.style.transform };
    });
    assert(step.touched > 0 && step.touched <= 8, JSON.stringify(step));
    assert(step.first.includes('rotateX(60deg)'), JSON.stringify(step));
    const selectedRow = () =>
      wheel.evaluate((list) => {
        const rows = list.querySelectorAll('[aria-selected=true]');
        return [
          rows.length,
          rows[0]?.id === list.getAttribute('aria-activedescendant'),
          Number(rows[0]?.dataset.index),
          Math.round(list.scrollTop / 40),
          new FormData(document.querySelector('form')).get('month'),
        ];
      });
    assert.deepEqual(await selectedRow(), [1, true, 502, 501, '502']);
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await p.waitForFunction(
      () => document.querySelector('.lg-wheel-roll').firstElementChild.style.transform === 'none'
    );
    await wheel.press('ArrowUp');
    assert.deepEqual(await selectedRow(), [1, true, 500, 499, '500']);
    await wheel.press('End');
    assert.deepEqual(await selectedRow(), [1, true, 999, 998, '999']);
    await api(() => document.querySelector('form').reset());
    await p.waitForFunction(() => document.querySelector('[data-index="500"][aria-selected=true]'));
    assert.deepEqual(await selectedRow(), [1, true, 500, 499, '500']);
    await api(() => {
      document.querySelector('select').options[2].hidden = false;
    });
    assert.deepEqual(await selectedRow(), [1, true, 500, 500, '500']);
    await api(() => {
      const select = document.querySelector('select');
      select.selectedIndex = -1;
      kit.get(select).refresh();
    });
    assert.equal(await wheel.getAttribute('aria-activedescendant'), null);
    assert.equal(await wheel.locator('[aria-selected=true]').count(), 0);
    await api(() => window.kit.destroy());
    assert.deepEqual(errors, []);
    console.log(
      key,
      'DOM, forms, portals, labels, touch, RTL, forced colors, reduced motion, teardown OK'
    );
    await p.close();
  });
} finally {
  server.close();
}
