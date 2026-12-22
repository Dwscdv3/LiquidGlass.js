// Combine only the fixed set of test fixtures below. No page captures,
// external video, window titles or user profiles are included.
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { measureContact } from '../test/measure-contact.mjs';
import { menuErrors, previousFrames, referenceFrames } from '../test/menu-reference.mjs';

const read = async (key) => JSON.parse(await readFile('.test-output/' + key + '.json', 'utf8'));
const paths = ['chrome', 'edge', 'chrome-experimental'];
const report = {
  notes: {
    vector:
      'Cross-axis error in CSS pixels on projected straight lines. Windows uses FP16 window capture. Remaining profiles are forced in Chromium.',
    cards:
      'Windows FP16 Y relative to the white marker at 100 on the offline component page. The buttons card uses a shared #525d77 background. The group retains its original artwork. Continuity brackets the last frame of ten interactions in both themes. Material measurements compare the centre of a control on #334eaf with the ink hidden, including a density change while the menu is open and the 352–368 ms return of the date and list pickers.',
    gallery:
      'Offline synthetic 色廊 fixture. Linear Windows FP16 Y normalized to the test window CSS white of 100. The search sample is a small patch on the long upper edge.',
    edges:
      'True device scale factors. Samples run inwards from each edge, starting at the first painted pixel. Channel values here are SDR screenshot codes.',
    ripple:
      'DOM mask radius in CSS pixels and center opacity while held and at 80, 144, 192 and 320 ms after release. A zero-alpha mask contributes no light. The non-glass segment is checked separately for absence of light.',
    scRGB:
      'Windows Graphics Capture FP16 green channel on the isolated test window. Values describe the compositor output.',
    pressGeometry:
      'DOM motion samples. Face/label/ink contain the centre x, centre y, width and height in CSS pixels.',
    contactInk:
      'Windows FP16 RGB converted to Y relative to CSS white=100. First and repeated press times are relative to pointerdown.',
    density:
      '1x Chromium. Variation and shimmer are relative std. dev. in percent, width is FWHM in device pixels.',
    menuCheck:
      'WGC data from independent menu returns, with min coverage, surface, rim and glyph counts. Row peaks use CSS white=1.',
    motion: 'Screenshot red-channel change with refraction enabled vs disabled. Tests at DPR 1 and 2.',
    contact:
      'Touch injection. Matrix is [a,b,c,d,tx,ty]. The absolute count of changed pixels depends on the fixture.',
    handoff:
      'Max CSS-pixel displacement between the two states at exactly the same time. dt is in seconds.',
    contours:
      'Signed distance at a rendered 50% boundary mismatch, in CSS px. Chrome vs web model, not a comparison to an iPhone.',
    preview:
      'x, y, width, height and corner radius in CSS pixels, before and after tapping the preview.',
    trajectory:
      'DOM box coordinates in a 229 × 259 crop of a 960 × 540 video, in presentation order. Measurements precede paint filters. See test/menu-reference.mjs for details.',
    phone:
      'Pull-down edges in CSS pixels, toolbar runs at 3x, static rims, active crests and WGC RGB fixtures relative to CSS white=100. Neutral and color entries are numeric errors from the in-memory comparisons. See HDR-PHONE.md.',
    timing:
      'Milliseconds. rAF callback intervals and CPU submission, not physical frame presentation. Default cold samples each launch a new browser process.',
  },
  browsers: {},
};
for (const key of paths) {
  const id = key === 'edge' ? 'msedge' : key;
  const press = await read(id + '-press-live');
  const { idle, hover, release, press: down, pull, white, clear, end } = press.scRGB;
  assert(press.hdrAfter && press.light === 'avif');
  assert.equal(press.experimentalPlatforms, key === 'chrome-experimental');
  for (const k of ['iconWhite', 'iconGray', 'surface', 'otherWhite', 'otherGray']) {
    assert(Math.abs(hover[k] - idle[k]) < 0.005 && Math.abs(release[k] - idle[k]) < 0.005);
  }
  for (const [sample, lit] of [
    [white, ['iconWhite']],
    [down, ['iconGray']],
    [clear, ['surface']],
    [pull, ['iconGray', 'surface']],
    [end, []],
  ]) {
    for (const k of Object.keys(idle)) {
      if (lit.includes(k)) assert(sample[k] > idle[k] * (sample === pull ? 1.1 : 1.5));
      else assert(Math.abs(sample[k] - idle[k]) < 0.01, k + ' changed under a remote contact');
    }
  }
  assert(down.iconGray > pull.iconGray);
  const data = (report.browsers[key] = { windowCapture: press });
  data.vector = {};
  for (const profile of ['srgb', 'display-p3-d65', 'hdr10', 'rec2020', 'windows'])
    data.vector[profile] = await read(key + '-vector-' + profile);
  data.gallery = await read(key + '-gallery-hdr');
  data.cards = {};
  for (const kind of ['buttons', 'group', 'continuity'])
    data.cards[kind] = await read(key + '-' + kind + '-hdr');
  data.edges = await read(key + '-edges');
  data.ripple = await read(key + '-ripple');
  const emission = await read(id + '-ink-live');
  assert(emission.hdrAfter && emission.light === 'avif');
  assert.equal(emission.experimentalPlatforms, key === 'chrome-experimental');
  data.contactInk = emission.phases;
  data.menuCheck = await read(
    (key === 'chrome-experimental' ? 'chrome-experimental' : id + '-normal') + '-menu-check'
  );
  assert.equal(data.menuCheck.trials.length, 10);
  data.phone = {
    pullDown: await read(key + '-pull'),
    toolbar: await read(key + '-toolbar'),
    navigation: await read(key + '-toolbar-measurements'),
    rim: await read(key + '-phone-rim'),
    crest: await read(id + '-phone-edge-3x'),
    crestNative: await read(id + '-phone-edge'),
    edgeSDR: await read(key + '-edge-sdr'),
    spots: await read(key + '-phone-light'),
    levels: await read(id + '-phone-levels'),
    panel: await read(id + '-phone-panel'),
    neutral: await read(key + '-phone-neutral'),
    color: await read(key + '-phone-color'),
    dots: await read(key + '-dot-scale'),
    capsule: await read(key + '-capsule'),
    tab: await read(key + '-tab-samples'),
    panelLight: await read(key + '-spot'),
  };
  for (const [property, filename] of Object.entries({
    lab: 'verify',
    pressGeometry: 'geometry',
    searchGeometry: 'search-scale',
    ink: 'ink',
    density: 'density',
    motion: 'motion',
    contact: 'contact',
    menu: 'menu',
    replay: 'replay',
    handoff: 'handoff',
    contours: 'contour',
    preview: 'context',
    offlinePreview: 'offline-context',
    lenses1: 'optics-1',
    lenses2: 'optics-2',
  })) {
    data[property] = await read(key + '-' + filename);
  }
  assert.equal(data.lab.version, data.motion.version);
  for (const { preview, viewer } of [data.preview, data.offlinePreview]) {
    assert.equal(preview.length, 5);
    assert.equal(viewer.length, 5);
    preview.forEach((m, i) => assert(Math.abs(m - viewer[i]) < 0.05));
  }
  for (const m of Object.values(data.replay)) {
    assert(m.release.mae < 1.8 && m.height.mae < 1.15 && m.symbol.mae < 8);
    assert(m.light.center >= 250 && m.light.bridge >= 250);
  }
  assert.equal(data.contact.rest.changed, data.contact.cancelled.changed);
  for (const sample of Object.values(data.handoff))
    assert(sample.press < 0.02 && sample.close < 0.02 && sample.reopen < 0.02);
  for (const sample of data.contours) assert(sample.maxErrorCSS < 0.5);
  for (const scale of [1, 2]) {
    const m = data.menu[scale];
    assert(m.trajectory.outline.mae < 1.9 && m.trajectory.rows.mae < 1.6);
    assert(m.refractedFrost.pixels > 20 * scale * scale);
    assert(m.frostedCenter.pixels > 150 * scale * scale);
    assert(m.textWarp.pixels > 40 * scale * scale);
  }
  if (key !== 'chrome-experimental') {
    data.benchmark = await read(key + '-motion-benchmark-phone-crest');
    data.phone.tap = await read(key + '-tap-benchmark-phone-crest');
  }
}
report.contactReference = measureContact();
report.menuReference = { frames: referenceFrames.flat(), previousChrome: menuErrors(previousFrames) };
report.previousHandoffChrome = await read('chrome-handoff-sampled-before');
report.previousVectorChrome = await read('chrome-legacy-vector-windows');
const extract = (r) => r.runs.filter((s) => s.variant === 'default');
report.coldMenuChrome = {
  before: extract(await read('chrome-first-menu-cold')),
  intermediate: extract(await read('chrome-first-menu-frost')),
  trajectory: extract(await read('chrome-first-menu-trajectory')),
  after: extract(await read('chrome-first-menu-final')),
  phone: extract(await read('chrome-first-menu-phone-crest')),
};
// The interactive colour comparison needs eight triples, not the whole report.
const swatches = {};
const fixture = report.browsers.chrome.phone.color[1];
for (const edge of ['left', 'bottom']) {
  swatches[edge] = {};
  for (const mode of ['off', 'base', 'neutral', 'on']) {
    const { rgb } = fixture[mode][edge + 'Crest'];
    assert(rgb.length === 3 && rgb.every(Number.isFinite));
    swatches[edge][mode] = rgb;
  }
}
await writeFile('demo/phone-crest.json', JSON.stringify(swatches) + '\n');
await writeFile('motion-measurements.json', JSON.stringify(report, null, 2) + '\n');
console.log('Verified saved HDR, motion, contact, contour, lens, menu and timing samples.');
