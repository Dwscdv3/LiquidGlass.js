// Offline audit of the shareable recording measurements and isolated
// Chromium fixtures. There is no dependency on local captures or a display.
import { menuSpot } from '../demo/phone-toolbar.js';
import { panelProfile } from '../src/panel-light.js';
import { lightReach } from '../src/contact-field.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');
const data = async (path) => JSON.parse(await read(path));
const clips = await data('demo/phone-data.json');
const colors = await data('demo/phone-color.json');
const swatches = await data('demo/phone-crest.json');
const { contactLight, symbolLight } = await data('demo/phone-cues.json');
const frames = (await read('phone-luminance.csv'))
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => {
    const [clip, ...values] = line.split(',');
    const [pts, dt, time, peak, mean, count, x, y, , , , region] = values.map(Number);
    return { clip, pts, dt, time, peak, mean, count, x, y, region };
  });
const doc = await read('HDR-PHONE.md');
const fmt = (n, d = 2) =>
  n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const median = (values) => {
  const list = values.slice().sort((a, b) => a - b);
  return (list[(list.length - 1) >> 1] + list[list.length >> 1]) / 2;
};
let checked = 0;
function row(...cells) {
  const target = '| ' + cells.join(' | ') + ' |';
  assert(doc.includes(target), 'Missing row ' + target);
  checked++;
}
// Use the six individual idle levels as gain references. Neither the
// absolute display white nor glyph shape is shared between iOS and CSS.
const spot = await data('test/phone-spot.json');
const { glyphs } = spot;
assert.equal(Object.keys(glyphs).length, 27);
assert.deepEqual(Object.keys(glyphs), Object.keys(spot.values));
const fit = { focus: [], drag: [], up: [] };
for (const [tick, samples] of Object.entries(glyphs)) {
  const { x, y, spread, release, level } = menuSpot(Number(tick) / 600);
  // Approximate rest frame of the filmed menu, in points. Transient
  // movement of its edges and optical blur remain in the residual.
  const reach = lightReach(250, 150, x - 117, y - 50, 28);
  const p = panelProfile(80, 128, spread, release, level, reach);
  const errors = release ? fit.up : spread ? fit.drag : fit.focus;
  assert.equal(samples.length, 6);
  for (const [j, [a, b, value]] of samples.entries()) {
    assert(a >= 130 && a < 258 && b > 68 && b < 202 && value > 0 && Number.isFinite(value));
    const d = Math.hypot(a - x, b - y);
    const idle = glyphs[5167][j][2];
    errors.push([3.4 * p.at(d), p.inkGain(d)].map((g) => idle * (1 + g) - value));
  }
}
for (const [title, group, n] of [
  ['落指与聚光', fit.focus, 24],
  ['持续滑选', fit.drag, 90],
  ['离手扩散', fit.up, 48],
]) {
  const error = (k) => Math.sqrt(group.reduce((sum, pair) => sum + pair[k] ** 2, 0) / group.length);
  assert.equal(group.length, n);
  if (group === fit.focus) assert(Math.abs(error(1) - error(0)) < 0.001);
  else assert(error(1) < error(0) * 0.65);
  row(title, n, fmt(error(0)), fmt(error(1)));
}
const tail = Object.entries(glyphs).filter(([tick]) => +tick >= 8277);
for (let i = 1; i < tail.length; i++) {
  for (const [j, s] of tail[i][1].entries()) assert(s[2] < tail[i - 1][1][j][2]);
}
for (const t of [5167, 5418, 6241, 8257, 8377, 8478])
  row(fmt(t / 600, 3), ...glyphs[t].map((p) => fmt(p[2])));
const subsets = {};
const peaks = {};
for (const [key, title, labels] of [
  ['tabs', '导航栏与辅助触控 17-53-25', {}],
  ['folders', '文件夹工具栏 11-18-42', { new: '新建文件夹', edit: '编辑' }],
  ['menu', '省略号菜单 11-17-27', { return: '返回', more: '省略号' }],
  [
    'controls',
    '横屏控件 11-33-29',
    { sidebar: '横屏侧栏', secondary: '横屏第二个图标', usb: 'USB', add: '添加主机', help: '帮助' },
  ],
]) {
  const a = (subsets[key] = frames.filter((r) => r.clip === key));
  const v = (peaks[key] = a.reduce((best, r) => (best.peak >= r.peak ? best : r)));
  const duration = (pred) => a.filter(pred).reduce((n, r) => n + r.dt, 0) / 600;
  const hot = duration((r) => r.count > 0);
  row(
    title,
    fmt(
      duration(() => true),
      3
    ),
    fmt(a.length, 0),
    fmt(v.pts / 600, 3),
    '(' + v.x + ', ' + v.y + ')',
    fmt(v.peak),
    fmt(v.mean),
    hot ? fmt(hot, 3) : '0'
  );
  for (const [id, label] of Object.entries(labels)) {
    const { fill, p50, p95, max } = clips[key].rim[id];
    row(label, { folders: 5, menu: 6, controls: 2 }[key], ...[fill, p50, p95, max].map((n) => fmt(n)));
  }
}
const nav = await data('demo/phone-tab.json');
assert.equal(frames.length, 4432);
assert.equal(nav.frames.length, subsets.tabs.length);
assert.equal(nav.selector.length, 684);
for (const [i, sample] of subsets.tabs.entries()) {
  const [pts, peak, mean, region] = nav.frames[i];
  assert.equal(pts, sample.pts);
  assert.equal(region, sample.region);
  // Python rounds exact halves to even, JS toFixed rounds them away from zero.
  // The compact chart stores these two columns at 0.01 nit resolution.
  assert(Math.abs(peak - sample.peak) <= 0.0050000001 && Math.abs(mean - sample.mean) <= 0.0050000001);
  assert.equal(sample.pts + sample.dt, subsets.tabs[i + 1]?.pts ?? nav.duration);
}
for (const [title, a, b] of [
  ['静止 0.033–0.703 s', 20, 422],
  ['第二次滑选 6.038–19.037 s', 3623, 11422],
]) {
  const levels = subsets.tabs.filter((d) => d.pts >= a && d.pts <= b).map((d) => d.region);
  row(title, levels.length, fmt(median(levels)), fmt(Math.max(...levels)));
}
for (const [key, name, ticks] of [
  ['menu', '省略号', [1224, 1264, 1274]],
  ['controls', '蓝色按钮', [1966, 2126, 2839, 3812, 5909]],
]) {
  for (const tick of ticks) {
    const sample = clips[key].contact[tick];
    row(name, fmt(tick / 600, 3), ...sample.fill.map((n) => fmt(n)), fmt(sample.top250));
  }
}
for (const [id, label] of [
  ['local', '只混合同一坐标的像素'],
  ['blur', '原位高斯模糊，最佳 σ 为 9 pt'],
  ['menuCurve', '沿用竖屏菜单测得的折射曲线'],
  ['fitted', '针对气泡拟合模糊和向内位移'],
]) {
  const m = colors.models[id].test;
  const show = (n) => (id === 'fitted' ? '**' + fmt(n) + '**' : fmt(n));
  row(label, show(m.leftBlue), show(m.bottomGreen));
}
for (const t of [2126, 2839, 3812, 5909]) {
  const [, , , dx, dy, sigma] = contactLight.find((r) => r[0] === t);
  row(
    fmt(t / 600, 3),
    clips.controls.contact[t].center[0],
    fmt(dx, 1).replace('-', '−'),
    fmt(dy, 1),
    fmt(sigma / 3, 1)
  );
}
const edgeChecks = [
  ['省略号', 'menu', [0, 1224, 1244, 1264, 1274, 3010]],
  ['蓝色按钮', 'controls', [0, 1966, 2126, 2839]],
];
const edgeGroups = [];
for (const [kind, clip, times] of edgeChecks) {
  for (const t of times) {
    for (const [side, group] of Object.entries(clips[clip].contact[t].edge)) {
      const label = kind + (side === 'top' ? '上边' : side === 'bottom' ? '下边' : '');
      row(
        label,
        fmt(t / 600, 3),
        ...group.levels.map((v) => fmt(v)),
        group.above203 + ' / ' + group.peaks.length
      );
      if (clip === 'controls' && t < 2126) continue;
      const stage = clip === 'controls' || !t || t === 1274 ? 'current' : t === 3010 ? 'second' : t;
      const name =
        clip === 'menu'
          ? t
            ? 'symbol'
            : 'idle'
          : (t === 2126 ? 'flash' : 'hold') + (side === 'top' ? 'Top' : 'Bottom');
      edgeGroups.push({ label: label + ' ' + fmt(t / 600, 3) + ' s', group, stage, name });
    }
  }
}
const compareRim = (reference, samples) => {
  assert.equal(reference.length, samples.length);
  return Math.sqrt(samples.reduce((sum, y, i) => sum + (y - reference[i]) ** 2, 0) / samples.length);
};
function checkCrests(key, browser) {
  const { crest: trial, crestNative: native, edgeSDR: sdr, rim } = browser.phone;
  for (const measurement of [trial, native]) {
    assert(measurement.hdrAfter && measurement.light === 'avif');
    assert.equal(measurement.version, browser.motion.version);
    assert.equal(measurement.experimentalPlatforms, key === 'chrome-experimental');
  }
  assert.equal(trial.scale, 3);
  const { crest } = trial;
  for (const { group, stage, name, label } of edgeGroups) {
    const actual = crest[stage][name];
    assert.equal(actual.above203, actual.samples.filter((x) => x > 203).length);
    const list = actual.samples.slice().sort((a, b) => a - b);
    for (const [i, q] of [0.5, 0.95, 1].entries()) {
      const p = (list.length - 1) * q;
      const j = Math.floor(p);
      assert.equal(actual.levels[i], +(list[j] + (p - j) * (list[Math.ceil(p)] - list[j])).toFixed(3));
    }
    assert(compareRim(group.peaks, actual.samples) < (name === 'symbol' ? 19 : name === 'idle' ? 1 : 4));
    assert(Math.abs(actual.levels[0] / group.levels[0] - 1) < 0.09);
    if (key === 'chrome') row(label, ...group.levels.flatMap((v, i) => [fmt(v), fmt(actual.levels[i])]));
  }
  const source = clips.menu.contact[1274].edge.ring.peaks;
  assert(compareRim(source, crest.bare.symbol.samples) > 100);
  assert(
    crest.current.symbol.above203 >= 20 && crest.second.symbol.above203 > crest.current.symbol.above203
  );
  for (const mode of ['bare', 'current']) {
    const raw = native.scRGB[mode];
    assert.equal(raw.length, 8);
    for (const name of native.labels) {
      const values = raw.map((snapshot) => (100 * snapshot[name]) / snapshot.ref).sort((a, b) => a - b);
      assert.deepEqual(
        native.relative[mode][name],
        [values[0], median(values), values[7]].map((v) => +v.toFixed(3))
      );
    }
  }
  const levels = native.relative.current;
  assert(levels.nw[1] > levels.se[1] && levels.se[1] > levels.dim[1]);
  if (key === 'chrome') {
    for (const [name, label] of [
      ['nw', '圆钮左上'],
      ['se', '圆钮右下'],
      ['dim', '圆钮右上'],
      ['flashTop', '蓝色按钮上边'],
      ['flashBottom', '蓝色按钮下边'],
      ['holdTop', '保持时上边'],
      ['holdBottom', '保持时下边'],
    ])
      row(label, ...levels[name].map((v) => fmt(v)));
    for (const [name, label] of [
      ['black', '黑底'],
      ['blue', '蓝色带'],
      ['red', '红色带'],
    ]) {
      const { toolbar, group } = rim.fusion[name];
      row(
        label,
        ...[toolbar.off, toolbar.neutral, toolbar.current, group.current].map((x) => fmt(x, 3))
      );
    }
    for (const [id, title] of [
      ['black0', '纯黑'],
      ['gray0', '深灰'],
    ]) {
      const s = rim[id];
      row(title, fmt(s.fill), fmt(s.median), fmt(s.p95));
    }
  }
  assert.deepEqual(
    rim.phases.map((r) => r.scale),
    [1, 1.25, 1.5, 1.75, 2, 3]
  );
  assert(rim.phases.every((r) => r.samples === 16 && r.mean < 0.025 && r.peak < 0.08));
  assert.equal(rim.fusion.count, 138);
  for (const name of ['black', 'blue', 'red']) {
    for (const s of Object.values(rim.fusion[name])) {
      assert(s.current < 2);
      if (name !== 'black') assert(s.neutral > 10 && s.off > 85);
    }
  }
  for (const e of rim.fusion.endpoints) assert(e.length === 3 && e.every((x) => x < 2));
  const c = browser.contact;
  assert(
    c.darkRest.changed > 1000 &&
      c.darkRest.changed === c.darkReleased.changed &&
      c.darkDiagonal.changed > 1000
  );
  assert.deepEqual(c.darkDiagonal.matrix.slice(1, 3), [0, 0]);
  assert.deepEqual(sdr.current.idle, sdr.bare.idle);
  const { legacy, current } = sdr.interior;
  for (const item of [legacy, current]) {
    const errors = [];
    for (const [i, [t, ...samples]] of item.readings.entries()) {
      assert.equal(t, symbolLight[i][0]);
      for (const [j, v] of samples.entries()) errors.push(v - symbolLight[i].at(-1)[j]);
    }
    assert.equal(errors.length, 256);
    assert.equal(
      item.all.rmse,
      +Math.sqrt(errors.reduce((s, e) => s + e * e, 0) / errors.length).toFixed(3)
    );
  }
  assert(current.all.rmse < 0.25 * legacy.all.rmse && current.all.p95 < 2);
  if (key === 'chrome')
    for (const [id, label] of [
      ['first', '第一次点按'],
      ['second', '第二次点按'],
      ['all', '两次合计'],
    ]) {
      row(
        label,
        current[id].count,
        fmt(legacy[id].rmse, 3),
        fmt(current[id].rmse, 3),
        fmt(current[id].p95, 3)
      );
    }
}
const { browsers } = await data('motion-measurements.json');
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function checkSamples(samples, relative) {
  for (const [id, rgb] of Object.entries(samples))
    assert.equal(relative[id], +((luma(rgb) * 100) / luma(samples.ref)).toFixed(3));
}
for (const [key, browser] of Object.entries(browsers)) {
  checkCrests(key, browser);
  const { pullDown, toolbar, rim, panel, levels, color, neutral } = browser.phone;
  assert.equal(pullDown.stats.edges, 660);
  assert(pullDown.stats.mae < 1.35 && pullDown.stats.p95 < 5.8 && pullDown.continuous < 0.018);
  assert.equal(pullDown.raised[1], 44);
  assert(pullDown.raised[0] > pullDown.passed[0] && pullDown.passed[0] > 53);
  assert.deepEqual(toolbar.rest, toolbar.returned);
  assert.equal(toolbar.merge95.length, 1);
  assert.equal(toolbar.split355.length, 2);
  assert(Math.abs(rim.black0.median - clips.menu.rim.more.p50) < 0.25);
  assert(rim.band.red > 200 && rim.band.blue > 200);
  for (const sample of [panel, levels]) {
    assert(sample.hdrAfter && sample.light === 'avif');
    assert.equal(sample.experimentalPlatforms, key === 'chrome-experimental');
    assert.equal(sample.version, browser.motion.version);
  }
  checkSamples(levels.scRGB, levels.relative);
  assert.equal(levels.faceLight, 'avif');
  assert.equal(levels.strips.length, 6);
  assert(Math.abs(levels.scanlineOffset) < 48);
  for (const { rgb, relative } of levels.strips) checkSamples(rgb, relative);
  for (const face of ['surface', 'blueSurface', 'holdSurface']) {
    for (let k = 0; k < 3; k++)
      assert.equal(levels.scRGB[face][k], median(levels.strips.map((r) => r.rgb[face][k])));
  }
  const { current, legacy, texture } = browser.phone.spots;
  assert(texture.mean < 0.7 && texture.peak <= 5);
  if (key !== 'chrome-experimental') {
    const live = browser.phone.tap;
    assert.equal(live.version, browser.motion.version);
    assert.equal(live.runs.length, 6);
    for (const [i, r] of live.runs.entries()) {
      assert.equal(r.name, i % 2 ? 'close' : 'down');
      assert.equal(Math.max(...r.frames), r.max);
      assert.equal(r.over40, r.frames.filter((n) => n > 40).length);
    }
  }
  assert.equal(current.all.count, 1582);
  assert(current.all.rmse < legacy.all.rmse * 0.25 && current.hold.p95 < 1.5);
  for (const [pose, s] of Object.entries(panel.scRGB)) {
    checkSamples(s, panel.relative[pose]);
    assert(Math.abs(panel.relative[pose].outside - panel.relative.idle.outside) < 0.01);
  }
  const z = panel.relative;
  for (const [key, burst, hold, other] of [
    ['text', 'burst', 'hold', 'icon'],
    ['icon', 'iconBurst', 'iconHold', 'text'],
  ]) {
    assert(z[burst][key] > 360 && z[burst][key] < 450);
    assert(z[hold][key] > 220 && z[hold][key] < 290);
    assert(z[burst][other] < z[burst][key] * 0.7);
    assert(z[hold][other] < z[hold][key] * 0.92 && z[hold][other] > z.idle[other] * 1.2);
    assert(Math.abs(z.clear[key] - z.idle[key]) < 0.1);
  }
  assert(z.selected.glass > z.hold.glass);
  assert.equal(neutral.length, 4);
  for (const { on, off } of neutral) {
    assert(
      on.interior.rmse < 1.3 &&
        on.bottom.rmse < off.bottom.rmse * 0.66 &&
        on.top.rmse < off.top.rmse * 0.66
    );
  }
  assert.equal(color.length, 2);
  for (const { on, off, base, neutral: white } of color) {
    for (const id of ['leftBlue', 'bottomGreen'])
      assert(on[id].rgb < 5 && on[id].opponent < 0.35 * off[id].opponent);
    const diff = (mode) => mode.leftCrest.rgb[2] - mode.leftCrest.rgb[0];
    assert(Math.abs(diff(base) - diff(white)) < 0.5);
    assert(diff(white) > 50 && diff(off) < 10 && diff(on) > diff(white) + 9);
    assert(on.bottomCrest.rgb[1] < off.bottomCrest.rgb[1] - 30);
  }
}
const { panel, levels, color } = browsers.chrome.phone;
for (const [label, state] of [
  ['静止背景', 'idle'],
  ['按住文字', 'burst'],
  ['滑回文字', 'hold'],
  ['按住图标', 'iconBurst'],
  ['移到图标', 'iconHold'],
  ['选中文本', 'selected'],
  ['完全释放', 'clear'],
]) {
  const { icon, text, glass } = panel.relative[state];
  row(label, fmt(icon), fmt(text), fmt(glass, 3));
}
const averageHot = (key, a, b) =>
  median(subsets[key].filter((r) => r.pts >= a * 600 && r.pts <= b * 600).map((r) => r.mean));
row('省略号交接时的白色图标', fmt(peaks.menu.mean), fmt(levels.relative.symbol));
row('蓝色按钮最亮帧的亮区', fmt(peaks.controls.mean), fmt(levels.relative.accent));
row('蓝色按钮持续拉伸的亮区', fmt(averageHot('controls', 4.5, 10.65)), fmt(levels.relative.hold));
row('滑选时的菜单文字，持续阶段', fmt(averageHot('menu', 8.9, 13.79)), fmt(panel.relative.hold.text));
for (const [name, key, tick, face] of [
  ['省略号交接时', 'menu', 1274, 'surface'],
  ['蓝色按钮最亮帧', 'controls', 2126, 'blueSurface'],
  ['蓝色按钮向右拉伸', 'controls', 2839, 'holdSurface'],
]) {
  const ref = clips[key].contact[tick].fill[1];
  const values = ['chrome', 'chrome-experimental', 'edge'].map(
    (br) => browsers[br].phone.levels.relative[face]
  );
  assert(values.every((v) => Math.abs(v / ref - 1) < 0.1));
  row(name, fmt(ref), ...values.map((v) => fmt(v)));
}
for (const [label, phase] of [
  ['最初闪亮', 'flash'],
  ['开始向外拉', 'move'],
  ['保持和换向', 'hold'],
  ['整段按压', 'all'],
]) {
  const { current, legacy } = browsers.chrome.phone.spots;
  row(label, current[phase].count, fmt(legacy[phase].rmse, 3), fmt(current[phase].rmse, 3));
}
const showRGB = (c) => '(' + c.map(Math.round).join(', ') + ')';
for (const [mode, title] of [
  ['background', '无气泡时的原片'],
  ['off', '关闭位移，保留高光'],
  ['base', '折射底色'],
  ['neutral', '折射底色加中性光'],
  ['on', '折射底色加带色光'],
  ['crest', '展开后的原片'],
]) {
  const rgb = (edge) => {
    if (mode === 'background' || mode === 'crest') return colors.crests[1][edge][mode];
    const { rgb } = color[1][mode][edge + 'Crest'];
    assert.deepEqual(swatches[edge][mode], rgb);
    return rgb;
  };
  const left = rgb('left');
  row(title, showRGB(left), fmt(left[2] - left[0]), showRGB(rgb('bottom')));
}
for (const [edge, name] of [
  ['left', '左沿'],
  ['bottom', '下沿'],
]) {
  const a = colors.crests[1][edge];
  const b = color[1].on[edge + 'Crest'];
  row(
    name + ' ' + a.count + ' 条扫描线',
    showRGB(a.background),
    showRGB(a.crest),
    showRGB(b.rgb),
    fmt(a.p50),
    fmt(b.median)
  );
}
console.log(
  'Verified',
  checked,
  'measurement rows in HDR-PHONE.md and all three local browser fixtures.'
);
