// White surroundings let us measure the shadow separately from the artwork
// under a control. Match the Notes and Settings crops at three pixels per pt.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';

const dir = '.test-output/light-review';
await mkdir(dir, { recursive: true });
const { server, url } = await serve();
try {
  await browsers(async (browser, key) => {
    const p = await browser.newPage({
      viewport: { width: 440, height: 480 },
      colorScheme: 'light',
      deviceScaleFactor: 3,
    });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '/test/blank.html');
    await p.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await p.addStyleTag({
      content: `
        body { margin:0; background:white; --lg-scale:1 }
        #back { position:absolute; left:20px; top:62.33px }
        #back svg { transform:scaleX(-1) }
        /* Leave space for the group surface to grow beyond the idle buttons. */
        #pair { position:absolute; left:179.33px; top:24.33px; height:120px; width:210px }
        #pair button { position:absolute; top:38px; height:44px; padding:0; background:none;
          border:none; border-radius:44px; color:inherit }
        #pair [data-glass-content] { display:flex; justify-content:space-around; align-items:center }
        #pair svg { width:24px; height:24px; stroke-width:1.6 }
        #share [data-glass-content]::before { content:''; width:20px; height:20px;
          border:2px solid #d69e00; border-radius:50% }
        #share { width:102.67px; left:26px }
        #more { width:44px; right:26px }
        #slider { position:absolute; top:181px; left:69.33px; width:299.33px }
        #switch { display:flex; position:absolute; right:36px; top:245px }
        #rail { position:absolute; width:374px; top:350px; left:33px }
      `,
    });
    const start = Date.UTC(2026, 0, 1);
    await p.clock.install({ time: new Date(start) });
    await p.clock.pauseAt(new Date(start + 2048));
    await p.evaluate(async () => {
      const { GlassButton, GlassSlider, GlassSwitch, GlassTabs, GlassGroup } = await import(
        '/src/liquid-glass.js'
      );
      const { icon } = await import('/demo/components.js');
      const { tapPose } = await import('/demo/contact-reference.js');
      document.body.className = 'lg-ui';
      document.body.dataset.lgTheme = 'light';
      document.body.innerHTML = `
        <button id="back" data-lg-icon>${icon('next')}</button>
        <div id="pair">
          <button id="share"><span data-glass-content>${icon('share')}</span></button>
          <button id="more"><span data-glass-content>${icon('more')}</span></button>
        </div>
        <div id="slider"><input type="range" value="23" aria-label="亮度"></div>
        <div id="switch"><input type="checkbox" checked aria-label="原彩显示"></div>
        <div id="rail" class="lg-tabs">
          ${['Favorites', 'Recents', 'Contacts', 'Keypad', 'Voicemail'].map((s) => '<button>' + s + '</button>').join('')}
        </div>`;
      const $ = (q) => document.querySelector(q);
      new GlassButton($('#back'));
      const group = new GlassGroup($('#pair'), { spacing: 10, blur: 2 });
      window.shareAt = (t) => group.members.get($('#share')).present(tapPose(t), 0.77, 0.5);
      new GlassSlider($('#slider input'));
      new GlassSwitch($('#switch input'));
      new GlassTabs($('#rail'), { selected: 3 });
      await document.fonts.ready;
    });
    const result = {};
    const take = async (label) => {
      const geom = await p.evaluate(() =>
        Object.fromEntries(
          Object.entries({
            back: '#back',
            share: '#share [data-glass-content]',
            track: '.lg-range .lg-track',
            knob: '.lg-range .lg-knob',
            toggle: '.lg-switch .lg-track',
            rail: '#rail',
            selected: '#rail [data-glass-inset]',
          }).map(([name, selector]) => {
            const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
            return [name, [x, y, width, height].map((n) => Math.round(n * devicePixelRatio))];
          })
        )
      );
      assert.deepEqual(geom.back.slice(2), [132, 132]);
      assert.equal(geom.track[3], 18);
      result[label] = geom;
      await p.screenshot({ path: dir + '/' + key + '-' + label + '.png' });
    };
    await p.clock.runFor(800);
    await take('idle');
    const [x, y, w, h] = result.idle.knob;
    await p.mouse.move((x + w / 2) / 3, (y + h / 2) / 3);
    await p.mouse.down();
    await p.mouse.move(157, (y + h / 2) / 3);
    await p.clock.runFor(800);
    await take('held');
    // Repeat at about 140 pt/s, the middle of the Settings sweep.
    for (let i = 1; i <= 15; i++) {
      await p.mouse.move(157 + 2.24 * i, (y + h / 2) / 3);
      await p.clock.runFor(16);
    }
    await take('drag');
    assert(result.drag.knob[0] > result.held.knob[0] + 50);
    await p.mouse.up();
    await p.clock.runFor(800);
    // Distinguish a real down event from the pre-fitted Notes replay.
    await p.mouse.move(854 / 3, 253 / 3);
    await p.mouse.down();
    for (const [delta, name] of [
      [48, 'early'],
      [40, 'press'],
      [24, 'late'],
      [32, 'end'],
    ]) {
      await p.clock.runFor(delta);
      await take(name);
    }
    await p.mouse.up();
    await p.clock.runFor(1000);
    await p.evaluate(() => shareAt(0.866667));
    await take('replay');
    assert.deepEqual(result.idle.knob.slice(2), [108, 72]);
    assert.deepEqual(result.held.knob.slice(2), [186, 120]);
    assert.deepEqual(errors, []);
    await writeFile(dir + '/' + key + '.json', JSON.stringify(result, null, 2) + '\n');
    console.log(key, 'light samples in', dir);
    await p.close();
  });
} finally {
  server.close();
}
