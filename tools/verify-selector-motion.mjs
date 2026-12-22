import assert from 'node:assert/strict';
import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';

const { server, url } = await serve();
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({
      viewport: { width: 1120, height: 850 },
      colorScheme: 'dark',
      hasTouch: true,
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(6500);
    await page.goto(url + '/test/blank.html');
    await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
    await page.addStyleTag({
      content: 'body{display:grid;gap:60px;margin:84px 250px;background:#181920;color:white}',
    });
    const start = Date.UTC(2026, 11, 21);
    await page.clock.install({ time: new Date(start) });
    await page.clock.pauseAt(new Date(start + 2048));
    await page.evaluate(async () => {
      const { enhance } = await import('/src/liquid-glass.js');
      document.body.className = 'lg-ui';
      document.body.dataset.theme = 'dark';
      const labels = '<button>Day</button><button>Month</button><button>Year</button>';
      document.body.innerHTML = `
        <div data-lg="tabs" class="lg-tabs">${labels}</div>
        <div data-lg="segment">${labels}</div>
        <div class="lg-slider-row">
          <svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="6"/></svg>
          <input data-lg="slider" type="range" value="50">
          <svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="9"/></svg>
        </div>
        <button class="lg-action" data-primary>Save</button>`;
      window.ui = enhance();
      window.events = [];
      document.addEventListener('glassselect', (e) => events.push(e.detail.index));
      window.commits = 0;
      window.range = document.querySelector('input');
      range.addEventListener('change', () => commits++);
      window.snap = (el) => {
        const item = ui.get(el);
        const lens = item.lens.getBoundingClientRect();
        const button = item.buttons[1].getBoundingClientRect();
        const optical = item.lens.querySelector('feComposite[in2="rest0"]');
        const source = item.buttons[item.selected].getBoundingClientRect();
        return {
          from: lens.x + lens.width / 2 - source.x - source.width / 2,
          selected: item.selected,
          center: lens.x + lens.width / 2 - button.x - button.width / 2,
          pos: item.position.x,
          marked: item.marked,
          zoom: button.width / item.buttons[0].getBoundingClientRect().width,
          verticalZoom: button.height / item.buttons[0].getBoundingClientRect().height,
          fill: getComputedStyle(el, '::before').transform,
          light: getComputedStyle(el, '::after').transform,
          material: item.plate && getComputedStyle(item.plate.root).transform,
          phase: optical ? Number(optical.getAttribute('k3')) : null,
          pressure: item.pressure.x,
        };
      };
    });
    const advance = (ms) => page.clock.runFor(ms);
    await page.evaluate(async () => {
      const { GlassSegment } = await import('/src/liquid-glass.js');
      const menu = document.createElement('div');
      menu.hidden = true;
      menu.innerHTML = '<div><button>A</button><button>B</button><button>C</button></div>';
      document.body.append(menu);
      window.pendingSegment = new GlassSegment(menu.firstElementChild);
      pendingSegment.select(2, { silent: true });
    });
    await advance(80);
    assert.deepEqual(
      await page.evaluate(() => {
        const s = pendingSegment;
        s.host.parentElement.hidden = false;
        s.refresh();
        const result = [
          s.selected,
          s.position.x,
          s.droplet.strain,
          s.host.querySelectorAll('[k2=NaN],[k3=NaN]').length,
        ];
        const wrapper = s.host.parentElement;
        s.destroy();
        wrapper.remove();
        return result;
      }),
      [2, 2, 0, 0]
    );
    const center = (b) => b.x + b.width / 2;
    await advance(320);
    for (const type of ['tabs', 'segment']) {
      const rail = page.locator('[data-lg="' + type + '"]');
      await compareTapAndDrag(page, rail, 1);
      await compareTapAndDrag(page, rail, 2);
    }
    for (const dir of ['ltr', 'rtl']) {
      for (const type of ['tabs', 'segment']) {
        const rail = page.locator('[data-lg="' + type + '"]');
        await rail.evaluate((el, d) => {
          el.dir = d;
          ui.get(el).refresh();
          ui.get(el).select(0);
        }, dir);
        await advance(640);
        const b = await rail.locator('button').nth(1).boundingBox();
        const y = b.y + b.height / 2;
        const x = b.x + 0.88 * b.width;
        await page.mouse.move(x, y);
        await page.mouse.down();
        const down = await rail.evaluate((el) => snap(el));
        assert.equal(down.pos, 0, 'pressing a different slot must not teleport the lens');
        assert(Math.abs(down.from) < 0.1, JSON.stringify(down));
        await page.mouse.move(x - 1, y + 1);
        await advance(64);
        const crossing = await rail.evaluate((el) => snap(el));
        assert(
          crossing.pos > 0.08 && crossing.pos < 0.92 && crossing.pressure > 0.5,
          JSON.stringify(crossing)
        );
        assert.equal(crossing.selected, 0, 'the press has not committed yet');
        await advance(386);
        const pressed = await rail.evaluate((el) => snap(el));
        assert(Math.abs(pressed.center) < 0.1, JSON.stringify(pressed));
        assert(Math.abs(pressed.zoom - (type === 'tabs' ? 1.155 : 1)) < 0.005, JSON.stringify(pressed));
        assert(Math.abs(pressed.verticalZoom - pressed.zoom) < 0.005, JSON.stringify(pressed));
        if (type === 'tabs') {
          assert.notEqual(pressed.fill, 'none');
          assert.equal(pressed.fill, pressed.material);
          assert.equal(pressed.light, pressed.material);
        }
        // The radii now follow the travelling droplet's strain as well as
        // its lift. Once the strain has settled only the raised map is used.
        await advance(1650);
        const rested = await rail.evaluate((el) => snap(el));
        assert(rested.phase < 0.001, JSON.stringify(rested));
        if (type === 'tabs') {
          // A shallow vertical pull inside the hit area should move the
          // glass and selector together, without disturbing the hit box.
          const bounds = await rail.boundingBox();
          await page.mouse.move(x, y - b.height * 0.35);
          await advance(240);
          const travel = await rail.evaluate((el) => {
            const item = ui.get(el);
            const mid = (n) => {
              const b = n.getBoundingClientRect();
              return b.y + b.height / 2;
            };
            return [mid(item.plate.root) - mid(el), mid(item.inset) - mid(item.lens)];
          });
          assert(
            travel[0] < -0.3 && travel[0] > -4 && Math.abs(travel[1]) < 0.05,
            JSON.stringify(travel)
          );
          assert.deepEqual(await rail.boundingBox(), bounds);
          await page.mouse.move(x, y);
          await advance(320);
        }
        const last = await rail.locator('button').nth(2).boundingBox();
        await page.mouse.move(center(last), y, { steps: 12 });
        await advance(1680);
        assert.equal((await rail.evaluate((el) => snap(el))).marked, 2);
        if (type === 'tabs') {
          const error = await rail.evaluate((el) => {
            const item = ui.get(el);
            const lens = item.lens.getBoundingClientRect();
            const plate = item.plate.root.getBoundingClientRect();
            const cap = (r) => (el.dir === 'rtl' ? r.left + r.height / 2 : r.right - r.height / 2);
            return Math.abs(cap(lens) - cap(plate));
          });
          assert(error < 0.2, 'Raised selector caps differ by ' + error + ' CSS px');
        }
        await page.mouse.up();
        await advance(type === 'tabs' ? 80 : 48);
        const mid = await rail.evaluate((el) => snap(el));
        assert(mid.phase > 0 && mid.phase < 1, JSON.stringify(mid));
        await advance(1056);
        assert.equal(await rail.evaluate((el) => ui.get(el).selected), 2);
        assert.equal(await rail.evaluate((el) => el.style.getPropertyValue('--lg-rail-transform')), '');
        assert.equal(await rail.evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
        // A down/up in the same frame must still show a complete crossing.
        const first = await rail.locator('button').first().boundingBox();
        await page.evaluate(() => {
          events.length = 0;
        });
        await page.mouse.click(center(first), y);
        const click = await rail.evaluate((el) => snap(el));
        assert.equal(click.pos, 2);
        assert.equal(click.selected, 0);
        await advance(64);
        const halfway = await rail.evaluate((el) => snap(el));
        assert(
          halfway.pos > 0.35 && halfway.pos < 1.8 && halfway.pressure > 0.5,
          JSON.stringify(halfway)
        );
        await advance(120);
        const landing = await rail.evaluate((el) => snap(el));
        assert(landing.pos < 0.08 && landing.pressure > 0.9, JSON.stringify(landing));
        await advance(840);
        assert.deepEqual(await page.evaluate(() => events), [0]);
        // Reverse midway through a second click. The first pose of the
        // new animation must match the last pose of the previous one.
        await page.mouse.click(center(last), y);
        await advance(64);
        const before = await rail.evaluate((el) => snap(el));
        assert(before.pos > 0.2 && before.pos < 1.8);
        await page.mouse.click(center(first), y);
        const after = await rail.evaluate((el) => snap(el));
        assert.equal(after.pos, before.pos);
        assert.equal(after.pressure, before.pressure);
        await advance(1100);
        const stopped = await rail.evaluate((el) => snap(el));
        assert.equal(stopped.pos, 0);
        assert.equal(stopped.pressure, 0);
        assert.deepEqual(await page.evaluate(() => events), [0, 2, 0]);
        // Sample the actual solid background on both sides of the
        // material hand-off. A canned bounce also fires after a pause.
        const release = async (steps) => {
          await page.mouse.move(center(first), y);
          await page.mouse.down();
          await advance(650);
          for (let i = 1; i <= steps; ++i) {
            await page.mouse.move(center(first) + ((center(last) - center(first)) * i) / steps, y);
            if (steps > 1) await advance(16);
          }
          await rail.evaluate((el) => {
            const s = ui.get(el);
            window.samples = [];
            events.length = 0;
            s.onPaint = () => {
              const solid = s.inset.getBoundingClientRect();
              const lens = s.lens.getBoundingClientRect();
              samples.push({
                width: solid.width / s.restW,
                height: solid.height / s.restH,
                solid: +s.inset.style.opacity === 1 && +s.lens.style.opacity === 0,
                dx: solid.x + solid.width / 2 - lens.x - lens.width / 2,
                dy: solid.y + solid.height / 2 - lens.y - lens.height / 2,
              });
            };
          });
          await page.mouse.up();
          await advance(1520);
          return rail.evaluate((el) => {
            const s = ui.get(el);
            delete s.onPaint;
            return { samples, events, active: !!s.frame };
          });
        };
        const still = await release(0);
        assert(still.samples.length && still.samples.every((f) => Math.abs(f.height - 1) < 0.001));
        assert.deepEqual(still.events, []);
        for (const steps of [5, 1]) {
          if (steps === 1) {
            await rail.evaluate((el) => ui.get(el).select(0));
            await advance(960);
          }
          const { samples, events, active } = await release(steps);
          assert.deepEqual(events, [2]);
          assert.equal(active, false);
          const from = samples.findIndex((f) => f.solid);
          assert(from > 0);
          const solid = samples.slice(from);
          for (const frame of samples) {
            assert(Math.abs(frame.dx) < 0.05 && Math.abs(frame.dy) < 0.05, JSON.stringify(frame));
            assert(Math.abs(frame.width - 1 + 0.82 * (frame.height - 1)) < 0.001, JSON.stringify(frame));
          }
          assert(solid.every((f) => f.solid));
          const strain = solid.map((f) => (1 - f.height) * (dir === 'rtl' ? -1 : 1));
          const trough = Math.min(...strain);
          const peak = Math.max(...strain.slice(strain.indexOf(trough)));
          assert(
            trough < -0.005 && peak > 0.001 && peak < -trough / 2,
            JSON.stringify({ type, dir, steps, trough, peak })
          );
          assert(Math.abs(strain.at(-1)) < 0.0001);
        }
      }
    }
    const slider = page.locator('input');
    const row = page.locator('.lg-slider-row');
    const ends = await row.locator(':scope > svg').all();
    const first = await ends[0].boundingBox(),
      last = await ends[1].boundingBox();
    for (const dir of ['ltr', 'rtl']) {
      for (const side of [-1, 1]) {
        await page.evaluate((d) => {
          range.dir = d;
          range.value = 50;
          ui.get(range).layout();
          ui.get(range).refresh();
          commits = 0;
        }, dir);
        await advance(860);
        const b = await slider.boundingBox();
        const y = b.y + b.height / 2;
        await page.mouse.move(center(b), y);
        await page.mouse.down();
        await advance(380);
        const end = center(b) + side * (b.width / 2 - 24.75);
        await page.mouse.move(end, y, { steps: 8 });
        await advance(1080);
        const value = side * (dir === 'rtl' ? -1 : 1) > 0 ? 100 : 0;
        assert.equal(+(await slider.inputValue()), value);
        const knob = await page.locator('.lg-knob').boundingBox();
        const fill = await page.locator('.lg-track-fill').boundingBox();
        const tip = dir === 'rtl' ? fill.x : fill.x + fill.width;
        assert(
          Math.abs(tip - center(knob) - (side * (knob.width - knob.height)) / 2) < 0.6,
          JSON.stringify({ knob, fill, tip, side, dir })
        );
        assert.equal(await page.evaluate(() => commits), 0);
        await page.mouse.move(end + side * 105, y);
        await advance(240);
        const left = await ends[0].boundingBox(),
          right = await ends[1].boundingBox();
        const near = side > 0 ? right.x + right.width - last.x - last.width : first.x - left.x;
        const far = side > 0 ? left.x - first.x : right.x + right.width - last.x - last.width;
        assert(near > 10 && Math.abs(far) < 0.7, JSON.stringify({ near, far, side }));
        assert.equal(+(await slider.inputValue()), value);
        await page.mouse.up();
        await advance(1120);
        assert.equal(await page.evaluate(() => commits), 1);
        assert.equal(await row.evaluate((el) => el.getAnimations().length), 0);
        assert.deepEqual(await ends[0].boundingBox(), first);
        assert.deepEqual(await ends[1].boundingBox(), last);
      }
    }
    // Native values and events are immediate. The visual thumb and
    // rounded fill travel together, independent of how long a tap lasts.
    const readRange = () =>
      page.evaluate(() => {
        const item = ui.get(range);
        const fill = item.fill.getBoundingClientRect();
        const knob = item.thumb.getBoundingClientRect();
        return {
          x: item.position.x,
          lift: item.lift.x,
          target: item.target,
          gap: fill.right - (knob.x + knob.width / 2),
          commits,
          travelling: item.travelling,
          frame: !!item.raf,
        };
      });
    async function resetRange() {
      await page.evaluate(() => {
        range.dir = 'ltr';
        range.value = 10;
        ui.get(range).layout();
        ui.get(range).refresh();
        commits = 0;
      });
      // Start each run on a frame boundary. A 64 ms observation should
      // include four complete lift steps, even after irregular drag delays.
      const align = await page.evaluate(() => (16 - (performance.now() % 16)) % 16);
      await advance(1152 + align);
    }
    const b = await slider.boundingBox();
    const x = center(b),
      y = b.y + b.height / 2,
      to = x + 0.35 * b.width;
    for (const method of ['touch', 'click', 'hold']) {
      await resetRange();
      if (method === 'touch') await page.touchscreen.tap(to, y);
      else if (method === 'click') await page.mouse.click(to, y);
      else {
        await page.mouse.move(to, y);
        await page.mouse.down();
        await page.mouse.move(to - 1, y);
      }
      const start = await readRange();
      assert.equal(start.x, 0.1);
      assert(start.target > 0.8 && start.travelling);
      assert.equal(start.commits, method === 'hold' ? 0 : 1);
      await advance(64);
      const mid = await readRange();
      assert(
        mid.x > 0.29 && mid.x < 0.55 && mid.lift > 0.9 && mid.lift < 0.95 && Math.abs(mid.gap) < 0.15,
        JSON.stringify(mid)
      );
      if (method === 'hold') await page.mouse.up();
      await advance(128);
      const near = await readRange();
      assert(
        Math.abs(near.x - near.target) < 0.05 && near.lift > 0.95 && near.travelling,
        JSON.stringify(near)
      );
      await advance(1100);
      const done = await readRange();
      assert.equal(done.x, start.target);
      assert.equal(done.commits, 1);
      assert(!done.travelling && done.lift === 0 && !done.frame);
    }
    await resetRange();
    await page.mouse.click(to, y);
    await advance(64);
    const previous = await readRange();
    await page.mouse.click(x - 0.3 * b.width, y);
    const reversed = await readRange();
    assert.equal(reversed.x, previous.x);
    assert.equal(reversed.lift, previous.lift);
    assert(reversed.target < previous.x && reversed.travelling);
    await advance(1200);
    assert.equal((await readRange()).x, reversed.target);
    assert.equal((await readRange()).commits, 2);
    await resetRange();
    await page.mouse.move(to, y);
    await page.mouse.down();
    await advance(32);
    await page.mouse.move(x, y, { steps: 4 });
    await advance(80);
    const drag = await readRange();
    assert(
      !drag.travelling && Math.abs(drag.target - drag.x) < 0.01 && drag.commits === 0,
      JSON.stringify(drag)
    );
    await page.mouse.up();
    await advance(1150);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.mouse.click(to, y);
    const reduced = await readRange();
    assert(!reduced.frame && reduced.x === reduced.target && !reduced.travelling);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const plain = page.locator('.lg-action');
    const rect = await plain.boundingBox();
    await page.mouse.move(center(rect), rect.y + rect.height / 2);
    await page.mouse.down();
    await advance(176);
    assert.deepEqual(await plain.boundingBox(), rect);
    assert(
      await plain.evaluate(
        (el) =>
          getComputedStyle(el).filter.includes('brightness(0.82)') &&
          el.style.getPropertyValue('--lg-spot-mask').includes('rgb(0 0 0')
      )
    );
    await page.mouse.up();
    await advance(560);
    await page.evaluate(() => ui.destroy());
    assert.equal(await page.locator('[data-glass-selector],.lg-control,[data-lg-pulse]').count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      key,
      'matched click and drag, centred lift, rail lighting, live refraction, slider taps, retargeting, stops, overdrag and dark press OK'
    );
    await page.close();
  });
} finally {
  server.close();
}

// Normalised pointer path, sampled every 16 ms. This drag drives the lens
// through the same centres as a click, including the deceleration before
// release. Verify that match before comparing the two axes of the lens
// and the solid selection it leaves behind.
async function compareTapAndDrag(page, rail, target) {
  const path = [0.4204, 0.6319, 0.7348, 0.8427, 0.8962, 0.9435, 0.9661, 0.9841, 0.9919, 0.9977, 1, 1, 1];
  const run = async (drag) => {
    await rail.evaluate((el) => ui.get(el).select(0, { silent: true }));
    await page.clock.runFor(1536);
    const [start, end, y] = await rail.evaluate((el, target) => {
      const s = ui.get(el);
      const { x, y, width, height } = el.getBoundingClientRect();
      const left = x + (width - (s.buttons.length - 1) * s.pitch) / 2;
      const t0 = performance.now();
      window.trail = [];
      s.onPaint = () => {
        const t = performance.now() - t0;
        if (!t || t > 640) return;
        const lens = s.lens.getBoundingClientRect(),
          fill = s.inset.getBoundingClientRect();
        trail.push({
          t,
          x: lens.x + lens.width / 2,
          w: lens.width,
          h: lens.height,
          sx: fill.width / s.restW,
          sy: fill.height / s.restH,
        });
      };
      return [left, left + target * s.pitch, y + height / 2];
    }, target);
    if (drag) {
      await page.mouse.move(start, y);
      await page.mouse.down();
      for (const u of path) {
        // Use the raised rail's coordinate system, like an actual finger.
        const [x1, x2] = await rail.evaluate(
          (el, end) =>
            [0, end].map((i) => {
              const r = ui.get(el).buttons[i].getBoundingClientRect();
              return r.x + r.width / 2;
            }),
          target
        );
        await page.mouse.move(x1 + (x2 - x1) * u, y);
        await page.clock.runFor(16);
      }
      await page.mouse.up();
    } else await page.mouse.click(end, y);
    await page.clock.runFor(1536);
    return rail.evaluate((el) => {
      delete ui.get(el).onPaint;
      return trail;
    });
  };
  const tap = await run(false);
  const drag = await run(true);
  assert(tap.length >= 39);
  assert.deepEqual(
    tap.map((f) => f.t),
    drag.map((f) => f.t)
  );
  const error = (field) => Math.max(...tap.map((f, i) => Math.abs(f[field] - drag[i][field])));
  const peak = (frames) => Math.max(...frames.map((f) => Math.abs(1 - f.sy)));
  const result = {
    target,
    x: error('x'),
    w: error('w'),
    h: error('h'),
    sx: error('sx'),
    sy: error('sy'),
    tap: peak(tap),
    drag: peak(drag),
  };
  assert(result.x < 1 && result.w < 1 && result.h < 1, JSON.stringify(result));
  assert(result.sx < 0.003 && result.sy < 0.003 && result.drag > 0.05, JSON.stringify(result));
}
