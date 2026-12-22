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
      'flex:none;height:640px;background:repeating-linear-gradient(to right,#101010 0 9px,#f0f0f0 9px 18px)';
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
    const { data, width, height } = PNG.sync.read(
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
    const contrasts = Array.from({ length: height }, (_, y) => {
      const row = Array.from({ length: width }, (_, x) => data[4 * (y * width + x) + 1]);
      return Math.max(...row) - Math.min(...row);
    });
    const step = Math.max(...contrasts.slice(1).map((v, i) => Math.abs(v - contrasts[i])));
    const sample = [contrasts[6], contrasts[Math.floor(height * 0.5)], contrasts.at(-1), step];
    assert(sample[0] < 32 && sample[2] > 191 && step < 28, 'Header blur ' + JSON.stringify(sample));
  } finally {
    await css.evaluate((el) => el.remove());
    await port.evaluate((el, pos) => {
      el.querySelector('[data-test-pattern]').remove();
      el.scrollTop = pos;
    }, scroll);
  }
}
