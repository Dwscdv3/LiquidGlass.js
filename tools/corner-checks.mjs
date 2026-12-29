import assert from 'node:assert/strict';
import { PNG } from 'pngjs';

// Read the final outline, independently of any CSS layout tokens. The
// 45-degree intercept is shared by the continuous and circular corners.
export async function checkCornerButtons(panel) {
  const results = await panel.evaluate((el) => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const buttons = el.querySelectorAll('.lg-sheet-header > .lg-button, .lg-color-heading > .lg-button');
    return [...buttons].map((b) => {
      const box = b.getBoundingClientRect();
      const x = box.left + box.width / 2,
        y = box.top + box.height / 2;
      const left = x < rect.left + rect.width / 2;
      const corner = left ? 'TopLeft' : 'TopRight';
      const span = parseFloat(style['border' + corner + 'Radius']);
      const k = style['corner' + corner + 'Shape']?.match(/^superellipse\((.+)\)$/)?.[1] ?? 1;
      const radius = (span * (1 - 0.5 ** (1 / 2 ** Number(k)))) / (1 - Math.SQRT1_2);
      const dx = (left ? x - rect.left : rect.right - x) - radius;
      const dy = y - rect.top - radius;
      return {
        left,
        dx,
        dy,
        radius,
        hit: b.contains(document.elementFromPoint(x, y)),
        round: Math.abs(box.width - box.height) < 0.1,
      };
    });
  });
  assert.equal(results.length, 2);
  assert.notEqual(results[0].left, results[1].left);
  for (const b of results)
    assert(Math.abs(b.dx) < 0.1 && Math.abs(b.dy) < 0.1 && b.hit && b.round, JSON.stringify(b));
}

// A valid corner-shape and an intact reflection are insufficient: the
// dialog must clip its descendants along the same continuous outline.
async function checkSheetClip(panel) {
  const { span, shape, overflow } = await panel.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      span: parseFloat(style.borderTopLeftRadius),
      shape: style.cornerTopLeftShape,
      overflow: style.overflow,
    };
  });
  assert.equal(overflow, 'clip');
  const power = 2 ** Number(shape?.match(/^superellipse\((.+)\)$/)?.[1]);
  assert(power > 2, 'Expected a continuous sheet corner');
  const probe = await panel.evaluateHandle((el) => {
    const node = document.createElement('div');
    node.style.cssText = 'position:absolute;inset:-6px;z-index:17;pointer-events:none;background:lime';
    el.append(node);
    return node;
  });
  try {
    const { data, width, height } = PNG.sync.read(await panel.screenshot({ scale: 'css' }));
    for (let y = 0; y < span; y++) {
      for (let x = 0; x < span; x++) {
        const distance = span - ((span - x - 0.5) ** power + (span - y - 0.5) ** power) ** (1 / power);
        // Ignore clip antialiasing and fractional screenshot origins.
        if (Math.abs(distance) < 2) continue;
        for (const col of [x, width - 1 - x]) {
          for (const row of [y, height - 1 - y]) {
            const i = 4 * (row * width + col);
            const green = data[i] < 30 && data[i + 1] > 225 && data[i + 2] < 30;
            assert.equal(green, distance > 0, 'Sheet clip at ' + col + ',' + row);
          }
        }
      }
    }
  } finally {
    await probe.evaluate((node) => node.remove());
    await probe.dispose();
  }
}

// A solid test pattern moving behind the actual curved panel exposes
// a Chromium failure where all three mask gradients become hard bands.
export async function checkHeaderGradient(panel) {
  const edge = panel.locator('.lg-scroll-edge');
  await edge.waitFor({ state: 'visible' });
  const root = await panel.boundingBox();
  const box = await edge.boundingBox();
  assert(
    Math.abs(box.x - root.x) < 1.5 &&
      Math.abs(box.y - root.y) < 1.5 &&
      Math.abs(box.width - root.width) < 2.1,
    JSON.stringify({ root, box })
  );
  const port = panel.locator('.lg-sheet-scroll,.lg-color-body');
  const scroll = await port.evaluate((el) => {
    const pos = el.scrollTop;
    const stripes = document.createElement('div');
    stripes.dataset.testPattern = '';
    stripes.style.cssText =
      'flex:none;height:640px;background:repeating-linear-gradient(to right,#101010 0 3px,#f0f0f0 3px 6px)';
    el.prepend(stripes);
    el.scrollTop = 200;
    return pos;
  });
  const p = panel.page();
  const css = await p.addStyleTag({
    content:
      '.lg-sheet-header > h2,.lg-color-heading > strong,.lg-grip::before{visibility:hidden!important}',
  });
  try {
    await p.evaluate(async () => {
      for (let n = 0; n < 3; n++) await new Promise(requestAnimationFrame);
    });
    await checkCornerButtons(panel);
    const readCenter = async () =>
      PNG.sync.read(
        await p.screenshot({
          caret: 'initial',
          scale: 'css',
          clip: {
            x: Math.round(box.x + box.width / 2 - 34),
            y: Math.round(box.y + 4),
            width: 68,
            height: Math.floor(box.height),
          },
        })
      );
    const { data, width, height } = await readCenter();
    const contrasts = Array.from({ length: height }, (_, y) => {
      const row = Array.from({ length: width }, (_, x) => data[4 * (y * width + x) + 1]);
      return Math.max(...row) - Math.min(...row);
    });
    const step = Math.max(...contrasts.slice(1).map((v, i) => Math.abs(v - contrasts[i])));
    const sample = [contrasts[6], contrasts[Math.floor(height * 0.5)], contrasts.at(-1), step];
    assert(sample[0] < 32 && sample[2] > 191 && step < 28, 'Header blur ' + JSON.stringify(sample));
    // A sheet's scroller is transparent. Fine detail must be filtered even
    // when the text itself sits over a translucent input background.
    if (await panel.evaluate((el) => el.matches('dialog'))) {
      await checkSheetClip(panel);
      const pattern = port.locator('[data-test-pattern]');
      await pattern.evaluate(
        (el) =>
          (el.style.background =
            'repeating-linear-gradient(90deg, transparent 0 2px, #ffffffff 2px 4px)')
      );
      const column = await readCenter();
      const y = 10;
      const pixels = Array.from({ length: 54 }, (_, i) => column.data[4 * (column.width * y + i) + 1]);
      assert(
        Math.max(...pixels) - Math.min(...pixels) < 38,
        'Sharp text bleeding through the blurred header'
      );
    }
    // The stripes should move at the glass rim on both buttons. The solid
    // Done face masks the interior, so leave the antialiased edge in this check.
    await port
      .locator('[data-test-pattern]')
      .evaluate(
        (el) => (el.style.background = 'repeating-linear-gradient(90deg,#111 0 12px,#eee 12px 24px)')
      );
    const buttons = panel.locator('.lg-sheet-header > .lg-button,.lg-color-heading > .lg-button');
    for (const b of await buttons.all()) {
      if (!(await b.isVisible())) continue;
      const f = b.locator('[data-liquid-glass] feDisplacementMap').first();
      const scale = await f.getAttribute('scale');
      assert(Number(scale) > 0);
      const capture = async () =>
        PNG.sync.read(await b.screenshot({ scale: 'css', caret: 'initial' })).data;
      const refracted = await capture();
      try {
        await f.evaluate((el) => el.setAttribute('scale', '0'));
        const flat = await capture();
        let changed = 0;
        for (let i = 1; i < flat.length; i += 4) if (Math.abs(flat[i] - refracted[i]) > 5) changed++;
        assert(changed > 48, 'Missing button refraction: ' + changed + ' pixels');
      } finally {
        await f.evaluate((el, value) => el.setAttribute('scale', value), scale);
      }
    }
  } finally {
    await css.evaluate((el) => el.remove());
    await port.evaluate((el, pos) => {
      el.querySelector('[data-test-pattern]').remove();
      el.scrollTop = pos;
    }, scroll);
  }
}
