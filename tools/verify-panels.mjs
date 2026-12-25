// Persistent panels may be native scrollers, virtual lists, or slots for
// transient media. No test requires an application server or remote images.
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { serve } from './serve.mjs';
import { browsers } from './browsers.mjs';

async function prepare(page, url) {
  await page.goto(url + '/test/blank.html');
  await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
  await page.evaluate(async () => {
    const { enhance, GlassPanel, GlassDialog } = await import('/src/liquid-glass.js');
    document.body.innerHTML = `
      <style>
        body { margin:0; color-scheme:dark; }
        .slot { position:relative; height:500px; background:red }
        #other { position:absolute; inset:0; pointer-events:none; background:none }
        #base { position:absolute; left:116px; top:88px; width:264px; height:324px; background:#202020 }
        #pane { position:absolute; left:128px; top:100px; z-index:5; width:240px; height:300px;
                --lg-panel-color:#272727; overflow:auto; scrollbar-width:none }
        #pane:empty { display:none }
        #pane.sharp { --lg-blur-scale:0 }
        #pane.covered { visibility:hidden }
        #pane.gutter { box-sizing:border-box; border:3px solid transparent;
                       scrollbar-width:auto; scrollbar-gutter:stable; }
        .plain .lg-panel-optics::before { content:none }
      </style>
      <div id="slot" class="slot"><div id="base"></div>
        <aside data-lg="panel" id="pane" tabindex="0" style="anchor-name:--authored;--lg-panel-span:6px"></aside>
        <span id="next"></span>
      </div>
      <div id="other" class="slot"></div>
      <dialog data-lg="panel" id="dialog">Dialog</dialog>`;
    window.settle = () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.kit = enhance(document.body, { observe: true, byId: { pane: { theme: 'dark' } } });
    window.material = kit.get(pane);
    window.optics = document.querySelector('.lg-panel-optics');
    if (!(material instanceof GlassPanel) || !(kit.get(dialog) instanceof GlassDialog))
      throw Error('Panel and dialog types confused');
    if (!pane.matches(':empty') || pane.nextElementSibling !== next || pane.clientWidth)
      throw Error('A panel may not take ownership of list contents');
    window.fill = () => {
      const content = document.createElement('div');
      content.style.height = '800px';
      pane.replaceChildren(content);
    };
    fill();
    await settle();
  });
}

async function reflect(page, dpr) {
  const shots = [];
  for (const color of ['red', 'blue']) {
    for (const enabled of [true, false]) {
      await page.evaluate(
        async ({ color, enabled }) => {
          slot.style.background = color;
          slot.classList.toggle('plain', !enabled);
          await settle();
        },
        { color, enabled }
      );
      shots.push(PNG.sync.read(await page.screenshot()));
    }
  }
  const [red, plainRed, blue, plainBlue] = shots;
  const pixel = (x, y) => 4 * (Math.floor(y * dpr) * red.width + Math.floor(x * dpr));
  const hue = (img, i) => img.data[i] - img.data[i + 2];
  const contribution = (i) =>
    Math.max(
      ...[0, 1, 2].flatMap((c) => [
        Math.abs(red.data[i + c] - plainRed.data[i + c]),
        Math.abs(blue.data[i + c] - plainBlue.data[i + c]),
      ])
    );
  for (const [x, y, dx, dy] of [
    [128, 250, 1, 0],
    [368, 250, -1, 0],
    [248, 100, 0, 1],
    [248, 400, 0, -1],
  ]) {
    const at = (distance) => pixel(x + dx * distance, y + dy * distance);
    const i = at(0.25);
    const gain = [hue(red, i) - hue(plainRed, i), hue(blue, i) - hue(plainBlue, i)];
    const where = 'DPR ' + dpr + ' at ' + [x, y];
    assert.ok(gain[0] > 14 && gain[1] < -14, where + ' incorrect colour ' + gain);
    // The last physical pixel can be partially covered at fractional DPR.
    // Inspect the centres of the immediately adjacent untouched pixels.
    for (const distance of [-2, -0.5 / dpr, (Math.ceil(dpr) + 0.5) / dpr, 2, 6, 16, 90]) {
      assert.ok(contribution(at(distance)) <= 2, where + ' spill at ' + distance);
    }
  }
  // A square cut-out or a second, offset arc can pass every straight-edge
  // check. Compare the corner against the material's actual superellipse.
  const [span, power] = await page.evaluate(() => {
    const style = getComputedStyle(pane);
    return [parseFloat(style.borderTopLeftRadius), 2 ** parseFloat(style.cornerShape.split('(')[1])];
  });
  let arc = 0,
    worst = 0;
  for (let y = 0.5; y < span * dpr; y++) {
    for (let x = 0.5; x < span * dpr; x++) {
      if (contribution(pixel(128 + x / dpr, 100 + y / dpr)) < 5) continue;
      const dist = ((span - x / dpr) ** power + (span - y / dpr) ** power) ** (1 / power);
      worst = Math.max(worst, Math.abs(dist - span));
      arc++;
    }
  }
  assert.ok(arc > span * dpr * 0.6 && worst < 2.1, 'corner at ' + dpr + ': ' + [arc, worst]);
  return { arc, worst };
}

// Two nearby colours on the same panel must stay independent. Cover just
// the adjacent area with a neutral band, then swap the distant colours:
// a global tint or broad mirrored image would still recolour the edges.
async function localColours(page, dpr) {
  const shots = [];
  for (const far of [false, true]) {
    for (const flipped of [false, true]) {
      await page.evaluate(
        async ({ far, flipped }) => {
          slot.classList.remove('plain');
          slot.style.background =
            'linear-gradient(' + (flipped ? 'to left' : 'to right') + ',red 50%,blue 50%)';
          base.style.boxShadow = far ? '0 0 0 64px #202020' : '';
          await settle();
        },
        { far, flipped }
      );
      shots.push(PNG.sync.read(await page.screenshot()));
    }
  }
  const [near, swapped, far, distant] = shots;
  const pixel = (x, y) => 4 * (Math.floor(y * dpr) * near.width + Math.floor(x * dpr));
  const hue = (img, i) => img.data[i] - img.data[i + 2];
  const outside = pixel(16, 250);
  assert.ok(hue(far, outside) > 240 && hue(distant, outside) < -240);
  for (const [x, y] of [
    [128.25, 250],
    [367.75, 250],
    [180, 100.25],
    [316, 100.25],
    [180, 399.75],
    [316, 399.75],
  ]) {
    const i = pixel(x, y);
    const direction = x < 248 ? 1 : -1;
    const shift = direction * (hue(near, i) - hue(swapped, i));
    assert.ok(shift > 28, 'neighbouring colours mixed at ' + [dpr, x, y, shift]);
    for (let c = i; c < i + 3; c++) {
      assert.ok(Math.abs(far.data[c] - distant.data[c]) <= 2, 'distant colour at ' + [dpr, x, y]);
    }
  }
  await page.evaluate(() => {
    slot.style.background = '';
    base.style.boxShadow = '';
  });
}

async function lifecycle(page) {
  const state = await page.evaluate(async () => {
    const pane = material.host;
    const geometry = () => {
      const a = pane.getBoundingClientRect(),
        b = optics.getBoundingClientRect();
      return (
        ['x', 'y', 'width', 'height'].every((k) => a[k] === b[k]) &&
        getComputedStyle(pane).zIndex === getComputedStyle(optics).zIndex
      );
    };
    const vectorWidth = async () => {
      await settle();
      const img = new Image();
      img.src = optics.querySelector('feImage').getAttribute('href');
      await img.decode();
      return img.naturalWidth;
    };
    const widths = [await vectorWidth()];
    pane.classList.add('sharp');
    widths.push(await vectorWidth());
    pane.classList.remove('sharp');
    slot.style.setProperty('--lg-blur-scale', '.5');
    widths.push(await vectorWidth());
    slot.style.removeProperty('--lg-blur-scale');
    widths.push(await vectorWidth());
    const mask = optics.style.getPropertyValue('--lg-panel-mask');
    if (!mask || !getComputedStyle(pane).backdropFilter.includes('liquid-optics-'))
      throw Error('Missing real panel optics');
    for (const y of [214, 415, 0]) {
      pane.scrollTop = y;
      await settle();
      if (
        !geometry() ||
        pane.scrollTop !== y ||
        mask !== optics.style.getPropertyValue('--lg-panel-mask')
      )
        throw Error('Scrolling moved or regenerated the border');
    }
    pane.classList.add('covered');
    await settle();
    const hidden = getComputedStyle(optics).visibility === 'hidden';
    pane.classList.remove('covered');
    pane.classList.add('gutter');
    pane.style.opacity = '0';
    await settle();
    // A transparent border also exercises this in headless processes
    // with overlay or hidden scrollbars that reserve no gutter.
    const image = optics.querySelector('feImage');
    const outer =
      pane.clientWidth < pane.offsetWidth &&
      +image.getAttribute('width') === pane.offsetWidth &&
      +image.getAttribute('height') === pane.offsetHeight &&
      geometry();
    const faded = getComputedStyle(optics).opacity === '0';
    pane.style.removeProperty('opacity');
    pane.classList.remove('gutter');
    pane.replaceChildren();
    await settle();
    const empty = !pane.clientWidth && !optics.clientWidth && optics.hidden;
    fill();
    await settle();
    other.append(pane);
    await settle();
    const moved = other.contains(optics) && !optics.hidden && geometry() && material === kit.get(pane);
    pane.style.width = '271px';
    pane.style.left = '58px';
    pane.style.zIndex = '7';
    await settle();
    const aligned = geometry() && optics.clientWidth === 271;
    // Appending the host after its existing anchor layer invalidates the
    // CSS anchor lookup even when the containing block hasn't changed.
    other.append(pane);
    await settle();
    const reordered = geometry();
    pane.remove();
    await settle();
    const restored =
      !kit.get(pane) &&
      !optics.isConnected &&
      !pane.classList.contains('lg-panel') &&
      pane.style.anchorName === '--authored' &&
      pane.style.getPropertyValue('--lg-panel-span') === '6px' &&
      !pane.hasAttribute('data-lg-theme') &&
      pane.childElementCount === 1;
    kit.destroy();
    const { GlassPanel } = await import('/src/liquid-glass.js');
    const detached = document.createElement('aside');
    detached.style.cssText = 'anchor-name:--original;width:80px;height:90px';
    const panel = new GlassPanel(detached);
    slot.append(detached);
    panel.refresh();
    await settle();
    const mounted =
      getComputedStyle(detached).anchorName.startsWith('--original, ') &&
      slot.querySelector('.lg-panel-optics')?.offsetWidth === detached.offsetWidth;
    panel.destroy();
    const unmounted =
      detached.style.anchorName === '--original' && !slot.querySelector('.lg-panel-optics');
    // With no scene to bend a panel needs neither SVG nodes nor a blur
    // observer. Match the full lens's mask even across a resize and a
    // change to an enclosing material, then restore the author's styles.
    detached.style.setProperty('--lg-panel-field', 'blur(2px)');
    const fixed = new GlassPanel(detached, { refraction: 0 });
    const rim = slot.querySelector('.lg-panel-optics');
    const original = rim.style.getPropertyValue('--lg-panel-mask');
    const rimOnly =
      !rim.childElementCount &&
      original.startsWith('url(') &&
      getComputedStyle(detached).backdropFilter.startsWith('blur(18px)') &&
      getComputedStyle(rim, '::before').backdropFilter !== 'none';
    slot.style.setProperty('--lg-blur-scale', '.5');
    detached.style.width = '147px';
    await settle();
    const resizedMask = rim.style.getPropertyValue('--lg-panel-mask');
    const resized =
      !rim.childElementCount &&
      rim.offsetWidth === 147 &&
      resizedMask !== original &&
      getComputedStyle(detached).backdropFilter.startsWith('blur(9px)');
    fixed.destroy();
    const released =
      !rim.isConnected && detached.style.getPropertyValue('--lg-panel-field') === 'blur(2px)';
    const lens = new GlassPanel(detached, { refraction: 12 });
    const full = slot.querySelector('.lg-panel-optics');
    const sameRim =
      full.style.getPropertyValue('--lg-panel-mask') === resizedMask &&
      +full.querySelector('feDisplacementMap').getAttribute('scale') === 2 * 12;
    lens.destroy();
    slot.style.removeProperty('--lg-blur-scale');
    return {
      rimOnly,
      resized,
      released,
      sameRim,
      widths,
      hidden,
      outer,
      faded,
      empty,
      moved,
      aligned,
      reordered,
      restored,
      mounted,
      unmounted,
    };
  });
  const { widths, ...checks } = state;
  assert.deepEqual(widths, [96, 240, 150, 96]);
  for (const [key, ok] of Object.entries(checks)) assert.ok(ok, key);
}

const { url, server } = await serve();
try {
  // Match compositor and page scales. Emulating only the page at 175%
  // resamples a two-pixel edge into three pixels in the captured frame.
  for (const dpr of [1, 1.25, 1.5, 1.75, 2]) {
    await browsers(
      async (browser, name) => {
        const page = await browser.newPage({
          viewport: { width: 500, height: 500 },
          deviceScaleFactor: dpr,
        });
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        try {
          await prepare(page, url);
          const arc = await reflect(page, dpr);
          await localColours(page, dpr);
          await page.emulateMedia({ contrast: 'more' });
          assert.deepEqual(
            await page.evaluate(() => [
              getComputedStyle(pane).backdropFilter,
              getComputedStyle(optics, '::before').content,
              getComputedStyle(optics, '::after').content,
            ]),
            ['none', 'none', 'none']
          );
          await page.keyboard.press('Tab');
          assert.equal(
            await page.evaluate(
              () =>
                pane.matches(':focus-visible') &&
                Math.round(parseFloat(getComputedStyle(pane).outlineWidth) * devicePixelRatio)
            ),
            Math.floor(2 * dpr)
          );
          await page.emulateMedia({ contrast: 'no-preference' });
          if (dpr === 1) await lifecycle(page);
          assert.deepEqual(errors, []);
          console.log(name, 'persistent panel DPR', dpr, arc);
        } finally {
          await page.close();
        }
      },
      ['--force-device-scale-factor=' + dpr]
    );
  }
} finally {
  server.close();
}
