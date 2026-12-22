import assert from 'node:assert/strict';

const triggers = {
  profile: '#menu-source',
  hero: '#menu-more',
  actions: '#launch-actions',
  wide: '#launch-actions',
  picker: '[data-example=pop-up-buttons] .lg-picker-button',
  calendar: '[data-example=calendar] .lg-picker-button',
  color: '[data-example=color-wells] .lg-color-trigger',
  info: '#launch-info',
  pull: '#launch-pull',
  more: '#launch-tools',
};

// Run the same real pointer sequences in the PNG and Windows FP16 tests.
export async function continuityScenes(p, step, shot) {
  const show = async (el) => {
    await el.evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await step(320);
  };
  const centre = async (el) => {
    const b = await el.boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const snap = async (target, name, delay, remaining = 32) => {
    const box = await target.boundingBox();
    await step(delay);
    const moving = async () =>
      target.evaluate(
        (n) =>
          n.closest('[data-lg=toolbar]')?.hasAttribute('data-lg-composing') ||
          !!document.querySelector('.lg-menu-layer:popover-open')
      );
    if (name !== 'cancel') assert(await moving(), name + ' finished before the sampled handoff');
    await shot(name, box, 'before');
    await step(remaining);
    await shot(name, box, 'after');
    assert(!(await moving()), name + ' did not finish');
    await step(320);
  };
  const menu = async (control, name) => {
    await show(control);
    await p.mouse.click(...(await centre(control)));
    await step(720);
    assert.equal(await control.getAttribute('aria-expanded'), 'true');
    // An outside click avoids Escape's intentionally visible focus ring.
    await p.mouse.click(8, 25);
    await snap(control, name, 464);
    assert.equal(await p.locator('.lg-menu-layer:popover-open').count(), 0);
  };
  for (const name of ['profile', 'actions', 'picker', 'calendar', 'color', 'info'])
    await menu(p.locator(triggers[name]).first(), name);
  const bar = p.locator('[data-example=toolbars] [data-lg=toolbar]');
  const edit = bar.locator('[data-lg-tools=album] [data-demo=tools]');
  const favorite = bar.locator('[data-lg-tools=album] [data-demo=favorite]');
  const more = bar.locator('#launch-tools');
  await show(bar);
  await p.mouse.click(...(await centre(edit)));
  await p.mouse.move(8, 25);
  await snap(more, 'merge', 480);
  assert(await more.isVisible());
  await menu(more, 'more');
  await p
    .locator('[data-example=toolbars] [data-demo=tools]:not([data-lg-tools] *)')
    .evaluate((el) => el.click());
  await snap(edit, 'split', 624);
  assert(await edit.isVisible());
  const [x, y] = await centre(favorite);
  await p.mouse.move(x, y);
  await p.mouse.down();
  await step(432);
  assert(await favorite.evaluate((n) => n.hasAttribute('data-lg-joined')));
  await p.mouse.move(x, y + 150);
  await step(80);
  await p.mouse.up();
  await snap(favorite, 'cancel', 656, 448);
  assert.equal(await favorite.getAttribute('aria-pressed'), 'false');
  assert.equal(await bar.locator('[data-lg-joined]').count(), 0);
}

// A neutral gray would miss desaturation and a luma-only comparison can
// miss opposite channel shifts. Isolate a saturated patch inside each
// real control, away from lettering, shadows and the moving rim.
export async function materialScenes(p, step, shot, { extended = false } = {}) {
  const style = await p.addStyleTag({
    content: `
    .case-body,.case-scene,.ui-pictures { background:#334eaf !important }
    .ui-pictures img,.ui-pictures::after { visibility:hidden !important }
    [data-glass-content],.lg-menu,.lg-return-symbol { opacity:0 !important }
  `,
  });
  const centre = async (el) => {
    await el.evaluate((n) => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await step(384);
    const b = await el.boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const menu = async (key, select) => {
    const control = p.locator(triggers[key]).first();
    const name = select ? key + 'Changed' : key;
    const point = await centre(control);
    const snap = (stage) => shot(name, point, stage, control);
    await snap('rest');
    await p.mouse.click(...point);
    await step(128);
    await snap('lit');
    await step(16);
    await snap('opening');
    await step(576);
    assert.equal(await control.getAttribute('aria-expanded'), 'true');
    // The gallery exposes material density inside the menu. The closing
    // lens must use the newly chosen fill even though the button is hidden.
    if (name === 'more') {
      await p.evaluate(() => {
        document.documentElement.setAttribute('data-lg-tint', '');
        document.documentElement.style.setProperty('--lg-tint', '0.95');
      });
    }
    if (select) await select(p.locator('.lg-menu-layer:popover-open')).evaluate((el) => el.click());
    else await p.mouse.click(8, 25);
    // The trigger reappears well before the final frame. A fill attached
    // to the stationary host instead of the travelling glass pops in here.
    await step(288);
    await snap('compact');
    await step(64);
    await snap('beforeHost');
    await step(16);
    await snap('afterHost');
    await step(32);
    await snap('transfer');
    await step(160);
    await snap('settled');
    assert.equal(await p.locator('.lg-menu-layer:popover-open').count(), 0);
  };
  const bar = p.locator('[data-example=toolbars] [data-lg=toolbar]');
  const edit = bar.locator('[data-lg-tools=album] [data-demo=tools]');
  const toggle = () =>
    p
      .locator('[data-example=toolbars] [data-demo=tools]:not([data-lg-tools] *)')
      .evaluate((el) => el.click());
  const saved = await p.evaluate(() => {
    const root = document.documentElement;
    return [root.getAttribute('data-lg-tint'), root.style.getPropertyValue('--lg-tint')];
  });
  try {
    for (const name of ['actions', 'calendar', 'picker']) await menu(name);
    if (extended) {
      for (const name of ['profile', 'hero', 'color', 'info', 'pull']) await menu(name);
      // A wide label used to drop the handoff. Black also exposes a dip
      // when both translucent backdrops lift shadows during the return.
      const wide = await p.addStyleTag({
        content: `
          #launch-actions { min-width: 316px !important }
          .case-body:has(#launch-actions) { background: black !important }
        `,
      });
      try {
        await menu('wide');
      } finally {
        await wide.evaluate((el) => el.remove());
      }
      await menu('calendar', (layer) =>
        layer.locator('.lg-days button[data-date]:not(:disabled):not([aria-pressed="true"])').nth(5)
      );
      await menu('picker', (layer) => layer.getByText('按名称'));
    }
    assert(await edit.isVisible());
    const point = await centre(edit);
    await shot('edit', point, 'rest');
    await p.mouse.move(...point);
    await p.mouse.down();
    await step(160);
    await shot('edit', point, 'lit');
    await p.mouse.up();
    await shot('edit', point, 'merge');
    await step(704);
    await menu('more');
    await toggle();
    await step(800);
  } finally {
    await style.evaluate((el, [attr, value]) => {
      el.remove();
      const root = document.documentElement;
      if (attr === null) root.removeAttribute('data-lg-tint');
      else root.setAttribute('data-lg-tint', attr);
      root.style.setProperty('--lg-tint', value);
    }, saved);
  }
}

// Compare linear-light means of one registered interior patch. The two
// themes have different absolute values, so take the worse delta per pair.
export function materialShifts(samples) {
  const maxDelta = (name, a, b = 'settled') =>
    Math.max(
      ...['light', 'dark'].map((theme) => {
        const mean = (stage) => samples[[theme, 'material', name, stage].join('-')].mean;
        return Math.abs(mean(a) - mean(b));
      })
    );
  return [
    maxDelta('edit', 'merge', 'lit'),
    maxDelta('actions', 'compact'),
    maxDelta('actions', 'transfer'),
    maxDelta('more', 'compact'),
    maxDelta('more', 'transfer'),
    maxDelta('calendar', 'beforeHost', 'afterHost'),
    maxDelta('picker', 'beforeHost', 'afterHost'),
  ];
}
