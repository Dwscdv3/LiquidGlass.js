import { measureWindow } from './window-patch.mjs';
import { continuityScenes, materialScenes, materialShifts } from './continuity-scenes.mjs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

// The HDR compositor can clip a live plane even when SDR screenshots agree.
const data = await measureWindow(
  {
    kind: 'continuity',
    size: '1382,954',
    setup: async (p) => {
      await p.goto(pathToFileURL('dist/LiquidGlass-components.html').href + '#components');
      await p.waitForSelector('#menu-source');
      await p.locator('[data-category=all]').evaluate((el) => el.click());
      await p.evaluate(() => document.fonts.ready);
    },
  },
  async ({ p, frame, sample }) => {
    for (const theme of ['light', 'dark']) {
      await p.selectOption('#appearance', theme, { force: true });
      await frame(320);
      await continuityScenes(p, frame, async (name, { x, y, width, height }, stage) => {
        await sample(
          [theme, name, stage].join('-'),
          [x + width / 2, y + height / 2, width, height].map(Math.round)
        );
      });
      await materialScenes(p, frame, async (name, [x, y], stage) => {
        if (stage === 'opening' || (stage === 'lit' && name !== 'edit') || stage === 'rest') return;
        if (stage.endsWith('Host') && !['calendar', 'picker'].includes(name)) return;
        await sample([theme, 'material', name, stage].join('-'), [Math.round(x), Math.round(y), 16, 16]);
      });
    }
  }
);
const shifts = materialShifts(data.samples);
console.log('Material delta', shifts);
assert(
  shifts.every((value) => value < 3),
  JSON.stringify(shifts)
);
for (const [key, before] of Object.entries(data.samples)) {
  if (!key.endsWith('-before')) continue;
  const after = data.samples[key.replace(/before$/, 'after')];
  assert(Math.abs(before.mean - after.mean) < 1, key + ' area mean');
  assert(Math.abs(before.interior - after.interior) < 8, key + ' interior peak');
}
