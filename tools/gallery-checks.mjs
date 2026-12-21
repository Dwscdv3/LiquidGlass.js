import assert from 'node:assert/strict';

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
      '.lg-search',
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
    shuffle.hidden = false;
    await frame();
    const planes = [...t.querySelectorAll('[data-liquid-glass]')];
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
  assert(optics.controls.length >= 16);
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
  await btn.evaluate((el) => {
    const root = el.querySelector('[data-liquid-glass]');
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
          '.toolbar #btnConfig [data-glass-pane]',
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
