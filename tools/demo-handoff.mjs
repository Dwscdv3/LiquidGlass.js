import assert from 'node:assert/strict';

// Exercise the actual catalog and its speed control. There is no test-only
// menu or replacement motion implementation on this page.
export async function demoHandoff(browser, url, key, shots = false) {
  const p = await browser.newPage({ viewport: { width: 1366, height: 860 }, colorScheme: 'dark' });
  const errors = [];
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e);
  });
  p.setDefaultTimeout(4000);
  const step = async (time) => p.clock.runFor(time);
  const all = p.locator('[data-category=all]');
  const speed = async (rate) => {
    const index = [1, 0.5, 0.25].indexOf(rate);
    const btn = p.locator('#ui-speed button').nth(index);
    await btn.evaluate((el) => el.click());
    assert.equal(await btn.getAttribute('aria-pressed'), 'true');
  };
  await p.goto(url + '/#components');
  await p.waitForSelector('#menu-source');
  await p.evaluate(() => document.fonts.ready);
  const start = Date.UTC(2026, 11, 21);
  await p.clock.install({ time: new Date(start) });
  await p.clock.pauseAt(new Date(start + 2048));
  const centre = async (button) => {
    await button.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await step(112);
    const box = await button.boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  const state = (button) =>
    button.evaluate((el) => {
      const box = (node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return [x + width / 2, y + height / 2, width, height].map((x) => +x.toFixed(2));
      };
      const label = el.querySelector(':scope>[data-glass-content]');
      const face = el.querySelector(':scope>[data-liquid-glass]');
      const layer = document.querySelector('.lg-menu-layer:popover-open');
      const frame = layer?.querySelector('.lg-morph-frame');
      const surface = frame?.querySelector('.lg-morph-base > span');
      const symbol = layer?.querySelector('.lg-return-symbol');
      const ink = (node) => {
        const chip = node?.querySelector('.lg-color-chip');
        return chip
          ? getComputedStyle(chip, '::before').backgroundColor
          : node?.textContent.trim() || node?.querySelector('svg')?.getAttribute('viewBox');
      };
      return {
        base: box(el),
        face: box(face),
        source: +getComputedStyle(el).opacity,
        label: +getComputedStyle(label).opacity,
        ink: ink(label),
        phase: layer?.dataset.state,
        frame: frame && box(frame),
        alpha: surface && +surface.style.opacity,
        symbol: symbol && getComputedStyle(symbol).display !== 'none' ? +symbol.style.opacity : 0,
        projected: ink(symbol),
        glyph: symbol && box(symbol),
        screen: frame?.style.visibility,
        shape: !!surface?.style.maskImage?.startsWith('url('),
        type: frame && new DOMMatrix(frame.querySelector('.lg-menu').style.transform || undefined).a,
      };
    });
  const cases = [
    ['profile', '#menu-source', 1],
    ['more', '#menu-more', 0.5],
    ['date', '[data-example=calendar] .lg-picker-button', 0.25],
    ['picker', '[data-example=pop-up-buttons] .lg-picker-button', 1],
    ['color', '[data-example=color-wells] .lg-color-trigger', 0.5],
    ['info', '#launch-info', 1],
    ['actions', '#launch-actions', 1],
    ['pull', '#launch-pull', 1],
  ];
  for (const [name, selector, rate] of cases) {
    await speed(rate);
    if (name === 'date') await all.evaluate((el) => el.click());
    const btn = p.locator(selector);
    const [x, y] = await centre(btn);
    const snap = async (suffix) => {
      if (shots) {
        const w = 700,
          h = 750;
        await p.screenshot({
          path: '.test-output/scroll/' + key + '-' + name + '-' + suffix + '.png',
          clip: {
            x: Math.round(Math.max(0, Math.min(1366 - w, x - w / 2))),
            y: Math.round(Math.max(0, Math.min(860 - h, y - h / 2))),
            width: w,
            height: h,
          },
        });
      }
      return state(btn);
    };
    const idle = await state(btn);
    await p.mouse.click(x, y);
    await step(96 / rate);
    const lift = await snap('lift');
    await step(80 / rate);
    const expanding = await snap('expand');
    await step(512 / rate);
    const opened = await snap('open');
    if (name === 'date') {
      await p.keyboard.press('ArrowRight');
      await p.keyboard.press('Enter');
    } else if (name === 'picker')
      await p
        .locator('.lg-menu-layer:popover-open')
        .getByText('按名称')
        .evaluate((el) => el.click());
    else if (name === 'color') {
      await p
        .locator('.lg-menu-layer:popover-open .lg-color-grid .lg-color-tile')
        .nth(77)
        .evaluate((el) => el.click());
      await p.locator('.lg-menu-layer:popover-open .lg-color-done').evaluate((el) => el.click());
    } else await p.keyboard.press('Escape');
    await step(192 / rate);
    const lobe = await snap('retract');
    await step(128 / rate);
    const land = await snap('land');
    await step(96 / rate);
    const cross = await snap('cross');
    await step(224 / rate);
    const rest = await snap('rest');
    const details = { name, rate, lift, expanding, opened, lobe, land, cross, rest };
    console.log(
      name,
      rate,
      'widths',
      [idle.face, lift.face, expanding.frame, opened.frame, lobe.frame, land.frame, rest.face].map(
        (b) => b?.[2]
      ),
      'ink',
      lobe.projected
    );
    try {
      assert(lift.face[2] > idle.face[2] + 2 && lift.source === 1);
      assert(expanding.source === 0 && expanding.alpha === 1 && expanding.phase === 'opening');
      assert(
        opened.phase === 'open' && opened.source === 0 && opened.frame[2] > expanding.frame[2] + 10
      );
      if (['date', 'picker', 'color', 'info'].includes(name)) assert.equal(expanding.type, 1);
      assert(lobe.phase === 'closing' && lobe.shape && lobe.source === 0 && lobe.alpha === 1);
      assert(lobe.symbol > 0.35 && land.symbol > 0.85 && land.alpha === 1);
      assert(land.source === 0 && cross.label === 0 && cross.alpha > 0 && cross.alpha < 1);
      assert.equal(lobe.projected, rest.ink);
      assert.equal(cross.projected, rest.ink);
      if (['date', 'picker', 'color'].includes(name)) assert.notEqual(idle.ink, rest.ink);
      assert(Math.abs(land.frame[2] - rest.face[2]) < 4 && Math.abs(land.frame[3] - rest.face[3]) < 5);
      assert(Math.abs(cross.glyph[0] - rest.base[0]) < 2 && Math.abs(cross.glyph[1] - rest.base[1]) < 3);
      assert(rest.source === 1 && rest.label === 1 && !rest.phase);
      assert.deepEqual(rest.face, rest.base);
    } catch (e) {
      console.error(name, String(e), JSON.stringify(details));
      errors.push(name);
    }
  }
  await checkPlayback(p, centre, speed, key);
  await p.close();
  assert.deepEqual(errors, []);
}

async function checkPlayback(p, centre, speed, key) {
  await p.evaluate(async () => {
    const { controlFor } = await import('/src/liquid-glass.js');
    window.controlFor = controlFor;
    window.liftOf = (el) => {
      const control = controlFor(el);
      return (control.pressure || control.lift).x;
    };
  });
  for (const [type, slug] of [
    ['segment', 'segmented-controls'],
    ['tabs', 'tab-bars'],
    ['switch', 'toggles'],
    ['slider', 'sliders'],
  ]) {
    const control = p.locator('[data-example="' + slug + '"] [data-lg="' + type + '"]').first();
    const rail = type === 'segment' || type === 'tabs';
    const sample = () => control.evaluate((el) => liftOf(el));
    const results = [];
    for (const rate of [1, 0.5, 0.25]) {
      await speed(rate);
      const [x, y] = await centre(rail ? control.locator('button[aria-pressed=true]') : control);
      const initial = rail ? null : await control.inputValue();
      if (rail) {
        await p.mouse.move(x, y);
        await p.mouse.down();
      } else {
        await control.focus();
        await p.keyboard.down('ArrowRight');
        if (type === 'slider') assert.equal(+(await control.inputValue()), +initial + 1);
      }
      const series = [];
      for (const delay of [32, 32, 64, 384]) {
        await p.clock.runFor(delay / rate);
        series.push(await sample());
      }
      if (rail) await p.mouse.up();
      else await p.keyboard.up('ArrowRight');
      for (const delay of [64, 64, 32, 176, 784]) {
        await p.clock.runFor(delay / rate);
        series.push(await sample());
      }
      assert(
        series[0] > 0 && series[0] < 0.9 && series[2] > 0.9 && series[3] > 0.99,
        JSON.stringify({ type, rate, series })
      );
      assert(
        series[4] > 0 && series[4] < 1 && series[7] < 0.1 && series[8] === 0,
        JSON.stringify({ type, rate, series })
      );
      if (type === 'switch') {
        const start = Number(await control.isChecked());
        const readThumb = () =>
          control.evaluate((el) => {
            const sw = controlFor(el);
            const box = sw.thumb.getBoundingClientRect();
            return [box.x + box.width / 2, sw.lift.x];
          });
        const [origin] = await readThumb();
        await p.mouse.click(x, y);
        assert.equal(Number(await control.isChecked()), 1 - start);
        const frames = [];
        for (const delay of [16, 64, 160, 96, 720]) {
          await p.clock.runFor(delay / rate);
          frames.push(await readThumb());
        }
        const [[first, lift], [half], [end, held], [rest, closing], [last, solid]] = frames;
        const progress = (cx) => (cx - origin) / (last - origin);
        const trace = JSON.stringify({ type, rate, start, origin, frames });
        assert((last - origin) * (1 - 2 * start) > 10, trace);
        assert(progress(first) > 0 && progress(first) < 0.5 && lift > 0 && lift < 0.95, trace);
        assert(progress(half) > 0.55 && progress(half) < 1 && held === 1, trace);
        assert(Math.max(Math.abs(end - last), Math.abs(rest - last)) < 0.05, trace);
        assert(closing < 1 && solid === 0, trace);
        console.log(key, 'switch at 16/80 ms', rate, progress(first), progress(half));
      }
      results.push(series);
    }
    const error = Math.max(...results.flatMap((s) => s.map((v, i) => Math.abs(v - results[0][i]))));
    console.log(
      key,
      type,
      'lift at 32/64/128 ms',
      results[0].slice(0, 3).map((x) => +x.toFixed(3)),
      'rate error',
      error
    );
    assert(error < 0.002, JSON.stringify({ type, error, results }));
  }
  // A running animation can be slowed without losing its current pose.
  const button = p.locator('#demo-merge button').first();
  const light = button.locator('[data-glass-light]');
  const opacity = () => light.evaluate((n) => +n.style.opacity);
  const [x, y] = await centre(button);
  await speed(1);
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.clock.runFor(224);
  await p.mouse.up();
  await p.clock.runFor(80);
  const before = await opacity();
  await speed(0.25);
  assert.equal(await opacity(), before);
  await p.clock.runFor(480);
  assert((await opacity()) > 0);
  await p.clock.runFor(448);
  assert.equal(await opacity(), 0);
  // Timed dialog effects and their top-layer veil share the rate too.
  const rates = await p.evaluate(() => {
    const trigger = document.querySelector('[data-example=alerts] .case-body [data-lg-open]');
    trigger.click();
    const dlg = document.getElementById(trigger.dataset.lgOpen);
    const { animation, veil } = controlFor(dlg);
    return [animation.playbackRate, veil.playbackRate];
  });
  assert(rates.length >= 2 && rates.every((r) => r === 0.25), JSON.stringify(rates));
}
