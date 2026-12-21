import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const series = JSON.parse(read('demo/phone-data.json'));
const data = read('phone-luminance.csv')
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => line.split(','));
test('The glow stays on the control and its surface is dimmer than the glyph', () => {
  for (const key of ['menu', 'controls']) {
    const { frames, contact } = series[key];
    const idle = contact[0].fill[1];
    for (const [pts, sample] of Object.entries(contact)) {
      const target = frames.find((frame) => frame[0] === Number(pts));
      close(target[3], sample.top250, 0.0051);
      const [low, mid, high] = sample.fill;
      assert(low <= mid && mid <= high && high < sample.top250);
      assert.equal(sample.over203, 0);
      assert(sample.outside95 < 0.02);
      if (Number(pts)) assert(low > 5 * idle);
    }
  }
});
const close = (a, b, e) => assert(Math.abs(a - b) <= e, a + ' vs ' + b);

test('Every presented frame has the measured PQ luminance, duration and correct display orientation', () => {
  const tabs = JSON.parse(read('demo/phone-tab.json'));
  assert.equal(data.filter((r) => r[0] !== 'tabs').length, 3259);
  assert.equal(tabs.frames.length, 1173);
  assert.equal(data.length, 4432);
  for (const [key, clip] of Object.entries({ ...series, tabs: { ...tabs, clock: 600, hot: 7361 } })) {
    const rows = data.filter((r) => r[0] === key);
    const [w, h] = key === 'controls' ? [2436, 1126] : [1126, 2436];
    assert.equal(rows.length, clip.frames.length);
    let expected = 0,
      hot = 0;
    for (const [i, entries] of rows.entries()) {
      const [pts, dt, time, peak, top, count, x, y, r, g, b, button] = entries.slice(1).map(Number);
      const [start, single, mean, focus] = clip.frames[i];
      assert.equal(pts, expected);
      assert.equal(pts, start);
      assert(Number.isInteger(dt) && dt > 0);
      close(pts / clip.clock, time, 0.00000051);
      assert(Number.isInteger(x) && x >= 0 && x < w && Number.isInteger(y) && y >= 0 && y < h);
      assert(Number.isInteger(count) && count >= 0 && count <= w * h);
      close(0.2627 * r + 0.678 * g + 0.0593 * b, peak, 0.00056);
      close(peak, single, 0.00501);
      close(top, mean, 0.00501);
      close(button, focus, 0.00501);
      assert(button >= 0 && top >= button - 0.001 && top <= peak + 0.001);
      assert.equal(peak > 203, count > 0);
      expected += dt;
      if (count) hot += dt;
    }
    assert.equal(expected, clip.duration);
    assert.equal(hot, clip.hot);
  }
});

test('AssistiveTouch and the navigation rail occupy separate measurement regions', () => {
  const tabs = JSON.parse(read('demo/phone-tab.json'));
  const [tick, peak, , , x, y, , , , rail] = tabs.peak;
  assert.deepEqual([tick, x, y], [12436, 957, 1173]);
  assert.equal(peak, 1575.0109);
  assert.equal(rail, 101.147);
  const best = tabs.frames.reduce((a, b) => (a[3] >= b[3] ? a : b));
  assert.deepEqual([best[0], best[3]], [7558, 264.631]);
  assert.notEqual(best[0], tick);
});

test('Inactive crests stay separate from hot glyphs and timed controls have distinct exposure', () => {
  let buttons = 0;
  for (const clip of Object.values(series)) {
    for (const sample of Object.values(clip.rim)) {
      buttons++;
      assert(sample.p50 > sample.fill * 3.5 && sample.p95 > sample.p50 && sample.p95 <= sample.max);
      assert(sample.max < 8);
    }
  }
  assert.equal(buttons, 9);
  const { frames, gray, black } = series.controls;
  assert.equal(black.length, 104);
  assert.equal(gray.profile.length, black.length);
  const center = (a) => a.map((x) => x - a.reduce((sum, n) => sum + n, 0) / a.length);
  const dot = (a, b) => a.reduce((sum, n, i) => sum + n * b[i], 0);
  const x = center(black),
    y = center(gray.profile);
  close(gray.correlation, dot(x, y) / Math.sqrt(dot(x, x) * dot(y, y)), 0.0001);
  const between = (a, b) => frames.filter(([t]) => t >= 600 * a && t <= 600 * b);
  const median = (a, b) => {
    const v = between(a, b)
      .map((r) => r[2])
      .sort((m, n) => m - n);
    return (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2;
  };
  close(median(3.35, 3.9), 1407.89, 0.01);
  close(median(4.5, 10.65), 386.64, 0.01);
  for (const [a, b] of [
    [19.92, 27.5],
    [27.62, 39.07],
  ]) {
    const run = between(a, b);
    assert(run.length > 300 && Math.max(...run.map((r) => r[1])) < 120);
  }
});

test('Idle border readouts point to the same 4 px arcs in the recordings and the CSV', () => {
  const rows = read('phone-rim.csv').trim().split(/\r?\n/).slice(1);
  let index = 0,
    dark = 0,
    gray = 0;
  for (const [key, clip] of Object.entries(series)) {
    const ticks = new Set(clip.frames.map(([t]) => t));
    for (const [name, readings] of Object.entries(clip.profiles)) {
      for (const q of readings) {
        if (q.gray) gray++;
        else dark++;
        assert(ticks.has(q.pts));
        const [left, top, width, height] = q.box;
        const n = q.peaks.length;
        assert.equal(n, Math.round((Math.PI * height + 2 * (width - height)) / 4));
        assert.equal(q.pixels.length, n);
        assert.equal(q.across.length, 12);
        assert.equal(Math.max(...q.peaks), q.crest[3]);
        for (const [i, [x, y]] of q.pixels.entries()) {
          const dx = Math.abs(x + 0.5 - left - width / 2) - (width - height) / 2;
          const d = height / 2 - Math.hypot(Math.max(0, dx), y + 0.5 - top - height / 2);
          assert(Number.isInteger(x) && Number.isInteger(y) && d >= -1.5 && d < 5);
          const [source, part, tick, time, bg, ...measurements] = rows[index++].split(',');
          assert.deepEqual([source, part, +tick, bg], [key, name, q.pts, q.gray ? 'gray' : 'black']);
          close(+time, q.pts / clip.clock, 0.00000051);
          assert.deepEqual(measurements.map(Number), [
            i + 1,
            n,
            x,
            y,
            q.peaks[i],
            q.outside,
            q.fill,
            ...q.crest,
          ]);
        }
      }
    }
  }
  assert.deepEqual([index, rows.length, dark, gray], [4087, 4087, 32, 3]);
});

test('Measured radiance crosses the button faster than its outline', async () => {
  const { accentSpot } = await import('../src/contact-light.js');
  const { contactLight, accent } = JSON.parse(read('demo/phone-cues.json'));
  const rows = new Map(contactLight.map((item) => [item[0], item]));
  const times = new Set(series.controls.frames.map((f) => f[0]));
  assert.equal(rows.size, 114);
  for (const [t] of accent) assert(rows.has(t));
  for (const t of Object.keys(series.controls.contact)) if (+t) assert(rows.has(+t));
  for (const [i, [t, base, peak, x, y, sigma, err, p95, values]] of contactLight.entries()) {
    assert(times.has(t) && (!i || t > contactLight[i - 1][0]));
    assert(sigma > 80 && sigma < 250 && peak + base < 45 && base > 0);
    assert(Math.abs(x) < 230 && Math.abs(y) < 100);
    assert(err >= 0 && err <= p95 && p95 < 0.7);
    assert.equal(values.length, 14);
    assert(values.every((v) => v > 0 && v < 42));
  }
  assert(rows.get(2839)[3] > 200 && rows.get(3812)[3] < -200);
  assert(rows.get(2839)[5] > 2 * rows.get(2126)[5]);
  const [flash, a] = accentSpot(0.32, 116, 44, '50% 50%');
  const [hold, b] = accentSpot(2, 116, 44, '50% 50%');
  assert(flash > hold && hold > 0);
  const radius = (s) => Number(s.match(/circle ([.0-9]+)px/)[1]);
  assert(radius(b) > 2 * radius(a));
  assert.equal(radius(b), radius(accentSpot(2, 116, 44, '94% 8%')[1]));
});

test('Moving highlights stay in the measured sectors and their 3044 peaks agree with the export', () => {
  const rows = read('phone-active.csv').trim().split(/\r?\n/).slice(1);
  let j = 0;
  for (const key of ['menu', 'controls']) {
    const { contact, frames, clock } = series[key];
    for (const [pts, entry] of Object.entries(contact)) {
      assert(frames.some(([t]) => t === +pts));
      const [cx, cy] = entry.center;
      const circle = key === 'menu';
      assert.deepEqual(Object.keys(entry.edge), circle ? ['ring'] : ['top', 'bottom']);
      for (const [side, sample] of Object.entries(entry.edge)) {
        const { pixels, peaks, adjacent, levels, above203 } = sample;
        const n = circle ? 104 : 110;
        const sorted = [...peaks].sort((a, b) => a - b);
        assert.deepEqual([pixels.length, peaks.length, adjacent.length], [n, n, n]);
        for (const [k, p] of [0.5, 0.95, 1].entries()) {
          const index = p * (n - 1),
            i = Math.floor(index),
            t = index - i;
          close(levels[k], (1 - t) * sorted[i] + t * sorted[Math.ceil(index)], 0.000101);
        }
        assert.equal(above203, peaks.filter((v) => v > 203).length);
        for (const [i, [x, y]] of pixels.entries()) {
          if (circle) {
            const dx = x + 0.5 - cx,
              dy = y + 0.5 - cy,
              r = Math.hypot(dx, dy);
            assert(r > 59 && r < 96);
            assert.equal(i, Math.floor(((Math.atan2(dx, -dy) / (2 * Math.PI) + 1) % 1) * n));
          } else {
            assert.equal(x, cx - n / 2 + i);
            const d = Math.abs(y + 0.5 - cy);
            assert(d > 56 && d < 89);
            assert.equal(y < cy, side === 'top');
          }
          assert(adjacent[i] > 0 && peaks[i] >= 0.65);
          const [clip, t, sec, part, ...cells] = rows[j++].split(',');
          assert.deepEqual([clip, t, part], [key, pts, side]);
          close(+sec, t / clock, 0.00000051);
          assert.deepEqual(cells.map(Number), [i + 1, n, x, y, peaks[i], adjacent[i]]);
        }
      }
    }
  }
  assert.deepEqual([j, rows.length], [3044, 3044]);
  assert.equal(series.menu.contact[1274].edge.ring.above203, 26);
  assert.equal(series.menu.contact[3010].edge.ring.above203, 40);
});

test('Two ellipsis contacts have different light centres and a common normalized width', async () => {
  const { symbolLight } = JSON.parse(read('demo/phone-cues.json'));
  const { symbolGain } = await import('../src/contact-light.js');
  assert.equal(symbolLight.length, 16);
  for (const [i, [t, radius, base, lift, x, y, sigma, error, p95, values]] of symbolLight.entries()) {
    const first = i < 8;
    assert.equal(t, (first ? 1204 : 2940) + 10 * (i % 8));
    assert(series.menu.frames.some(([pts]) => pts === t));
    assert(radius > 62 && radius < 92 && lift > 0 && base > 0 && base + lift < 75);
    close(0.5 + x / (2 * radius), first ? 0.25 : 0.36, 0.025);
    close(0.5 + y / (2 * radius), first ? 0.5 : 0.615, 0.025);
    close(sigma / (2 * radius), 0.6, 0.064);
    assert(error >= 0 && error <= p95 && p95 < 1.1);
    assert.equal(values.length, 16);
    for (const [n, value] of values.entries()) {
      const angle = (n * Math.PI) / 8;
      const dx = 0.76 * radius * Math.sin(angle) - x,
        dy = -0.76 * radius * Math.cos(angle) - y;
      const predicted = base + lift * Math.exp((-0.5 * (dx * dx + dy * dy)) / (sigma * sigma));
      close(value, predicted, 2);
    }
  }
  assert.equal(symbolGain(0, 0), 0);
  assert(symbolGain(0.1, 0) < symbolGain(0.133, 0) && symbolGain(0.133, 1) > 0.8);
  assert(symbolGain(0.133, 0) > symbolGain(1.5, 0));
});
