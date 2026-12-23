// Compare resting, pressed and restored controls on the actual demo cards.
// Build the offline component page and tools/compile-levels.cmd before running.
import { measureWindow } from './window-patch.mjs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const kind = process.argv[4] || 'group';
assert(['buttons', 'group'].includes(kind));
const standard = kind === 'buttons';
const area = standard ? '[data-example=buttons]' : '#demo-merge';
const names = standard ? ['primary', 'favorite'] : ['label', 'plus'];
const data = await measureWindow(
  {
    kind,
    setup: async (p) => {
      const demo = pathToFileURL('dist/LiquidGlass-components.html');
      demo.searchParams.set('component', kind);
      await p.goto(demo.href + '#components');
      await p.locator(area).waitFor({ state: 'visible' });
      await p.evaluate(() => document.fonts.ready);
      await p.locator(area).evaluate((g) => g.scrollIntoView({ block: 'center', behavior: 'instant' }));
      // The two button cards have different default backdrops per theme.
      // Fix the backdrop only for this isolated photometric comparison.
      if (standard)
        await p.addStyleTag({
          content: '[data-example=buttons] .case-body {background:#525d77!important;}',
        });
    },
  },
  async ({ p, frame, sample }) => {
    const controls = p.locator(standard ? area + ' [data-lg=button]' : area + ' > button');
    for (const theme of ['dark', 'light']) {
      await p.selectOption('#appearance', theme, { force: true });
      await frame(160);
      for (const i of [0, 1]) {
        const name = theme + '-' + names[i];
        const button = controls.nth(i);
        const rect = async () =>
          button.evaluate((el) => {
            const { x, y, width, height } = el
              .querySelector('[data-glass-light]')
              .getBoundingClientRect();
            return [x + width / 2, y + height / 2, width, height].map(Math.round);
          });
        const idle = await rect();
        await sample(name + '-idle', idle);
        await p.mouse.move(idle[0], idle[1]);
        await p.mouse.down();
        await frame(144);
        assert.equal(
          await button.evaluate((el) => getComputedStyle(el).filter),
          'none',
          'the plain-button active filter clips the HDR layer'
        );
        await sample(name + '-press', await rect());
        await frame(704);
        await sample(name + '-hold', await rect());
        await p.mouse.move(idle[0], idle[1] + 152);
        await p.mouse.up();
        await frame(1856);
        await sample(name + '-end', await rect());
      }
    }
  }
);
for (const button of names) {
  for (const stage of ['idle', 'press', 'hold', 'end']) {
    const level = (theme) => data.samples[[theme, button, stage].join('-')];
    assert(
      Math.abs(level('light').rim - level('dark').rim) < (standard ? 6 : 15),
      button + ' ' + stage + ' rim agreement'
    );
    assert(
      Math.abs(level('light').interior - level('dark').interior) < 12,
      button + ' ' + stage + ' ink agreement'
    );
  }
}
for (const theme of ['dark', 'light']) {
  for (const button of names) {
    const sample = (state) => data.samples[[theme, button, state].join('-')];
    const idle = sample('idle'),
      end = sample('end');
    for (const stage of ['press', 'hold']) {
      const current = sample(stage);
      assert(
        current.interior > 110 && current.interior > idle.interior + 10,
        theme + ' ' + button + ' ' + stage + ' glyph'
      );
      assert(current.rim > idle.rim + 10, theme + ' ' + button + ' ' + stage + ' rim');
    }
    assert(Math.abs(idle.mean - end.mean) < 1, theme + ' ' + button + ' recovery');
  }
}
