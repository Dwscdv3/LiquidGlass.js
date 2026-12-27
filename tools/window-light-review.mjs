// Check the real file:// comparison with the same FP16 sampler as the gallery.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { measureWindow } from './window-patch.mjs';

await measureWindow(
  {
    kind: 'light-review',
    colorScheme: 'light',
    size: '1230,940',
    async setup(p) {
      await p.goto(pathToFileURL('test/light-review.html').href);
      await p.waitForSelector('#steps [data-n="15"][aria-pressed=true]', { timeout: 5000 });
    },
  },
  async ({ p, frame, sample, data }) => {
    const box = async (selector) => {
      const { x, y, width, height } = await p.locator(selector).boundingBox();
      return [x + width / 2, y + height / 2, width, height].map(Math.round);
    };
    const white = await box('.trial .back');
    const photo = await box('#photos .item:last-child .prev');
    const ref = await box('#photos .item:nth-child(2) .prev');
    assert(white[1] < data.h - 40, 'The white button must fit in the test window');
    const { samples } = data;
    let previous = 0;
    for (const gain of [0, 10, 15, 20]) {
      await p.evaluate((n) => document.querySelector('[data-n="' + n + '"]').click(), gain);
      await frame(350);
      await sample('white' + gain, white);
      await sample('photo' + gain, photo);
      if (gain === 0 || gain === 20) await sample('ref' + gain, ref);
      // A white face has a uniform patch away from the glyph. On a photo
      // use the mean over the button since its brightest pixel can move.
      const { interior } = samples['white' + gain];
      const { mean } = samples['photo' + gain];
      console.log('gain, white interior, photo mean', gain, interior, mean);
      assert(Math.abs(interior - 100 - gain) < 1.25);
      assert(mean > previous);
      previous = mean;
    }
    assert(Math.abs(samples.ref0.mean - samples.photo0.mean) < 1);
    assert(Math.abs(samples.ref20.mean - samples.ref0.mean) < 1);
  }
);
