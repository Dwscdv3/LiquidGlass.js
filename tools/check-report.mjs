import { appleErrors } from '../test/apple-press.mjs';
import { projectedPull, pullReference } from '../test/pull-metrics.mjs';
import { heldCaption } from '../demo/scale-models.js';
import { projectedErrors, dotErrors } from '../test/press-metrics.mjs';
// Recompute summarized measurements from the portable source archive. The
// reference values are manual annotations, not pixels copied from the videos.
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { materialShifts } from './continuity-scenes.mjs';
import { menuErrors, previousFrames, referenceFrames } from '../test/menu-reference.mjs';
import { measureContact } from '../test/measure-contact.mjs';
import { compareToolbar, followError, pushError } from '../test/toolbar-metrics.mjs';

const read = (file) => readFile(new URL('../' + file, import.meta.url), 'utf8');
const data = JSON.parse(await read('motion-measurements.json'));
const report = await read('RESULTS.md');
const table = report
  .split(/\r?\n/)
  .filter((line) => line.startsWith('|'))
  .map((line) =>
    line
      .split('|')
      .slice(1, -1)
      .map((s) => s.trim())
  );
let checked = 0;
function row(...cells) {
  const values = table.filter((r) => r[0] === String(cells[0]));
  assert.equal(values.length, 1, 'Missing or ambiguous row ' + cells[0]);
  assert.deepEqual(values[0], cells.map(String));
  checked++;
}
function fixed(value, places = 2) {
  return value.toLocaleString('en-US', {
    useGrouping: false,
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  });
}
const { chrome } = data.browsers;
assert.deepEqual(data.contactReference, measureContact());
assert.deepEqual(data.menuReference.frames, referenceFrames.flat());
const prior = menuErrors(previousFrames);
assert.deepEqual(data.menuReference.previousChrome, prior);
for (const browser of Object.values(data.browsers)) {
  for (const run of Object.values(browser.menu)) {
    const { frames, ...summary } = run.trajectory;
    assert.deepEqual(summary, menuErrors(frames));
  }
  assert.equal(browser.contact.rest.changed, browser.contact.cancelled.changed);
  for (const point of Object.values(browser.handoff)) {
    assert(Math.max(point.press, point.close, point.reopen) <= 0.02 && point.settled);
  }
}
// Recheck every engine/profile. The two positions for X are near the top
// and bottom. For Y they are on the left and right of the same glass.
const vectorPeak = (probe) =>
  Math.max(...probe.rows.flatMap((e) => [e.negative, e.positive, e.center].map(Math.abs)));
function axisRow(label, probe) {
  const coords = ['X', 'Y'].flatMap((axis) => {
    const sample = probe.rows.find((e) => e.axis === axis && e.state === 'held');
    return [sample.negative, sample.positive];
  });
  row(label, ...coords.map((v) => fixed(v, 3)), fixed(vectorPeak(probe), 3));
}
axisRow('旧版 Chrome 合成', data.previousVectorChrome);
const lights = {
  '#wide': '长条按钮',
  '#dot': '独立圆钮',
  '.lg-search': '宽搜索框',
  '#group': '融球分组',
  '#plain': '玻璃容器',
  '.lg-switch': '开关轨道',
  '.lg-range': '连续滑块',
  '.lg-tabs': '标签栏',
  '.lg-stepper': '步进器',
  '.lg-action': '表单按钮',
  '.lg-text': '普通文本框',
};
for (const [id, label] of [
  ['chrome', 'Chrome'],
  ['edge', 'Edge'],
  ['chrome-experimental', 'Chrome 实验'],
]) {
  const { vector, gallery, edges, ripple, cards } = data.browsers[id];
  for (const probe of Object.values(vector)) assert(vectorPeak(probe) < 0.75);
  axisRow(label + ' 实际合成', vector.windows);
  row(
    label + ' 强制色域',
    ...['srgb', 'display-p3-d65', 'hdr10', 'rec2020'].map((k) => fixed(vectorPeak(vector[k]), 3))
  );
  // The flash is confined to the pressed face. The resting neutral
  // reflection must not emit permanent extended-range white in light mode.
  for (const capture of Object.values(cards)) {
    assert(capture.hdr && capture.dpr === 1 && capture.version === gallery.version);
    assert.equal(capture.experimental, id === 'chrome-experimental');
  }
  for (const [kind, names] of [
    ['buttons', ['primary', 'favorite']],
    ['group', ['label', 'plus']],
  ]) {
    const points = cards[kind].samples;
    for (const name of names) {
      const level = (theme, stage) => points[[theme, name, stage].join('-')];
      for (const stage of ['idle', 'press', 'hold', 'end']) {
        const a = level('dark', stage),
          b = level('light', stage);
        assert(Math.abs(a.rim - b.rim) < (kind === 'group' ? 15 : 6));
        assert(Math.abs(a.interior - b.interior) < 12);
      }
      for (const theme of ['light', 'dark']) {
        const idle = level(theme, 'idle');
        assert(idle.peak <= 102);
        assert(Math.abs(idle.mean - level(theme, 'end').mean) < 1);
        for (const stage of ['press', 'hold']) {
          const held = level(theme, stage);
          assert(held.interior > 110 && held.interior > idle.interior + 10 && held.rim > idle.rim + 10);
        }
      }
    }
    const control = kind === 'buttons' ? 'favorite' : 'label';
    const sample = (theme, stage) => points[[theme, control, stage].join('-')];
    row(
      label + (kind === 'buttons' ? ' 普通按钮' : ' 融合按钮'),
      ...['light', 'dark'].flatMap((theme) =>
        [
          sample(theme, 'idle').rim,
          sample(theme, 'press').rim,
          sample(theme, 'press').interior,
          sample(theme, 'hold').interior,
        ].map((v) => fixed(v))
      )
    );
  }
  const continuity = cards.continuity.samples;
  const pairs = Object.keys(continuity).filter((key) => key.endsWith('-before'));
  assert.equal(pairs.length, 20);
  const jump = (key, prop) =>
    Math.abs(continuity[key][prop] - continuity[key.replace(/before$/, 'after')][prop]);
  for (const key of pairs) {
    assert(jump(key, 'mean') < 1 && jump(key, 'interior') < 8 && jump(key, 'rim') < 5);
  }
  const worst = (name, prop = 'mean') =>
    fixed(
      Math.max(
        ...pairs.filter((k) => !name || k.endsWith('-' + name + '-before')).map((k) => jump(k, prop))
      ),
      3
    );
  row(
    label + ' 收尾亮度',
    ...['actions', 'merge', 'split', 'cancel', ''].map((k) => worst(k)),
    worst('', 'rim')
  );
  const patches = materialShifts(continuity);
  assert(patches.every((d) => d < 3));
  row(label + ' 底色变化', ...patches.map((d) => fixed(d, 3)));
  const g = gallery.samples;
  assert(gallery.hdr && gallery.lightLinked && gallery.darkLinked);
  assert.equal(gallery.experimental, id === 'chrome-experimental');
  for (const mode of ['light', 'dark']) {
    const v = (name) => g[mode + '-' + name];
    assert(v('pressed').rim > v('rim-50').rim);
    assert(v('follow-lit').rim > v('follow').rim);
    assert(v('search-lit').peak > v('search').peak);
    assert(Math.abs(v('restored').rim - v('rim-50').rim) < 1);
    assert(Math.abs(v('search-restored').peak - v('search').peak) < 1);
    assert(v('outer-release').mean > v('outer-pressed').mean);
    assert(Math.abs(v('outer-settled').mean - v('outer').mean) < 1);
  }
  const idleLevel = [0, 50, 100].map((n) => g['light-rim-' + n]);
  assert(idleLevel.every((v) => v.rim > 0 && v.rim <= 101 && v.extended === 0));
  assert(idleLevel[0].rim < idleLevel[1].rim && idleLevel[1].rim < idleLevel[2].rim);
  assert(g['light-pressed'].rim > 102 && g['dark-pressed'].interior > 102);
  assert(g['dark-label-lit'].peak > 102 && g['dark-label-lit'].peak > g['dark-label'].peak);
  assert(Math.abs(g['dark-label-settled'].peak - g['dark-label'].peak) < 1);
  assert(g['dark-spot'].mean > g['dark-menu'].mean * 1.3);
  row(
    label + ' 色廊按钮',
    ...[
      g['light-rim-50'].rim,
      g['light-pressed'].rim,
      g['dark-rim-50'].rim,
      g['dark-pressed'].rim,
      g['dark-pressed'].interior,
      g['dark-follow'].rim,
      g['dark-follow-lit'].rim,
    ].map((v) => fixed(v))
  );
  row(
    label + ' 色廊菜单',
    ...[
      g['dark-menu'].mean,
      g['dark-spot'].mean,
      g['dark-release'].mean,
      g['dark-settled'].mean,
      g['dark-label'].peak,
      g['dark-label-lit'].peak,
      g['dark-label-settled'].peak,
    ].map((v) => fixed(v))
  );
  row(
    label + ' 色廊搜索',
    ...[
      g['dark-search'].peak,
      g['dark-search-lit'].peak,
      g['dark-search-restored'].peak,
      ...['outer', 'outer-pressed', 'outer-release', 'outer-settled'].map((k) => g['dark-' + k].mean),
    ].map((v) => fixed(v))
  );
  assert.deepEqual(
    edges.map((e) => e.dpr),
    [1, 1.25, 1.5, 1.75, 2]
  );
  for (const e of edges) {
    assert.deepEqual(e.errors, []);
    assert.equal(e.layout[1].phys[1], 60 * e.dpr);
    assert(e.changed.every((c) => c.err <= 1));
  }
  assert.deepEqual(Object.keys(ripple).sort(), Object.keys(lights).sort());
  for (const { held, early, mid, late, end } of Object.values(ripple)) {
    assert(
      held.visible &&
        early.visible &&
        mid.visible &&
        late.visible &&
        !end.visible &&
        early.r > held.r &&
        mid.r > early.r &&
        late.r > mid.r &&
        late.alpha > 0 &&
        late.alpha < mid.alpha &&
        mid.alpha < early.alpha &&
        early.alpha > held.alpha * 0.4 &&
        early.alpha < held.alpha * 0.68 &&
        end.alpha === 0
    );
  }
}
// The optical measurements and the light measurements both have a tab bar row.
const start = table.findIndex((r) => r[1] === '按住半径');
assert.deepEqual(table[start], [
  '控件',
  '按住半径',
  '80 ms 半径',
  '80 ms 相对强度',
  '144 ms 半径',
  '192 ms 半径',
  '320 ms 光照强度',
]);
let next = start + 2;
for (const [sel, name] of Object.entries(lights)) {
  const { held, early, mid, late, end } = chrome.ripple[sel];
  assert.deepEqual(table[next++], [
    name,
    fixed(held.r, 1),
    fixed(early.r, 1),
    fixed((100 * early.alpha) / held.alpha, 0) + '%',
    fixed(mid.r, 1),
    fixed(late.r, 1),
    fixed(end.alpha, 2),
  ]);
  checked++;
}
const current = chrome.menu[1].trajectory;
for (const [key, label] of Object.entries({
  outline: '四边位置',
  rows: '第二、三行中心',
  labels: '文字左端',
})) {
  const v = current[key];
  row(label, v.count, prior[key] ? fixed(prior[key].mae) : '—', fixed(v.mae), fixed(v.max));
}
row(
  ...['rest', 'pressed', 'up', 'down', 'left', 'right', 'diagonal', 'cancelled'].map(
    (k) => chrome.contact[k].changed
  )
);
for (const [key, label] of Object.entries({
  textWarp: '过渡过程中文字折射',
  refractedFrost: '默认毛玻璃下的背景折射',
  frostedCenter: '中央磨砂',
  backplate: '背景滤镜整体',
  backWarp: '无模糊条纹上的折射',
})) {
  row(label, chrome.menu[1][key].pixels, chrome.menu[2][key].pixels);
}
for (const [key, label] of Object.entries({
  before: '初始版本',
  intermediate: '字形子集、分层磨砂和直边复用',
  trajectory: '重新拟合轨迹和文字清晰度后',
  after: '独立计算文字失焦与边缘柔化后',
  phone: '实机下拉菜单与对称采样',
})) {
  const peaks = data.coldMenuChrome[key].map((run) => {
    assert.equal(run.max, Math.max(...run.intervals));
    return run.max;
  });
  assert.equal(peaks.length, 3);
  const median = [...peaks].sort((a, b) => a - b)[1];
  row(label, ...peaks.map((n) => fixed(n, 1)), fixed(median, 1));
}
for (const [name, key] of [
  ['Chrome 触摸', 'chrome'],
  ['Edge 触摸', 'edge'],
]) {
  const { runs } = data.browsers[key].phone.tap;
  assert.equal(runs.length, 6);
  row(name, ...runs.map((r) => fixed(Math.max(...r.frames), 1)));
}
const motionReport = await read('MOTION.md');
for (const { phone } of Object.values(data.browsers)) {
  const { toolbar, push, follow, samples, positions } = phone.navigation;
  assert.deepEqual(compareToolbar(samples), toolbar);
  assert.deepEqual(pushError(positions), push);
  assert.deepEqual(followError(), follow);
  assert(push.count === 43 && push.mae < 0.4 && push.max < 1);
  assert(toolbar.total.bounds.mae < 0.6 && toolbar.total.width.mae < 1.9);
  assert(toolbar.cycles[5].width.mae < 1.5 && toolbar.cycles[5].width.max < 8);
}
const nav = chrome.phone.navigation;
const labels = ['第一次合并', '短滑跟随', '短滑松开', '第二次合并', '长滑跟随', '长滑松开', '全部帧'];
const { cycles, total } = nav.toolbar;
for (const [i, { bounds, width }] of [...cycles, total].entries()) {
  const values = [bounds.mae, bounds.p95, width.mae, width.p95, width.max].map((n) => fixed(n));
  const line = '| ' + [labels[i], bounds.count / 4, ...values].join(' | ') + ' |';
  assert(motionReport.includes(line), 'Missing ' + line);
}
assert.deepEqual(total.differentCount, [2037, 3602, 3632]);
assert(
  motionReport.includes('平均误差为 ' + fixed(nav.push.mae) + ' CSS px，最大为 ' + fixed(nav.push.max))
);
for (const { direct, filtered } of nav.follow)
  assert(motionReport.includes('由 ' + fixed(direct.mae) + ' 降到 ' + fixed(filtered.mae)));
console.log(
  'Verified both toolbar cycles, push geometry, swipe response and ' + labels.length + ' motion rows.'
);
const densityReport = await read('DENSITY.md');
for (const ticks of [20, 30, 40]) {
  const { windowMs, frames, long, area, short } = appleErrors(ticks);
  const row = [fixed(windowMs, 1), frames, ...[long, area, short].map((v) => fixed(v, 3))];
  assert(densityReport.includes('| ' + row.join(' | ') + ' |'), row.join(' '));
}
for (const [key, label] of [
  ['long', '长边加 16 pt'],
  ['area', '固定面积增量'],
  ['short', '增量随短边'],
]) {
  const { peak, mae } = data.contactReference.notes.predictions[key];
  assert(densityReport.includes('| ' + label + ' | ' + fixed(peak) + ' | ' + fixed(mae) + ' |'));
}
const source = JSON.parse(await read('test/phone-scale.json'));
const motionPull = JSON.parse(await read('test/phone-pull.json'));
const fitPull = pullReference(motionPull);
const dragReport = await read('MOTION.md');
for (const [title, key] of [
  ['全部拖动帧', 'all'],
  ['时间戳小于 4300', 'early'],
  ['时间戳不小于 4300', 'late'],
  ['剔除四个配准残差较高的帧', 'clear'],
]) {
  const f = fitPull[key];
  const line = '| ' + [title, f.count, fixed(f.width, 3), fixed(f.height, 3)].join(' | ') + ' |';
  assert(dragReport.includes(line), 'Missing ' + line);
}
assert(dragReport.includes('均方根偏差为 ' + fixed(fitPull.meanScale, 5)));
const [rx, ry, rc] = fitPull.release.map((n) => fixed(n, 3));
assert(dragReport.includes('分别为 ' + rx + '、' + ry + ' 和 ' + rc));
const hold = heldCaption(source.text);
const windowRow = [
  fixed(hold.from / 600, 3) + '–' + fixed(hold.to / 600, 3),
  hold.count,
  ...[hold.lo, hold.median, hold.hi, hold.errors.long, hold.errors.area].map((n) => fixed(n)),
];
assert(densityReport.includes('| ' + windowRow.join(' | ') + ' |'));
const [, diameter, spacing] = source.dots.find(([pts]) => pts === 3000);
const [, outer, , text] = source.text.find(([pts]) => pts === 2337);
for (const [w, glyph, face] of [
  [44, spacing / source.dots[0][2], diameter / source.dots[0][1]],
  [116, text, outer],
]) {
  const gain = (glyph - 1) * w;
  assert(Math.abs(gain - 16) < 0.1);
  assert(
    densityReport.includes(
      '| ' + fixed(glyph, 4) + ' | ' + fixed(face, 4) + ' | ' + fixed(gain) + ' pt |'
    )
  );
}
assert.equal(source.menu.length, 20);
for (const m of source.menu) assert.deepEqual(m.slice(1, 5), [352, 150, 1101, 599]);
for (const browser of Object.values(data.browsers)) {
  const { rest, frames } = browser.pressGeometry;
  assert.equal(Object.keys(rest).length, 5);
  assert.equal(frames.length, 23);
  assert.deepEqual(frames.at(-1).data, rest);
  for (const [key, e] of Object.entries(projectedErrors({ rest, frames }))) {
    const length = Math.max(...rest[key].face.slice(2));
    assert(Math.abs((e.held - 1) * length - 16) < 0.005);
    assert(e.scale < 0.0001 && e.center < 0.025 && e.stretched > e.held + 0.01);
  }
  assert.equal(browser.searchGeometry.length, 5);
  for (const { unit, before, held, selection } of browser.searchGeometry) {
    const gain = 16 * unit;
    assert(Math.abs(held[0] - before[0] - gain) < 0.02 && selection > 6);
    assert(Math.abs(held[1] / before[1] - held[0] / before[0]) < 0.0001);
  }
  const capsule = browser.phone.capsule;
  assert.deepEqual(projectedPull(motionPull, capsule.poses), capsule.stats);
  assert.equal(capsule.stats.count, 384);
  assert(
    capsule.stats.maxScale < 0.0001 &&
      capsule.stats.drag.every((v) => v < 0.4) &&
      capsule.stats.release.every((v) => v < 0.3)
  );
  const { rows, ...errors } = browser.phone.dots;
  assert.deepEqual(
    rows.map((d) => [d.tick, d.diameter, d.spacing]),
    source.dots
  );
  assert.deepEqual(dotErrors(rows), errors);
  assert(errors.compared < 0.9 && errors.observed < 0.32 && errors.projected < 0.32);
  assert(browser.ink.lit.peak <= 1 && browser.ink.lit.red < browser.ink['reference-clip'].red * 0.01);
  const { summary } = browser.phone.tab;
  assert(summary.count === 684 && summary.height < 2 && summary.height < summary.rigid);
  const { hover, hold, returned, end, focused, repeat } = browser.contactInk;
  for (const state of [hold, returned, end, focused, repeat]) {
    assert(Math.abs(state.values.far / hover.values.far - 1) < 0.06);
  }
  for (const state of [hold, returned])
    assert(state.values.near > 3 * state.bg.near && state.values.near > 100);
  for (const state of [focused, repeat]) {
    assert(state.count >= 3 && Number.isFinite(state.firstMs) && state.peakMs >= state.firstMs);
    assert(state.values.near > hold.values.near);
  }
  assert(Math.abs(end.values.near / hover.values.near - 1) < 0.04);
  assert.equal(browser.menuCheck.trials.length, 10);
  assert.equal(browser.menuCheck.trials.filter((s) => s.release > 1).length, 3);
  for (const t of browser.menuCheck.trials) {
    assert(t.tail > 0 && t.rowPeak < 0.2);
    if (t.method !== 'quick')
      assert(t.coverage > 0.78 && t.light > 0.007 && t.rim > 0.01 && t.glyph > 10 && t.maxLight < 0.017);
  }
}
for (const k of [1, 1.25, 1.375, 1.5]) {
  const byKind = (kind) =>
    chrome.density.find((s) => s.kind === kind && s.k === k && s.config === 'scaled');
  const line = [
    k * 100 + '%',
    ...['circle', 'pill', 'menu'].map((kind) => fixed(byKind(kind).variation) + '%'),
  ];
  assert(densityReport.includes('| ' + line.join(' | ') + ' |'), line.join(' '));
}
assert(densityReport.includes('约为 ' + fixed(chrome.phone.dots.compared) + ' 原片像素'));
console.log('Verified local HDR, press geometry, independent source frames and DPR 1 density rows.');
for (const [label, key] of [
  ['Chrome 默认', 'chrome'],
  ['Chrome 实验', 'chrome-experimental'],
  ['Edge 默认', 'edge'],
]) {
  const { menuCheck, contactInk } = data.browsers[key];
  const { hover, focused, hold, returned, end, repeat } = contactInk;
  row(
    label + '字形',
    ...[
      hover.values.near,
      focused.values.near,
      hold.values.near,
      hold.bg.near,
      returned.values.near,
      returned.bg.near,
      returned.values.far,
      end.values.near,
    ].map((n) => fixed(n))
  );
  row(
    label + '时序',
    ...[focused.firstMs, focused.peakMs, repeat.firstMs, repeat.peakMs].map((n) => fixed(n, 1))
  );
  row(
    label + '收回',
    menuCheck.count,
    menuCheck.trials.reduce((sum, r) => sum + r.release, 0),
    fixed(Math.max(...menuCheck.trials.map((t) => t.rowPeak)) * 100)
  );
}
const { idle, white, press, pull, clear, end } = chrome.windowCapture.scRGB;
for (const [key, label] of Object.entries({
  iconWhite: '白色图标',
  iconGray: '灰色图标',
  surface: '玻璃表面',
  otherWhite: '邻近按钮白色',
  otherGray: '邻近按钮灰色',
  pageLeft: '页面对照点',
})) {
  row(label, ...[idle, white, press, pull, clear, end].map((s) => fixed(s[key], 5)));
}
console.log(
  'Verified menu geometry, release model and ' +
    checked +
    ' rows of RESULTS.md against the packaged measurements.'
);

// Keep the symptom index useful when a source file, test or heading moves.
// Only check repository links. Reports also run offline in the source ZIP.
const pitfalls = await read('PITFALLS.md');
const ids = [...pitfalls.matchAll(/^(?:### |\| )([A-Z]\d{2,})\s/gm)].map((m) => m[1]);
assert.equal(new Set(ids).size, ids.length, 'Duplicate PITFALLS.md entry');
async function checkLocalLinks(name, source) {
  const links = new Set(
    [...source.matchAll(/\]\(([^)]+)\)/g)]
      .map((m) => m[1])
      .filter((link) => !/^([a-z]+:|\/\/)/i.test(link))
  );
  for (const link of links) {
    const [file, anchor] = link.split('#');
    if (file) await access(new URL('../' + file, import.meta.url));
    if (!anchor) continue;
    const doc = file ? await read(file) : source;
    const headings = [...doc.matchAll(/^#+ (.+)$/gm)].map((m) =>
      m[1].toLowerCase().replaceAll(' ', '-')
    );
    assert(
      doc.includes('id="' + anchor + '"') || headings.includes(anchor),
      'Broken link in ' + name + ' to ' + link
    );
  }
  return links.size;
}
const pitfallLinks = await checkLocalLinks('PITFALLS.md', pitfalls);
const indexLinks = await checkLocalLinks('AGENTS.md', await read('AGENTS.md'));
console.log(
  'Verified',
  ids.length,
  'pitfalls,',
  pitfallLinks,
  'local references and',
  indexLinks,
  'project index links.'
);
