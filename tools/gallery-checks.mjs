import assert from 'node:assert/strict';

// A thumbnail can load before the startup dialog releases keyboard focus
// and pointer input. The app removes the dialog even if prewarming fails.
export async function waitForStartup(page) {
  await page.locator('#glassStartup').waitFor({ state: 'detached', timeout: 5500 });
}

// The original gallery shows all settings at once. Newer versions
// keep the same controls mounted behind a segmented section selector.
export async function viewSection(page, pane) {
  const tabs = page.locator('#viewSections');
  if (!(await tabs.count())) return;
  const target = page.locator('#' + pane);
  if (!(await target.isVisible())) await tabs.locator('[aria-controls=' + pane + ']').click();
  await target.waitFor();
}

// Measure what Chromium paints. A superellipse extends farther along the
// axes than a circle with the same diagonal inset. Comparing borderRadius
// values alone would miss ordinary round corners on the inner thumbnail.
export async function checkPanelCorner(page, panel, child, corner, artwork = false) {
  const data = await page
    .locator(child)
    .first()
    .evaluate(
      (node, { panel, corner }) => {
        const host = document.querySelector(panel);
        const outer = getComputedStyle(host);
        const inner = getComputedStyle(node);
        const a = host.getBoundingClientRect();
        const b = node.getBoundingClientRect();
        const side = (corner[0] === 't' ? 'Top' : 'Bottom') + (corner[1] === 'l' ? 'Left' : 'Right');
        const shape = (s) =>
          Number(s['corner' + side + 'Shape']?.match(/superellipse\(([\d.]+)\)/)?.[1] ?? 1);
        const nominal = (el, rect) => {
          const span = Math.min(
            rect.width / 2,
            rect.height / 2,
            parseFloat(el['border' + side + 'Radius'])
          );
          return (span * (1 - 2 ** (-1 / 2 ** shape(el)))) / (1 - Math.SQRT1_2);
        };
        return {
          x: corner.endsWith('l') ? b.left - a.left : a.right - b.right,
          y: corner.startsWith('t') ? b.top - a.top : a.bottom - b.bottom,
          outer: nominal(outer, a),
          inner: nominal(inner, b),
          shapes: [shape(outer), shape(inner)],
          radius: parseFloat(outer.getPropertyValue('--pv-panel-radius')),
        };
      },
      { panel, corner }
    );
  const reason = panel + ' / ' + child + ' ' + corner + ' ' + JSON.stringify(data);
  assert.ok(Math.abs(data.outer - data.radius) < 0.1, reason);
  if (artwork) assert.ok(data.shapes[0] > 1 && data.shapes[0] === data.shapes[1], reason);
  for (const inset of [data.x, data.y])
    assert.ok(inset > 0 && Math.abs(data.outer - data.inner - inset) <= 1, reason);
}

// Check the registered control and independent reflection against the
// host box. Only the two main sidebars can omit the displacement field.
export async function checkGlassPanel(page, selector) {
  const host = page.locator(selector);
  await host.waitFor();
  const r = await host.evaluate((node) => {
    const lib = window.LiquidGlassJS;
    const css = getComputedStyle(node);
    const box = node.getBoundingClientRect();
    const layer = [...node.parentElement.querySelectorAll(':scope > .lg-panel-optics')].find((el) =>
      css.anchorName.split(', ').includes(el.style.positionAnchor)
    );
    const rim = layer?.getBoundingClientRect();
    return {
      x: box.x,
      y: box.y,
      right: box.right,
      bottom: box.bottom,
      width: box.width,
      height: box.height,
      radius: parseFloat(css.borderTopLeftRadius),
      panel: lib.controlFor(node) instanceof lib.GlassPanel,
      reflection: layer && [layer.hidden, rim.x, rim.y, rim.width, rim.height],
      opticsChildren: layer?.childElementCount,
      hasMask: layer?.style.getPropertyValue('--lg-panel-mask').startsWith('url('),
      aligned: !!rim && ['x', 'y', 'height', 'width'].every((k) => Math.abs(box[k] - rim[k]) <= 1),
      gap: Math.min(box.left, box.top, innerWidth - box.right, innerHeight - box.bottom),
      overflow: node.scrollWidth - node.clientWidth,
      lens: css.backdropFilter,
      contrast: matchMedia('(prefers-contrast: more), (forced-colors: active)').matches,
    };
  });
  assert.ok(r.panel, 'Missing GlassPanel on ' + selector);
  assert.ok(r.gap >= 5 && r.radius >= 22 && r.overflow <= 1, selector + ' ' + JSON.stringify(r));
  assert.ok(r.aligned, 'Reflection detached from ' + selector + ' ' + JSON.stringify(r));
  if (selector === '#sideLeft' || selector === '#sideRight') {
    assert.equal(r.opticsChildren, 0, selector + ' retained SVG or sampling probe');
    assert.ok(r.hasMask, selector + ' missing rim mask');
    if (r.contrast || page.viewportSize().width > 970) assert.equal(r.lens, 'none', selector);
    else assert.match(r.lens, /^blur\([^)]+\) saturate\([^)]+\)$/, selector);
  } else if (r.contrast) assert.equal(r.lens, 'none');
  else assert.match(r.lens, /url\(.*liquid-optics/, selector);
  return r;
}

export async function checkSuggestions(page, id) {
  await page.waitForFunction((id) => {
    const node = document.getElementById(id);
    return node.offsetWidth && getComputedStyle(node).backdropFilter.includes('liquid-optics');
  }, id);
  // A reopened panel retains the previous filter URL. Its sibling reflection
  // is restored during ResizeObserver delivery, after rAF and before paint.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  );
  await checkGlassPanel(page, '#' + id);
  const state = await page.evaluate(() => ({
    focus: document.activeElement?.id,
    visible: [...document.querySelectorAll('.search-suggest:not([hidden])')].map((n) => n.id),
  }));
  assert.equal(state.focus, id === 'filterSuggest' ? 'defaultFilter' : 'search');
  assert.deepEqual(state.visible, [id]);
}

// Observe the true element, even when the panel is in Chromium's top layer.
export const watchMenus = (page) =>
  page.evaluate(() => {
    window.menuFrames = {};
    const observer = new MutationObserver(() => {
      const layer = document.querySelector(
        '.lg-menu-layer:popover-open:is([data-state="opening"],[data-state="closing"])'
      );
      if (!layer) return;
      const viewport = layer.querySelector('.lg-morph-viewport');
      const panel = viewport?.querySelector(':scope > .lg-menu');
      const name = layer.closest('.lg-picker') ? 'picker' : panel?.id;
      if (!panel?.style.transform || !name) return;
      const key = name + '-' + layer.dataset.state;
      const series = (window.menuFrames[key] ??= []);
      const w = parseFloat(viewport.parentElement.style.width);
      const frame = viewport.parentElement;
      const top = new DOMMatrix(frame.style.transform).m42;
      const bottom = top + parseFloat(frame.style.height);
      if (series.at(-1)?.[0] !== w || series.at(-1)?.[2] !== top)
        series.push([w, new DOMMatrix(panel.style.transform).a, top, bottom, innerHeight]);
    });
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'data-state'],
    });
  });

export async function checkMenus(page) {
  const frames = await page.evaluate(() => window.menuFrames);
  for (const panel of ['viewPopover', 'accountPop', 'picker']) {
    for (const phase of ['opening', 'closing']) {
      const name = panel + '-' + phase;
      const samples = frames[name] || [];
      const w = samples.map((f) => f[0]);
      assert(
        samples.length > 1 && Math.max(...w) - Math.min(...w) > 20,
        name + ' frame size did not change ' + JSON.stringify(Object.keys(frames))
      );
      assert(
        samples.every((f) => Math.abs(f[1] - 1) < 1e-5),
        name + ' zoomed the text'
      );
      if (name === 'viewPopover-opening' && samples.some(([, , t, b, h]) => b - t >= h - 20 - 0.1)) {
        for (const [i, [width, , top, bottom, h]] of samples.entries()) {
          // A subsequent open begins with a new, button-sized frame.
          if (i === 0 || width < 110) continue;
          const prev = samples[i - 1];
          assert(
            top >= 9.95 && bottom <= h - 9.95 && top <= prev[2] + 0.05 && bottom >= prev[3] - 0.05,
            'vertical rebound in full-height view menu ' + JSON.stringify(samples.slice(i - 1, i + 1))
          );
        }
      }
    }
  }
}

export async function checkToolbar(page) {
  const layout = await page.evaluate(() => {
    const toolbar = document.querySelector('.toolbar');
    const items = [
      '#btnLeft',
      '.sc-btn',
      '.sc-follow',
      '#btnAccount',
      '#btnRight',
      '#filterPill',
      '.search-box .lg-search',
      '.lg-picker-button',
      '#btnView',
      '#btnConfig',
    ];
    const rects = items.map((s) => toolbar.querySelector(s).getBoundingClientRect());
    const labels = ['.sc-btn', '.sc-follow', '.lg-picker-button', '#btnConfig'].map((s) => {
      const el = toolbar.querySelector(s);
      const c = getComputedStyle(el);
      return [parseFloat(c.fontSize), parseFloat(c.paddingLeft), parseFloat(c.paddingRight)];
    });
    return {
      heights: rects.map((b) => b.height),
      y: rects.map((b) => b.y + b.height / 2),
      labels,
      join: toolbar.querySelectorAll('[data-lg-joined]').length,
    };
  });
  assert.equal(layout.join, 0);
  assert(
    layout.heights.every((v) => Math.abs(v - 60) < 0.1),
    JSON.stringify(layout)
  );
  assert(layout.y[5] - layout.y[0] > 70);
  for (const line of [layout.y.slice(0, 5), layout.y.slice(5)])
    assert(Math.max(...line) - Math.min(...line) < 1, JSON.stringify(layout));
  for (const [size, a, b] of layout.labels)
    assert(size > 17 && Math.min(a, b) > size, JSON.stringify(layout));
  // Use real, independently mounted buttons as the material reference.
  // Include the normally hidden shuffle action once it has a layout box.
  const optics = await page.evaluate(async () => {
    const { glassFor, buttonMaterial } = LiquidGlassJS;
    const t = document.querySelector('.toolbar');
    const get = (el) => el.getBoundingClientRect();
    const labels = ['#accountName', '#queueState', '#counter'].map((s) => document.querySelector(s));
    const saved = labels.map((el) => el.textContent);
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const shuffle = t.querySelector('#btnReshuffle');
    const hidden = shuffle.hidden;
    // A resting button over a docked sidebar can suspend sampling.
    // Compare the actual live lenses while the toolbar has focus.
    const focus = t.querySelector('#btnLeft');
    focus.focus({ preventScroll: true });
    shuffle.hidden = false;
    await frame();
    const planes = [...t.querySelectorAll('[data-liquid-glass]')].filter(
      (el) => !el.closest('#filterBox[hidden]')
    );
    const controls = planes.map((root) => {
      const el = root.parentElement,
        g = glassFor(el);
      const pane = getComputedStyle(g.backdrop.pane);
      return {
        id: el.id || el.className,
        conforms:
          el.matches('.lg-button,.lg-search,.lg-picker-button,.lg-tool') &&
          Object.entries(buttonMaterial).every(([k, v]) => v === g.options[k]) &&
          g.state.lens === 'svg' &&
          g.options.interactive &&
          !!g.maps.mask,
        style: [
          pane.backdropFilter.split('url(')[0],
          getComputedStyle(g.rim).opacity,
          getComputedStyle(g.rim).display,
          getComputedStyle(g.tint).boxShadow,
          getComputedStyle(root).boxShadow,
          g.dark,
        ].join('|'),
      };
    });
    shuffle.hidden = hidden;
    focus.blur();
    const texts = ['一位使用超长昵称的色廊用户_AAAAAAAAAAAAAAAAAAAAAAAAAA', '队列 999+', '8749 / 19781'];
    labels.forEach((el, i) => (el.textContent = texts[i]));
    const sameLine = ['#btnLeft', '#scopeBar', '#btnAccount', '#reload', '#btnRight'].map((s) =>
      get(t.querySelector(s))
    );
    const meta = ['#btnAccount', '#queueState', '#counter', '#reload'].map((s) =>
      get(t.querySelector(s))
    );
    const gaps = [
      meta[1].left - meta[0].right,
      meta[2].left - meta[0].right,
      meta[3].left - meta[1].right,
      meta[3].left - meta[2].right,
      meta[0].left - sameLine[1].right,
    ];
    const rows = sameLine.map((r) => r.y + r.height / 2);
    labels.forEach((el, i) => (el.textContent = saved[i]));
    await frame();
    return { controls, gaps, rows };
  });
  // Five independent filters now share two lenses. Keep checking the
  // original number of actions and ensure there is no nested glass.
  const shared = await page
    .locator('#scopeBar .sc-group')
    .evaluateAll((groups) =>
      groups.map((g) => [
        g.querySelectorAll('button[aria-pressed]').length,
        g.querySelectorAll('[data-liquid-glass]').length,
        g.querySelectorAll(':scope > [data-liquid-glass]').length,
      ])
    );
  assert.deepEqual(shared, [
    [2, 1, 1],
    [3, 1, 1],
  ]);
  assert(optics.controls.length + 3 >= 16);
  assert(
    optics.controls.every((c) => c.conforms && c.style === optics.controls[0].style),
    JSON.stringify(optics.controls)
  );
  assert(
    Math.max(...optics.rows) - Math.min(...optics.rows) < 1 && Math.min(...optics.gaps) > 9,
    JSON.stringify({ rows: optics.rows, gaps: optics.gaps })
  );
  const v = page.locator('#btnView');
  const box = await v.boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForFunction(() =>
    document.querySelector('#btnView[data-lg-lifted=held][data-lg-joined]')
  );
  await page.waitForTimeout(160);
  const hold = await v.evaluate(async (el) => {
    const toolbar = el.closest('.toolbar'),
      n = toolbar.querySelector('#btnConfig');
    const getFace = (node) => node.querySelector(':scope > [data-liquid-glass]').getBoundingClientRect();
    const a = getFace(el),
      b = getFace(n);
    const fx = (a.right + b.left) / 2,
      fy = a.top + a.height / 2;
    const surface = [
      ...toolbar.querySelectorAll(':scope > [data-glass-connections] [data-glass-fusion]'),
    ].find((s) => {
      const box = s.getBoundingClientRect();
      return box.x <= fx && box.right >= fx && box.y < fy && box.bottom > fy;
    });
    const box = surface.getBoundingClientRect();
    const pane = surface.querySelector('svg+span');
    const image = new Image();
    image.src = getComputedStyle(pane).maskImage.slice(5, -2);
    await image.decode();
    const c = document.createElement('canvas');
    c.width = image.width;
    c.height = image.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const cover = ctx.getImageData(
      ((fx - box.x) * c.width) / box.width,
      ((fy - box.y) * c.height) / box.height,
      1,
      1
    ).data[3];
    return {
      cover,
      active: +getComputedStyle(el).zIndex,
      neighbour: +getComputedStyle(n).zIndex,
      linked: toolbar.querySelectorAll('[data-lg-joined]').length,
      width: box.width,
      live: getComputedStyle(pane).backdropFilter.includes('url('),
      area: el.getBoundingClientRect().width,
      face: a.width,
    };
  });
  assert(hold.cover > 220 && hold.active > hold.neighbour && hold.live, JSON.stringify(hold));
  assert(hold.linked >= 2 && hold.linked <= 3 && hold.width < 530, JSON.stringify(hold));
  assert(hold.face > hold.area + 18 && hold.area === 60);
  // Pull away without activating the gallery operation.
  await page.mouse.move(x - 140, y + 62, { steps: 9 });
  assert(
    await v.evaluate(
      (e) =>
        +getComputedStyle(e).zIndex > +getComputedStyle(document.querySelector('.search-box')).zIndex
    )
  );
  await page.mouse.up();
  await page.waitForFunction(() => !document.querySelector('.toolbar [data-lg-lifted]'));
  assert.equal(
    await page
      .locator('.toolbar [data-lg-joined],.toolbar [data-glass-fusion],.lg-menu-layer:popover-open')
      .count(),
    0
  );
  assert.equal(await v.evaluate((el) => getComputedStyle(el).zIndex), '0');
}

export async function checkScope(page) {
  const btn = page.locator('#scopeBar [data-v=private]');
  const live = await btn.elementHandle();
  await btn.evaluate((action) => {
    const el = action.closest('.sc-group');
    const root = el.querySelector(':scope > [data-liquid-glass]');
    window.scopeFrames = [];
    const src = window.scopeFrames;
    const observe = new MutationObserver(() => {
      const phase = el.dataset.lgLifted;
      if (phase)
        src.push([
          phase,
          new DOMMatrix(root.style.transform || undefined).a,
          getComputedStyle(root).visibility,
        ]);
      else observe.disconnect();
    });
    observe.observe(el, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-lg-lifted', 'style'],
    });
  });
  const { x, y, width, height } = await btn.boundingBox();
  await page.mouse.move(x + width * 0.5, y + height * 0.5);
  await page.mouse.down();
  await page.waitForTimeout(168);
  assert(
    await btn.evaluate((action) => {
      const group = action.closest('.sc-group');
      const surface = group.querySelector(':scope > [data-liquid-glass]');
      const foreground = group.querySelector(':scope > [data-glass-content]');
      return surface.style.transform && surface.style.transform === foreground.style.transform;
    })
  );
  await page.mouse.up();
  await page.waitForFunction(() => !document.querySelector('#scopeBar [data-lg-lifted]'));
  assert(await live.evaluate((el) => el === document.querySelector('#scopeBar [data-v=private]')));
  await live.dispose();
  const frames = await page.evaluate(() => window.scopeFrames);
  const poses = frames.filter((f) => f[0] === 'return');
  assert(
    poses.some((f) => f[1] > 1.05) && poses.every((f) => f[2] === 'visible'),
    JSON.stringify(poses.slice(0, 6))
  );
  assert(poses.some((f) => f[1] < 1.025));
}

export async function checkScale(page) {
  const slider = page.locator('#glassScale');
  const read = () =>
    page.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const bars = [
        '#btnLeft',
        '.sc-follow',
        '.sc-save',
        '#btnAccount',
        '#reload',
        '#btnRight',
        '#filterPill',
        '.toolbar .search-box .lg-search',
        '.toolbar .lg-picker-button',
        '#btnView',
        '#btnConfig',
      ].map(box);
      const el = document.querySelector('#viewPopover'),
        card = box('.card'),
        input = box('#glassScale');
      return {
        size: bars.map((b) => b.height),
        gap: Math.min(...bars.slice(1).map((b, i) => (i === 5 ? Infinity : b.left - bars[i].right))),
        grid: [card.width, card.height, document.querySelector('#optWidth').value],
        menu: [el.clientWidth, el.scrollWidth, el.closest('.lg-menu-layer').dataset.state],
        center: input.y + input.height / 2,
        scaled: document.querySelector('#glassScaleValue').textContent,
        storage: localStorage.getItem('perview.liquid-glass.scale.v1'),
      };
    });
  const settled = async (size) => {
    await page.waitForFunction((h) => document.querySelector('#btnLeft').offsetHeight === h, size);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const pose = await read();
    assert(
      pose.size.every((h) => Math.abs(h - size) < 0.15),
      JSON.stringify(pose)
    );
    assert(pose.gap >= 6, JSON.stringify(pose));
    assert.equal(pose.menu[0], pose.menu[1]);
    assert.equal(pose.menu[2], 'open');
    return pose;
  };
  await slider.scrollIntoViewIfNeeded();
  const origin = await settled(60);
  assert.equal(origin.scaled, '137.5%');
  const b = await slider.boundingBox();
  const y = b.y + b.height / 2;
  await page.mouse.move(b.x + b.width * 0.72, y);
  await page.mouse.down();
  await page.mouse.move(b.x + 24.75, y, { steps: 6 });
  const active = await settled(44);
  assert(Math.abs(active.center - origin.center) < 1);
  assert.equal(active.storage, origin.storage);
  assert.equal(active.scaled, '100%');
  await page.mouse.up();
  assert.equal((await read()).storage, '100');
  await slider.press('End');
  const large = await settled(66);
  assert.equal(large.storage, '150');
  assert.equal(large.scaled, '150%');
  for (const pose of [active, large]) assert.deepEqual(pose.grid, origin.grid);
  await slider.press('ArrowLeft');
  assert.equal((await read()).storage, '147.5');
  await page.locator('#glassScaleReset').click();
  const restored = await settled(60);
  assert.equal(restored.storage, '137.5');
  assert.deepEqual(restored.grid, origin.grid);
}

export async function checkGalleryEdge(page) {
  await viewSection(page, 'viewEdge');
  const veil = page.locator('.toolbar > .lg-scroll-edge');
  const initial = await page.locator('#glassBlur').inputValue();
  const radius = page.locator('#glassEdgeBlur');
  const darkness = page.locator('#glassEdgeDim');
  assert.equal(await page.locator('#glassEdge').count(), 0);
  async function check(blur, dim) {
    const result = await veil.evaluate((el) => {
      const css = getComputedStyle(el);
      return [
        parseFloat(css.getPropertyValue('--lg-edge-blur')),
        Number(css.getPropertyValue('--lg-edge-dim')),
        el.childElementCount,
      ];
    });
    assert.deepEqual(result, [blur, dim / 100, blur ? 3 : 0]);
    assert.equal(await page.locator('#glassBlur').inputValue(), initial);
    assert.equal(await page.textContent('#glassEdgeBlurValue'), blur + ' px');
    assert.equal(await page.textContent('#glassEdgeDimValue'), dim + '%');
  }
  await check(4, 40);
  await radius.press('End');
  await darkness.press('End');
  await check(48, 100);
  await radius.press('Home');
  await check(0, 100);
  await darkness.press('Home');
  await check(0, 0);
  await radius.press('ArrowRight');
  await check(1, 0);
  await page.click('#glassEdgeBlurReset');
  await page.click('#glassEdgeDimReset');
  await check(4, 40);
  await viewSection(page, 'viewAppearance');
}

export async function checkBlur(page) {
  const slider = page.locator('#glassBlur');
  const read = () =>
    page.evaluate(() => {
      const by = (s) => document.querySelector(s);
      const blur = (s) =>
        Number(getComputedStyle(by(s)).backdropFilter.match(/blur\(([.\d]+)px\)/)?.[1] || 0);
      const menu = '#viewPopover';
      const layer = by(menu).closest('.lg-menu-layer');
      const prefix = '.lg-menu-layer:has(#viewPopover) ';
      return {
        value: +by('#glassBlur').value,
        stored: localStorage.getItem('perview.liquid-glass.blur.v1'),
        tint: +by('#glassTint').value,
        color: getComputedStyle(by('.toolbar .lg-picker-button > [data-liquid-glass]')).backgroundColor,
        blur: [
          // This group stays live over the grid even when a docked side
          // panel lets the outer settings button suspend its backdrop.
          '.toolbar #scopeBar .sc-group [data-glass-pane]',
          '.glass-tint-sample [data-glass-pane]',
          prefix + '.lg-morph-base > span',
          prefix + '.lg-morph-frost',
        ].map(blur),
        edge: getComputedStyle(by('.toolbar > .lg-scroll-edge')).backdropFilter,
        background: getComputedStyle(by('#glassTheme [data-glass-inset]')).backgroundColor,
        text: [...by('#glassTheme').querySelectorAll('button')].map((b) => getComputedStyle(b).color),
        open: layer.matches(':popover-open'),
        photos: getComputedStyle(by('.card img')).filter,
      };
    });
  await slider.scrollIntoViewIfNeeded();
  const initial = await read();
  assert(initial.open && initial.stored === null && initial.value === 50 && initial.tint === 51);
  assert.deepEqual(initial.blur, [2, 2, 2.25, 13]);
  for (const color of [initial.background, ...initial.text]) {
    const [r, g, b] = color.match(/\d+/g).map(Number);
    assert(Math.max(r, g, b) - Math.min(r, g, b) <= 3, color);
  }
  const b = await slider.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.82, b.y + b.height / 2, { steps: 5 });
  const active = await read();
  assert(active.value > 70 && active.stored === null && active.blur[0] > initial.blur[0] * 1.2);
  await page.mouse.up();
  assert.equal((await read()).stored, String(active.value));
  await slider.press('Home');
  const zero = await read();
  await slider.press('End');
  const max = await read();
  assert.deepEqual(zero.blur, [0, 0, 0, 0]);
  assert.deepEqual(max.blur, [4, 4, 4.5, 26]);
  for (const pose of [active, zero, max]) {
    assert.equal(pose.tint, 51);
    assert.equal(pose.color, initial.color);
    assert.equal(pose.photos, initial.photos);
    assert.equal(pose.edge, 'none');
    assert(pose.open);
  }
  await page.locator('#glassBlurReset').click();
  assert.deepEqual((await read()).blur, initial.blur);
  await slider.press('ArrowLeft');
  assert.equal((await read()).stored, '49');
}

// Compare sparse lookups with a full prefix sum after out-of-order loads,
// an estimate change, growth and contraction of the reported record count.
export async function checkGridOffsets(page) {
  const ok = await page.evaluate(() => {
    let index;
    const known = new Map();
    for (const count of [159, 65537, 314, 1]) {
      index = createGridHeights(count, index);
      for (const row of known.keys()) if (row >= count) known.delete(row);
      for (const row of [count - 1, 0, 9, 158, 31, 52, 19, 342, 3, 1]) {
        if (row >= count || known.has(row)) continue;
        const height = 137 + ((row * 13) % 240);
        index.measure(row, height);
        known.set(row, height);
      }
      for (const estimate of [192, 257.125]) {
        const top = (i) => index.offset(i, estimate, 12);
        let sum = 0;
        for (let i = 0; i < count; i++) {
          if (Math.abs(top(i) - sum) > 0.001) return { count, i, sum, actual: top(i) };
          if (i % 89 === 0 || known.has(i)) {
            if (
              findSlot(count, top, sum) !== i ||
              findSlot(count, top, sum - 0.25) !== Math.max(0, i - 1)
            )
              return { count, i, sum };
          }
          sum += (known.get(i) ?? estimate) + 12;
        }
        if (Math.abs(top(count) - sum) > 0.001 || findSlot(count, top, sum) !== count - 1)
          return { count, sum };
      }
    }
    return true;
  });
  assert.equal(ok, true, JSON.stringify(ok));
}

// Exercise real gallery settings as well as the per-row filter while the
// virtual list is away from its origin. The same image must survive reflow.
export async function checkOverlayScroll(page) {
  const grid = page.locator('.grid-wrap');
  const scroll = async (top) => {
    await grid.evaluate(async (el, y) => {
      el.scrollTop = y;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }, top);
    await page.waitForFunction(
      () => !document.querySelector('.grid-wrap').classList.contains('is-scrolling')
    );
  };
  await page.mouse.move(2, 2);
  await scroll(1650);
  await page.waitForFunction(() => {
    const row = document.querySelector('.grid[data-tag-blur] .grid-row .card-tag')?.closest('.grid-row');
    return row && getComputedStyle(row, '::before').maskImage.includes('data:image/svg+xml');
  });
  const read = () =>
    grid.evaluate((wrap) => {
      const top = document.querySelector('.toolbar').getBoundingClientRect().bottom;
      const rows = [...wrap.querySelectorAll('.grid-row')].sort(
        (a, b) => +a.dataset.row - +b.dataset.row
      );
      const boxes = rows.map((row) => row.getBoundingClientRect());
      const first = boxes.findIndex((rect) => rect.bottom > top);
      const row = rows[first];
      const masks = getComputedStyle(row, '::before');
      return {
        index: row.dataset.row,
        y: boxes[first].top - top,
        height: wrap.scrollHeight,
        gaps: boxes.slice(1).map((box, i) => box.top - boxes[i].bottom),
        tagCount: row.querySelectorAll('.card-tag').length,
        rectCount: (decodeURIComponent(masks.maskImage).match(/<rect /g) ?? []).length,
        blur: masks.backdropFilter,
        ink: getComputedStyle(row.querySelector('.card-tag')).backdropFilter,
      };
    });
  const start = await read();
  assert.equal(start.blur, 'blur(3px)');
  assert.equal(start.ink, 'none');
  assert.ok(start.tagCount > 1 && start.rectCount === start.tagCount, JSON.stringify(start));
  const active = page.locator('.grid-row[data-row="' + start.index + '"] .card img').first();
  const img = await active.elementHandle();
  await page.locator('#btnView').click();
  await page.waitForSelector('.lg-menu-layer[data-state=open]');
  await viewSection(page, 'viewCards');
  const change = page.locator('#viewPopover .switch:has(#optOverlayInfo) .lg-switch');
  for (const overlay of [false, true]) {
    await change.click();
    await page.waitForFunction((on) => document.body.classList.contains('overlay-info') === on, overlay);
    await page.waitForTimeout(340);
    const next = await read();
    assert.equal(next.index, start.index);
    assert.ok(Math.abs(next.y - start.y) <= 1, JSON.stringify(next));
    assert.ok(
      next.gaps.every((gap) => Math.abs(gap - 12) <= 1),
      JSON.stringify(next)
    );
    assert.ok(overlay ? next.height === start.height : next.height > start.height);
    assert.equal(await active.evaluate((el, old) => el === old, img), true);
  }
  await img.dispose();
  await page.keyboard.press('Escape');
  await page.waitForSelector('.lg-menu-layer:popover-open', { state: 'hidden' });

  const card = page.locator('.grid-row[data-row="' + (+start.index + 1) + '"] .card').first();
  await card.hover();
  await page.waitForFunction(() => {
    const hovered = document.querySelector('.grid .card:hover');
    if (!hovered || getComputedStyle(hovered.querySelector('.card-tag')).backdropFilter !== 'blur(3px)')
      return false;
    // Neighbours use either the shared strip or their own individual filters,
    // but the raised card must never receive both layers of blur.
    const row = hovered.closest('.grid-row');
    const strip = getComputedStyle(row, '::before');
    const shared = strip.display !== 'none';
    if (
      shared &&
      (!(Number(getComputedStyle(hovered).zIndex) > Number(strip.zIndex)) ||
        strip.maskImage === 'none' ||
        strip.backdropFilter !== 'blur(3px)')
    )
      return false;
    const neighbours = [...row.querySelectorAll('.card:not(:hover) .card-tag')];
    return (
      neighbours.length > 0 &&
      neighbours.every((tag) => getComputedStyle(tag).backdropFilter === (shared ? 'none' : 'blur(3px)'))
    );
  });
  await page.mouse.move(2, 2);
  await page.waitForFunction(() => !document.querySelector('[data-card-lift]'));
  await scroll(2750);
  await scroll(1650);
  const restored = await read();
  assert.equal(restored.blur, 'blur(3px)');
  assert.equal(restored.ink, 'none');
  assert.equal(restored.rectCount, restored.tagCount);
  await scroll(0);
}

// The grid passes behind the toolbar. Only the visible straight segment
// of its edge should participate in scrollbar hit testing and dragging.
export async function checkGridTrack(page) {
  const bar = await page.evaluate(() => {
    const grid = document.querySelector('.grid-wrap');
    const r = grid.getBoundingClientRect();
    const end = document.querySelector('.toolbar').getBoundingClientRect().bottom;
    const track = [...document.querySelectorAll('.edge-scroll.es-right.es-on')].find(
      (b) =>
        Math.abs(b.getBoundingClientRect().right - r.right + 3) < 1 && b.offsetHeight > r.height * 0.4
    );
    if (!track) return null;
    const b = track.getBoundingClientRect(),
      thumb = track.firstElementChild.getBoundingClientRect();
    return {
      top: b.top,
      bottom: b.bottom,
      x: b.x + b.width / 2,
      grab: thumb.y + thumb.height / 2,
      header: end,
      corner: r.bottom - parseFloat(getComputedStyle(grid).borderBottomRightRadius),
    };
  });
  assert(bar && bar.top >= bar.header - 0.55 && bar.bottom <= bar.corner + 1, JSON.stringify(bar));
  await page.mouse.move(bar.x, bar.grab);
  await page.mouse.down();
  await page.mouse.move(bar.x, bar.bottom + 8, { steps: 4 });
  await page.mouse.up();
  await page.waitForFunction(() => {
    const e = document.querySelector('.grid-wrap');
    return e.scrollHeight - e.clientHeight - e.scrollTop < 2;
  });
}

// Drag through real text runs. A CSS-only check would miss the trailing
// click that opens a work, follows its author or requests a system browser.
export async function checkSelection(page, selector, copyable) {
  const node = page.locator(selector).first();
  await node.scrollIntoViewIfNeeded();
  const { x, y, end, text } = await node.evaluate((el) => {
    getSelection().removeAllRanges();
    const range = new Range();
    range.selectNodeContents(el);
    const box = range.getClientRects()[0];
    return {
      x: box.left + 1,
      end: box.right - 1,
      y: box.top + box.height / 2,
      text: range.toString().trim(),
    };
  });
  assert(text.length && end > x, selector);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(end, y, { steps: 5 });
  await page.mouse.up();
  const selected = await page.evaluate(() => getSelection().toString().trim());
  assert.equal(selected, copyable ? text : '', selector);
}
