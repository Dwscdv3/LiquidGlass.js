import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';

// Average concentric bands without the glyph or the one-pixel specular rim.
// Directional highlights should cancel out, a radial wash will not.
async function checkPrimary(button) {
  const hide = await button.page().addStyleTag({
    content: '.lg-sheet-header [data-primary] svg {visibility:hidden}',
  });
  try {
    const { data, width, height } = PNG.sync.read(await button.screenshot({ caret: 'initial' }));
    const band = (lo, hi, pixels = data) => {
      const sums = [0, 0, 0];
      let count = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const r = Math.hypot((2 * x + 1) / width - 1, (2 * y + 1) / height - 1);
          if (r < lo || r > hi) continue;
          count++;
          for (let c = 0; c < 3; c++) sums[c] += pixels[(y * width + x) * 4 + c];
        }
      }
      return sums.map((sum) => Math.round(sum / count));
    };
    const inside = band(0.1, 0.5);
    const outside = band(0.78, 0.87);
    const result = JSON.stringify({ inside, outside });
    assert.ok(inside[2] - inside[0] > 90, result);
    assert.ok(
      inside.every((v, i) => Math.abs(v - outside[i]) < 10),
      result
    );

    // Vary the control density and the surface directly behind the button.
    // Sample the face, excluding the antialiased rim, with the glyph still hidden.
    const sample = async (level, disabled) => {
      const style = await button.evaluate(
        (el, [level, disabled]) => {
          const bar = el.closest('.lg-sheet-header');
          bar.setAttribute('data-lg-tint', '');
          bar.style.setProperty('--lg-tint', level);
          bar.style.background = level ? 'white' : 'black';
          el.disabled = disabled;
          const ordinary = bar.querySelector('button:not([data-primary]) [data-glass-tint]');
          const face = getComputedStyle(el.querySelector('[data-glass-tint]'));
          const ctx = document.createElement('canvas').getContext('2d');
          ctx.fillStyle = face.backgroundColor;
          ctx.fillRect(0, 0, 1, 1);
          return {
            ordinary: getComputedStyle(ordinary).opacity,
            alpha: ctx.getImageData(0, 0, 1, 1).data[3] * face.opacity * getComputedStyle(el).opacity,
          };
        },
        [level, disabled]
      );
      const image = PNG.sync.read(await button.screenshot({ caret: 'initial' }));
      assert.equal(style.alpha, 255, 'Done fill and both opacity values must be fully opaque');
      // The GPU may dither individual pixels by one step. Compare the whole face.
      return { ordinary: style.ordinary, rgb: band(0, 0.87, image.data) };
    };
    try {
      for (const disabled of [false, true]) {
        const clear = await sample(0, disabled);
        const dense = await sample(1, disabled);
        assert.notEqual(clear.ordinary, dense.ordinary);
        assert.deepEqual(clear.rgb, dense.rgb, 'Done fill must stay opaque at both density limits');
        assert.ok(clear.rgb[2] > clear.rgb[0] + 50);
      }
    } finally {
      await button.evaluate((el) => {
        const bar = el.closest('.lg-sheet-header');
        bar.removeAttribute('data-lg-tint');
        bar.style.removeProperty('--lg-tint');
        bar.style.removeProperty('background');
        el.disabled = false;
      });
    }
  } finally {
    await hide.evaluate((el) => el.remove());
  }
}

const { server, url } = await serve();
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({
      viewport: { width: 1024, height: 720 },
      reducedMotion: 'reduce',
      colorScheme: 'light',
    });
    page.setDefaultTimeout(3200);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '/test/blank.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.addStyleTag({ content: '#editor {width: 580px;} #filler {height: 1200px;}' });
    const ready = () =>
      page.evaluate(
        () =>
          new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      );
    const layout = async () => {
      await ready();
      const box = await page.evaluate(() => {
        const dialog = panel.host;
        const header = dialog.querySelector('.lg-sheet-header');
        const rect = (node) => node.getBoundingClientRect();
        const r = rect(dialog);
        const t = rect(header.querySelector('h2'));
        const buttons = [...header.querySelectorAll('button')].filter((b) => b.offsetWidth).map(rect);
        const radius = parseFloat(getComputedStyle(dialog).getPropertyValue('--lg-panel-radius'));
        const a = buttons.at(0),
          b = buttons.at(-1);
        const unit = +getComputedStyle(dialog).getPropertyValue('--lg-scale');
        const rail = dialog.querySelector('.lg-scrollbar');
        return {
          centered:
            Math.abs(r.left + r.right - innerWidth) <= 1 &&
            Math.abs(r.top + r.bottom - innerHeight) <= 1,
          title:
            Math.abs(t.left + t.right - r.left - r.right) <= 1 &&
            buttons.every((x) => x.right <= t.left || x.left >= t.right),
          inset: [
            a.left - r.left + a.width / 2,
            r.right - b.right + b.width / 2,
            a.top - r.top + a.height / 2,
          ].every((x) => Math.abs(x - radius) < 1),
          gap: [...header.querySelectorAll('.lg-sheet-actions')].every((group) => {
            const pair = [...group.children].filter((b) => b.offsetWidth).map(rect);
            return pair.length < 2 || pair[1].left - pair[0].right === Math.round(10 * unit);
          }),
          room: rect(header).bottom < rect(dialog.querySelector('input')).top,
          track:
            !rail ||
            (rect(rail).top >= rect(header).bottom - 1 && rect(rail).bottom <= r.bottom - radius + 1),
          top: rect(header).top,
          width: r.width,
          height: r.height,
          buttons: buttons.length,
        };
      });
      for (const name of ['centered', 'title', 'inset', 'gap', 'track'])
        assert.ok(box[name], name + ' ' + JSON.stringify(box));
      assert.equal(box.width, 580);
      return box;
    };
    for (const [form, gradient] of [
      [false, true],
      [true, true],
      [true, false],
    ]) {
      await page.evaluate(
        async ([form, gradient]) => {
          const { GlassDialog, GlassButton } = await import('/src/liquid-glass.js');
          const close =
            '<button aria-label="关闭" type="button" data-lg="button" data-lg-icon="close" data-lg-dismiss="cancel"></button>';
          const done =
            '<button aria-label="确定" data-lg="button" data-lg-icon="done" value="save" data-primary></button>';
          const extra =
            '<button type="button" aria-label="更多" data-lg="button" data-lg-icon="forward"></button>';
          const title = '<h2 id="title">编辑相册</h2>';
          const header = form
            ? '<div class="lg-sheet-actions">' +
              close +
              extra +
              '</div>' +
              title +
              '<div class="lg-sheet-actions">' +
              extra +
              done +
              '</div>'
            : close + title + done;
          const fields =
            '<header class="lg-sheet-header">' +
            header +
            '</header><div class="lg-text lg-control"><span>标签</span><input autofocus placeholder="山与海"></div>' +
            '<div id="filler"></div><input class="lg-text" id="last" placeholder="标题">';
          document.body.innerHTML =
            '<button id="from" data-lg-theme="dark">打开</button>' +
            '<dialog id="editor" class="lg-ui" aria-labelledby="title">' +
            (form ? '<form method="dialog">' + fields + '</form>' : fields) +
            '</dialog>';
          const dialog = document.querySelector('dialog');
          window.original = [...dialog.childNodes];
          if (!gradient) {
            dialog.style.setProperty('--lg-scale', 1);
            document.getElementById('from').dataset.lgTheme = 'light';
          }
          window.panel = new GlassDialog(dialog, { kind: 'panel', edge: gradient ? 'gradient' : false });
          window.controls = [...dialog.querySelectorAll('[data-lg=button]')].map(
            (b) => new GlassButton(b)
          );
          panel.show(document.querySelector('#from'));
        },
        [form, gradient]
      );
      const header = page.locator('.lg-sheet-header');
      const port = page.locator('.lg-sheet-scroll');
      assert.equal(await page.locator('.lg-grip').count(), 0);
      assert.equal(await port.count(), 1);
      assert.ok(await page.locator('input[autofocus]:focus').count());
      await page.locator('.lg-scrollbar').waitFor();
      const initial = await layout();
      assert.equal(initial.buttons, form ? 4 : 2);
      assert.ok(initial.room);
      const fields = await page.evaluate(() => {
        const first = document.querySelector('input[autofocus]');
        const last = document.getElementById('last');
        const color = (el) => getComputedStyle(el, '::placeholder').color;
        return {
          theme: controls[0].glass.state.theme,
          shadows: controls.map(({ glass }) => getComputedStyle(glass.root).boxShadow),
          ink: color(first) === color(last),
          single: getComputedStyle(first).backgroundColor === 'rgba(0, 0, 0, 0)',
          fill: getComputedStyle(first.parentElement).backgroundColor,
        };
      });
      assert.equal(fields.theme, gradient ? 'dark' : 'light');
      // Both ends use the same single cast, including the tinted primary button.
      assert.equal(new Set(fields.shadows).size, 1);
      const [shadow] = fields.shadows;
      assert.doesNotMatch(shadow, /px, /);
      assert.match(shadow, gradient ? /0px 9px 28px -7px$/ : /0px 6px 21px/);
      if (form) await checkPrimary(header.locator('[data-primary]'));
      assert.ok(fields.ink && fields.single, JSON.stringify(fields));
      if (form) {
        await header
          .locator('button')
          .nth(1)
          .evaluate((b) => (b.hidden = true));
        assert.equal((await layout()).buttons, 3);
        await header.locator('h2').evaluate((h) => (h.textContent = h.textContent.repeat(12)));
        await layout();
      }
      const edge = header.locator('.lg-scroll-edge[data-style=gradient]');
      assert.equal(await edge.count(), Number(gradient));
      assert.ok(await edge.isHidden());
      await port.hover();
      await page.mouse.wheel(0, 360);
      await page.waitForFunction(() => document.querySelector('.lg-sheet-scroll').scrollTop > 0);
      if (gradient) await edge.waitFor();
      assert.equal((await layout()).top, initial.top);
      assert.equal(await page.locator('dialog').evaluate((d) => d.scrollTop), 0);
      await page.locator('#last').focus();
      assert.equal(
        await page.locator('#last').evaluate((el) => getComputedStyle(el).backgroundColor),
        fields.fill
      );
      await page.keyboard.press('Shift+Tab');
      assert.equal(await page.locator('input[autofocus]:focus').count(), 1);
      await edge.waitFor({ state: 'hidden' });
      assert.ok((await layout()).room);
      await page.locator('#filler').evaluate((el) => (el.hidden = true));
      await page.locator('.lg-scrollbar').waitFor({ state: 'detached' });
      const short = await layout();
      assert.ok(short.height < initial.height / 2 && short.room);
      if (form) await header.locator('[data-primary]').click();
      else await page.keyboard.press('Escape');
      await page.locator('dialog').waitFor({ state: 'hidden' });
      assert.equal(
        await page.locator('dialog').evaluate((d) => d.returnValue),
        form ? 'save' : 'cancel'
      );
      assert.equal(await page.locator('#from:focus').count(), 1);
      assert.ok(
        await page.evaluate(() => {
          panel.show();
          panel.destroy();
          controls.forEach((b) => b.destroy());
          const dialog = document.querySelector('dialog');
          return (
            !dialog.open &&
            dialog.childNodes.length === original.length &&
            original.every((node, i) => node === dialog.childNodes[i])
          );
        })
      );
      assert.equal(
        await page
          .locator('.lg-scroll-edge,.lg-sheet-scroll,.lg-scrollbar,[data-lg-scroll-overlay]')
          .count(),
        0
      );
    }
    await page.close();
    assert.deepEqual(errors, []);
    console.log(key, 'centered panel header, actions, scroll, focus and teardown OK');
  });
} finally {
  server.close();
}
