// Headed, isolated browser profile. No user profile or desktop access.
import { chromium } from 'playwright';
import { randomBytes } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { writeFile } from 'node:fs/promises';
import { serve } from './serve.mjs';
const { url, server } = await serve();
const channel = process.argv[2] ?? 'chrome';
const experiments = process.argv[3] === 'experimental';
const rim = process.argv.includes('rim');
const colors = process.argv.includes('colors');
const mixed = process.argv.includes('mixed');
const probe = [
  'illumination',
  'press',
  'press-live',
  'ink-live',
  'press-range',
  'phone-levels',
  'light-levels',
  'phone-edge',
  'phone-panel',
  'press-carrier',
].find((name) => process.argv.includes(name));
const triple = probe === 'phone-edge' && process.argv.includes('3x');
const flag = '--enable-experimental-web-platform-features';
const token = randomBytes(16).toString('hex');
let browser;
try {
  browser = await chromium.launch({
    channel,
    headless: false,
    ignoreDefaultArgs: ['--force-color-profile=srgb'],
    args: [
      '--enable-automation',
      '--window-position=100,100',
      probe === 'light-levels' ? '--window-size=1230,510' : '--window-size=900,510',
      ...(triple ? ['--force-device-scale-factor=3'] : []),
      experiments ? flag : '--no-experiments',
    ],
  });
  const cdp = await browser.newBrowserCDPSession();
  const args = (await cdp.send('Browser.getBrowserCommandLine')).arguments;
  if (args.includes(flag) !== experiments) throw Error('Unexpected experiment setting');
  const page = await browser.newPage({ viewport: null });
  page.on('pageerror', (e) => console.error(e.message));
  // The first document can still report SDR until Windows assigns the
  // new window to a display. This probe needs the HDR output to calibrate.
  if (probe === 'light-levels') {
    await page.waitForFunction(() => matchMedia('(dynamic-range: high)').matches, undefined, {
      timeout: 5000,
    });
  }
  await page.goto(
    url +
      (probe
        ? '/test/' + probe + '.html' + (triple ? '?profile' : '')
        : rim
          ? '/test/rim.html'
          : colors
            ? '/test/colors.html' + (mixed ? '?mixed' : '')
            : '/test/levels.html')
  );
  await page.waitForFunction(() => window.result, undefined, { timeout: 8000 });
  const data = await page.evaluate((id) => {
    document.title = 'LiquidGlass-HDR-' + id;
    return window.result;
  }, token);
  data.channel = channel;
  data.experimentalPlatforms = args.includes(flag);
  data.noExperiments = args.includes('--no-experiments');
  data.css = await page.evaluate(() =>
    Object.fromEntries(
      [
        'color(rec2100-linear 4 4 4)',
        'color(rec2100-pq 0.72 0.72 0.72)',
        'hdr-color(white 0, white 2)',
        'color-hdr(white 0, white 2)',
      ].map((c) => [c, CSS.supports('color', c)])
    )
  );
  data.version = browser.version();
  console.log(data);
  await page.waitForTimeout(900);
  data.hdrAfter = await page.evaluate(() => matchMedia('(dynamic-range: high)').matches);
  console.log('HDR after paint', data.hdrAfter);
  const measure = (count, peaks = rim) =>
    JSON.parse(
      execFileSync(
        '.test-output/levels.exe',
        [token, String(count), ...(peaks ? ['peaks'] : data.rgb ? ['rgb'] : [])],
        { encoding: 'utf8' }
      )
    );
  const samples = (labels = data.labels, peaks) => {
    const values = measure(labels.length, peaks);
    return Object.fromEntries(labels.map((name, i) => [name, values[i]]));
  };
  const normalized = (values) => {
    const y = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return Object.fromEntries(
      Object.entries(values).map(([name, v]) => [name, +((100 * y(v)) / y(values.ref)).toFixed(3)])
    );
  };
  function calibrated(label, actual, target, slack = 0.13) {
    if (!Number.isFinite(actual) || Math.abs(actual - target) > slack * target)
      throw Error(
        label +
          ' expected ' +
          target +
          ' ± ' +
          Math.round(slack * 100) +
          '% relative to white 100, got ' +
          actual
      );
  }
  if (['phone-levels', 'phone-edge', 'ink-live', 'light-levels'].includes(probe)) {
    // WGC includes the title bar. Locate the fixed scanline in CSS pixels
    // using two opposite sRGB ramps and a white reference, independent of
    // the browser's chrome, DPI or the brightness of the test controls.
    await page.evaluate(() => {
      const bar = document.createElement('div');
      bar.id = 'registration';
      bar.style.cssText =
        'position:fixed;z-index:2147483647;left:3vw;right:3vw;top:calc(50% - 48px);height:96px;' +
        'background:linear-gradient(white,white) left/10% 100% no-repeat,' +
        'linear-gradient(black,white) left/50% 100% no-repeat,linear-gradient(white,black)';
      document.body.append(bar);
    });
    let up, down;
    for (let i = 0; i < 5; i++) {
      await page.waitForTimeout(300);
      const marker = samples(['ref', 'left', 'up', 'right', 'middle', 'third', 'down', 'last', 'tail']);
      const encoded = (v) => {
        const x = v[1] / marker.ref[1];
        return x < 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
      };
      up = encoded(marker.up);
      down = encoded(marker.down);
      if (Math.min(up, down) > 0.02 && Math.abs(up + down - 1) < 0.025) break;
      if (i === 4) throw Error('Could not locate the test row ' + JSON.stringify({ up, down, marker }));
    }
    data.scanlineOffset = +((up - down) * 48).toFixed(2);
    console.log('Scanline offset (CSS px)', data.scanlineOffset);
    await page.evaluate((offset) => {
      document.getElementById('registration').remove();
      window.registerInk?.();
      const style = document.querySelector('main').style;
      style.top = offset + 'px';
      style.bottom = -offset + 'px';
    }, data.scanlineOffset);
    await page.waitForTimeout(350);
  }
  if (probe === 'light-levels') {
    if (!data.hdrAfter || !data.enabled) throw Error('HDR light was not ready on all samples');
    // Five centre pixels for the surface, highest green across the cell
    // for the rim. Both captures are limited to our registered test window.
    data.rows = {};
    for (const background of ['#fff', '#eee', '#808080', '#333', '#1264cd', 'coast10', 'coast65']) {
      await page.evaluate((bg) => window.surface(bg), background);
      await page.waitForTimeout(500);
      const rgb = samples();
      const peaks = samples(data.labels, true);
      const peak = Object.fromEntries(
        Object.entries(peaks).map(([name, v]) => [name, +((100 * v) / peaks.ref).toFixed(2)])
      );
      const face = normalized(rgb);
      if (!(rgb.ref[1] > 0) || !(peaks.ref > 0) || !Number.isFinite(face.baseline))
        throw Error('White registration failed');
      if (background === '#fff') {
        for (const gain of [10, 15, 20])
          calibrated('white +' + gain, face['lift' + gain], 100 + gain, 0.01);
      }
      if (!(face.high < face.lift10 && face.lift10 < face.lift15 && face.lift15 < face.lift20))
        throw Error('Non-increasing gain on ' + background + ' ' + JSON.stringify(face));
      calibrated('ink on ' + background, face.ink20, face.ink, 0.02);
      data.rows[background] = { rgb, face, peak };
      console.log(background, face, peak);
    }
  } else if (triple) {
    await page.evaluate((y) => window.placeProfile(y), data.scanlineOffset);
    data.crest = {};
    const names = ['idle', 'symbol', 'flashTop', 'flashBottom', 'holdTop', 'holdBottom'];
    for (const kind of ['bare', 1224, 1244, 1264, 'current', 'second']) {
      await page.evaluate((phase) => {
        window.present(phase);
        window.shift(0, phase === 'bare');
      }, kind);
      await page.waitForTimeout(470);
      const { ref, profiles } = JSON.parse(
        execFileSync('.test-output/levels.exe', [token, '4', 'crests'], { encoding: 'utf8' })
      );
      const rows = (data.crest[kind] = { ref });
      for (const [i, name] of names.entries()) {
        if (kind !== 'bare' && kind !== 'current' && name !== 'symbol') continue;
        const samples = profiles[i];
        const sorted = [...samples].sort((a, b) => a - b);
        const percentile = (p) => {
          const x = (sorted.length - 1) * p,
            j = Math.floor(x);
          return +(sorted[j] + (x - j) * (sorted[Math.ceil(x)] - sorted[j])).toFixed(3);
        };
        rows[name] = {
          samples,
          levels: [0.5, 0.95, 1].map(percentile),
          above203: samples.filter((x) => x > 203).length,
        };
        console.log(kind, name, rows[name].levels, rows[name].above203);
      }
    }
  } else if (probe === 'phone-edge') {
    // Each cell presents one side of a blank control. These samples are
    // achromatic. Scan the green channel across a full physical pixel in
    // eight steps to avoid selecting the most favourable subpixel phase.
    data.scRGB = {};
    data.relative = {};
    for (const kind of ['bare', 'current']) {
      const rows = [];
      for (let i = 0; i < 8; i++) {
        await page.evaluate(([delta, bare]) => window.shift(delta, bare), [i / 8, kind === 'bare']);
        await page.waitForTimeout(175);
        const row = samples(data.labels, true);
        if (!(row.ref > 0)) throw Error('No white reference');
        rows.push(row);
      }
      data.scRGB[kind] = rows;
      data.relative[kind] = Object.fromEntries(
        data.labels.map((name) => {
          const values = rows.map((row) => (100 * row[name]) / row.ref).sort((a, b) => a - b);
          const triplet = [values[0], (values[3] + values[4]) / 2, values[7]];
          return [name, triplet.map((x) => +x.toFixed(3))];
        })
      );
      console.log(kind, data.relative[kind]);
    }
  } else if (probe === 'phone-levels') {
    data.scRGB = samples();
    data.faceLight = await page.evaluate(() => window.present(true));
    await page.waitForTimeout(450);
    data.faceCenter = normalized(samples(data.faces));
    data.strips = [];
    for (const y of [-1, 1]) {
      for (const x of [-1, 0, 1]) {
        await page.evaluate(([i, j]) => window.positionFaces(i, j), [x, y]);
        await page.waitForTimeout(220);
        const rgb = samples(data.faces);
        data.strips.push({ x, y, rgb, relative: normalized(rgb) });
      }
    }
    const median = (a) => {
      a.sort((a, b) => a - b);
      return (a[2] + a[3]) / 2;
    };
    for (const label of data.faces.slice(1, -1))
      data.scRGB[label] = [0, 1, 2].map((c) => median(data.strips.map(({ rgb }) => rgb[label][c])));
    data.labels.push(...data.faces.slice(1, -1));
    console.log('Face center', data.faceCenter);
    console.log(
      'Face strips',
      data.strips.map(({ relative }) => relative)
    );
  } else if (probe === 'phone-panel') {
    data.scRGB = {};
    data.relative = {};
    for (const state of [
      'idle',
      'burst',
      'hold',
      'iconBurst',
      'iconHold',
      'first',
      'selected',
      'clear',
    ]) {
      await page.evaluate((value) => window.present(value), state);
      await page.waitForTimeout(440);
      const pixels = samples();
      data.scRGB[state] = pixels;
      data.relative[state] = normalized(pixels);
    }
    console.log('Relative', data.relative);
    if (data.hdrAfter && data.light === 'avif') {
      const z = data.relative;
      for (const [name, burst, hold, other] of [
        ['text', 'burst', 'hold', 'icon'],
        ['icon', 'iconBurst', 'iconHold', 'text'],
      ]) {
        calibrated('idle ' + name, z.idle[name], 92);
        calibrated('clear ' + name, z.clear[name], 92);
        calibrated('burst ' + name, z[burst][name], 404);
        calibrated('hold ' + name, z[hold][name], 253);
        if (
          z[burst][other] >= z[burst][name] * 0.7 ||
          z[hold][other] >= z[hold][name] * 0.92 ||
          z[hold][other] <= z.idle[other] * 1.2
        )
          throw Error('Incorrect light falloff near ' + name);
      }
      calibrated('selected text', z.selected.text, 253);
      if (z.selected.glass <= z.hold.glass) throw Error('Selection is missing');
      for (const [state, row] of Object.entries(z)) {
        calibrated(state + ' outer', row.outside, 0.98, 0.15);
        if ((state !== 'selected' && row.glass > 5) || row.glass < 0.15)
          throw Error('Unexpected ' + state + ' fill ' + row.glass);
      }
    }
  } else if (probe === 'ink-live') {
    const box = await page.locator('#subject').boundingBox();
    const x = box.x + 26,
      y = box.y + box.height / 2;
    const frames = [];
    const rows = spawn('.test-output/levels.exe', [token, String(data.labels.length), 'ink'], {
      stdio: ['ignore', 'pipe', 'inherit'],
      windowsHide: true,
    });
    const reader = createInterface({ input: rows.stdout });
    try {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('No registered scanline')), 6600);
        rows.once('error', reject);
        rows.once('exit', (code) => {
          clearTimeout(timeout);
          reject(new Error('Ink scanline closed: ' + code));
        });
        reader.on('line', (s) => {
          const [ms, values] = JSON.parse(s);
          const mid = (values.length - 1) / 2;
          const rgb = {
            ref: values[0],
            near: values[mid - 3],
            middle: values[mid],
            far: values[mid + 3],
          };
          if (rgb.ref[1] < 0.2) return;
          frames.push({ ms, rgb, v: normalized(rgb) });
          clearTimeout(timeout);
          resolve();
        });
      });
      const marks = (data.events = {});
      const mark = async (name) => (marks[name] = await page.evaluate(() => Date.now()));
      const label = page.locator('#subject > [data-glass-content]');
      const stable = async (name) => {
        await mark(name);
        await page.waitForTimeout(340);
        await label.evaluate((el) => {
          el.style.opacity = '0';
        });
        await mark(name + 'Base');
        await page.waitForTimeout(270);
        await label.evaluate((el) => {
          el.style.opacity = '';
        });
        await mark(name + 'End');
        await page.waitForTimeout(215);
      };
      await page.mouse.move(x, y);
      await stable('hover');
      await page.mouse.down();
      await page.waitForFunction(() => Math.abs(glass.face?.[0] - (1 + 16 / 196)) < 0.00001);
      marks.down = await page.evaluate(() => window.down);
      await page.waitForTimeout(1530);
      await stable('hold');
      await page.mouse.move(x + 53, y);
      await page.waitForTimeout(295);
      await page.mouse.move(x, y);
      await page.waitForTimeout(460);
      await stable('returned');
      await page.mouse.up();
      await page.waitForFunction(() => !glass.face && !glass.host.querySelector('[data-lg-glyph]'));
      await stable('end');
      // A second contact shares the compositor's shader and glyph caches.
      // Use the same stationary pointer. Keep cold and warm timings separate.
      await page.mouse.down();
      marks.repeat = await page.evaluate(() => window.down);
      await page.waitForTimeout(1100);
      await mark('repeatEnd');
      await page.mouse.up();
      await page.waitForFunction(() => !glass.face && !glass.host.querySelector('[data-lg-glyph]'));
      data.frames = frames.map(({ ms, v }) => [ms - marks.down, v.near, v.middle, v.far]);
      await writeFile(
        '.test-output/' + channel + (experiments ? '-experimental' : '') + '-ink-trace.json',
        JSON.stringify(data)
      );
      const median = (start, stop) => {
        const group = frames
          .filter((f) => f.ms >= start && f.ms < stop)
          .sort((a, b) => a.v.near - b.v.near);
        if (!group.length)
          throw Error('Missing ' + (stop - start) + ' ms interval in ' + frames.length + ' scanlines');
        return group[Math.floor(group.length / 2)];
      };
      const states = (data.phases = {});
      for (const phase of ['hover', 'hold', 'returned', 'end']) {
        const active = median(marks[phase] + 120, marks[phase + 'Base'] - 15);
        const base = median(marks[phase + 'Base'] + 100, marks[phase + 'End'] - 15);
        states[phase] = { ink: active.rgb, values: active.v, undercoat: base.rgb, bg: base.v };
      }
      // Use actual compositor timestamps. Under load the first painted
      // frame can arrive considerably later than the pointer event.
      for (const [key, start, end] of [
        ['focused', marks.down, marks.hold],
        ['repeat', marks.repeat, marks.repeatEnd],
      ]) {
        const pulse = frames.filter((f) => f.ms > start && f.ms < end);
        if (pulse.length < 3) throw Error('Too few compositor samples for ' + key);
        const peak = pulse.reduce((a, b) => (b.v.near > a.v.near ? b : a));
        const first = pulse.find((f) => f.v.near > states.hover.values.near * 1.1);
        states[key] = {
          ink: peak.rgb,
          values: peak.v,
          peakMs: peak.ms - start,
          firstMs: first ? first.ms - start : null,
          count: pulse.length,
        };
        console.log('Contact timing', key, states[key].firstMs, states[key].peakMs, pulse.length);
      }
      console.log(
        frames.length,
        'scanlines',
        JSON.stringify(Object.fromEntries(Object.entries(states).map(([k, v]) => [k, [v.values, v.bg]])))
      );
      const { hover, focused, hold, returned, end } = states;
      for (const phase of [focused, states.repeat, hold, returned, end]) {
        calibrated('other end', phase.values.far, hover.values.far, 0.06);
      }
      calibrated('release', end.values.near, hover.values.near, 0.04);
      if (data.hdrAfter && data.light === 'avif') {
        for (const phase of [hold, returned]) {
          if (phase.values.near < 3 * phase.bg.near || phase.values.near < 100)
            throw Error('Local HDR ink missing');
        }
        if (Math.min(focused.values.near, states.repeat.values.near) <= hold.values.near)
          throw Error('Missing accent pulse');
      }
    } finally {
      reader.close();
      rows.kill();
    }
  } else if (probe === 'press-live') {
    // Wait for the commanded visual state in the actual window. Startup
    // may defer composition well beyond a fixed timeout on a cold profile.
    data.visual = {};
    async function settled(phase) {
      await page.waitForFunction(
        (name) => {
          const host = document.querySelector('#subject');
          const transform = host.querySelector('[data-liquid-glass]').style.transform;
          const opacity = +host.querySelector('[data-glass-light]').style.opacity;
          const m = new DOMMatrix(transform || undefined);
          if (document.hidden) return false;
          if (name === 'release') return !transform && opacity === 0;
          const growth = 16 / host.getBoundingClientRect().width;
          return (
            opacity > 0 &&
            (name === 'pull'
              ? m.a > 1 + growth && m.d < 1 + growth && m.e > 0 && m.f === 0
              : m.e === 0 && Math.abs(m.a - 1 - growth) < 0.00015)
          );
        },
        phase,
        { timeout: 5000 }
      );
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      );
      await page.waitForTimeout(220);
      data.visual[phase] = await page.evaluate(() => ({
        transform: document.querySelector('#subject [data-liquid-glass]').style.transform,
        opacity: document.querySelector('#subject [data-glass-light]').style.opacity,
      }));
    }
    const { x, y, width, height } = await page.locator('#subject').boundingBox();
    const phases = (data.scRGB = {});
    phases.idle = samples();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.waitForTimeout(240);
    phases.hover = samples();
    await page.mouse.down();
    await settled('press');
    phases.press = samples();
    await page.mouse.move(x + width / 2 + 65, y + height / 2, { steps: 5 });
    await settled('pull');
    // The 65px pointer move is under half a short side. Check the
    // actual two-axis pose before evaluating the isolated HDR patches.
    const { PressMotion, buttonResponse, pullVector } = await import('../src/motion.js');
    const sample = new PressMotion(buttonResponse);
    sample.touch(1);
    sample.step(true, 1, ...pullVector(65, 0, height), { width, height });
    const matrix = sample.matrix(width, height);
    const rendered = await page.evaluate(() => {
      const { a, b, c, d, e, f } = new DOMMatrix(
        document.querySelector('#subject [data-liquid-glass]').style.transform
      );
      return [a, b, c, d, e, f];
    });
    if (rendered.some((v, i) => Math.abs(v - matrix[i]) > (i < 4 ? 0.0002 : 0.12)))
      throw Error('Wrong held pose ' + rendered + ' expected ' + matrix);
    phases.pull = samples();
    await page.mouse.up();
    await settled('release');
    phases.release = samples();
    for (const [key, position] of [
      ['white', 1 / 6],
      ['clear', 5 / 6],
    ]) {
      await page.mouse.move(x + position * width, y + height / 2);
      await page.mouse.down();
      await settled(key);
      phases[key] = samples();
      await page.mouse.up();
      await settled('release');
    }
    phases.end = samples();
    console.log('Press samples', phases);
    const { idle, hover, press, pull, release } = phases;
    for (const label of data.labels) {
      if (Math.abs(idle[label] - hover[label]) > 0.01 || Math.abs(idle[label] - release[label]) > 0.01)
        throw Error('Hover or release changed ' + label);
    }
    for (const label of data.labels)
      if (Math.abs(phases.end[label] - idle[label]) > 0.01)
        throw Error('Press left a residual on ' + label);
    for (const [key, target] of [
      ['white', 'iconWhite'],
      ['clear', 'surface'],
    ]) {
      for (const label of data.labels) {
        if (label === target) {
          if (data.hdrAfter && data.light === 'avif' && phases[key][label] < idle[label] * 1.5)
            throw Error('Missing local light on ' + label);
        } else if (Math.abs(phases[key][label] - idle[label]) > 0.01)
          throw Error('Focused ' + key + ' light reached ' + label);
      }
    }
    for (const block of [press, pull]) {
      for (const label of ['pageLeft', 'pageRight', 'otherWhite', 'otherGray'])
        if (block[label] > idle[label] + 0.01) throw Error('Illumination leaked to ' + label);
      // At rest the white and clear patches are ~120px from the centre.
      // Moving 65px right opens the 66px beam to 132px, catching only
      // the clear patch and the middle grey one. Keep the far white still.
      if (Math.abs(block.iconWhite - idle.iconWhite) > 0.01) throw Error('Light reached the far glyph');
    }
    if (Math.abs(press.surface - idle.surface) > 0.01) throw Error('Focused beam too wide');
    if (data.hdrAfter && data.light === 'avif') {
      if (
        press.iconGray < idle.iconGray * 1.6 ||
        pull.iconGray <= idle.iconGray * 1.1 ||
        pull.iconGray >= press.iconGray
      )
        throw Error('Expected a strong local pulse, then a weaker one');
      if (pull.surface <= idle.surface * 1.25) throw Error('Diffuse beam missed the right patch');
    }
  } else data.scRGB = samples();
  if (probe === 'phone-levels') {
    data.relative = normalized(data.scRGB);
    console.log('Relative', data.relative);
    if (data.hdrAfter && data.light === 'avif') {
      if (data.faceLight !== 'avif') throw Error('No HDR material for the face samples');
      for (const [name, nits] of Object.entries({
        rest: 100,
        symbol: 650.596,
        symbolText: 650.596,
        accent: 1407.763,
        accentText: 1407.763,
        hold: 386.64,
        surface: 64.404,
        blueSurface: 33.94,
        holdSurface: 9.225,
        outside: 0.98,
      }))
        calibrated(name, data.relative[name], nits);
    }
  }
  if (data.scRGB && probe !== 'phone-edge') console.log(data.scRGB);
  await writeFile(
    '.test-output/' +
      channel +
      (experiments ? '-experimental' : '') +
      (probe
        ? '-' + probe + (triple ? '-3x' : '')
        : rim
          ? '-rim'
          : colors
            ? mixed
              ? '-mixed'
              : '-colors'
            : '-hdr') +
      '.json',
    JSON.stringify(data, null, 2)
  );
} finally {
  await browser?.close();
  server.close();
}
