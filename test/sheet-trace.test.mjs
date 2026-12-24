import assert from 'node:assert/strict';
import test from 'node:test';
import { displayWindow } from '../tools/compositor-trace.mjs';
import { inspectSheetGap, inspectSheetShader, sheetScrollWindows } from '../tools/sheet-trace.mjs';

const mark = (name, ms) => ({ name, ts: ms * 1000, ph: 'I' });
const scroll = (ms) => mark('scrolled', ms);
const presented = (ms) => mark('Display::FrameDisplayed', ms);

test('late scroll after a stalled slide stays in the sample with its own frame times', () => {
  const events = [
    mark('warm-begin', 0),
    mark('sheet-down', 10),
    mark('slide', 100),
    mark('swipe', 950),
    mark('swipe-move', 980),
    mark('sheet-expand', 990),
    scroll(1000),
    scroll(1020),
    scroll(1100),
    ...[999, 1000, 1020, 1020, 1070, 1100].map(presented),
  ];
  const { start, end, scroll: active } = sheetScrollWindows(events, { touch: true });
  const opening = displayWindow(events, start, end);
  assert.deepEqual([start, end], [300000, 900000]);
  assert.deepEqual([opening.frames, opening.p95ms, opening.maxMs], [0, null, 600]);
  assert.deepEqual(active, {
    firstScrollMs: 900,
    expandMs: 890,
    prepThroughScrollMs: 1000,
    inputToScrollMs: 990,
    touchToMoveMs: 30,
    touchToScrollMs: 50,
    scrollEvents: 3,
    scrollSpanMs: 100,
    scrollFrames: 3,
    scrollSameTime: 1,
    scrollFps: 30,
    scrollP95ms: 50,
    scrollMaxMs: 50,
  });
});

test('a lone wheel marker or simultaneous scroll events cannot define a scroll interval', () => {
  for (const markers of [[scroll(102)], [scroll(102), scroll(102)]]) {
    const { scroll: active } = sheetScrollWindows([mark('slide', 10), ...markers]);
    assert.equal(active.firstScrollMs, 92);
    assert.equal(active.scrollEvents, markers.length);
    assert.equal(active.scrollSpanMs, 0);
    assert.equal(active.scrollFps, null);
    assert.equal(active.scrollMaxMs, null);
    assert.equal(active.scrollP95ms, null);
    assert(!('inputToScrollMs' in active));
    assert(!('prepThroughScrollMs' in active));
  }
});

test('an empty or mistimed sheet gesture is not a slow frame', () => {
  const slide = mark('slide', 100);
  assert.throws(() => sheetScrollWindows([slide]), /No scroll/);
  assert.throws(() => sheetScrollWindows([slide, scroll(80)]), /preceded the opening/);
  assert.throws(() => sheetScrollWindows([slide, mark('sheet-expand', 50), scroll(120)]), /Expansion/);
  assert.throws(
    () => sheetScrollWindows([slide, mark('warm-begin', 110), scroll(120)]),
    /Loading started after/
  );
  assert.throws(() => sheetScrollWindows([slide, scroll(120)], { touch: true }), /No touch/);
  assert.throws(
    () => sheetScrollWindows([slide, mark('swipe', 140), mark('swipe-move', 160), scroll(120)]),
    /preceded the touch/
  );
});

test('a long presentation task during entry is separate from the compiler and scroll windows', () => {
  const events = [
    mark('sheet-down', 5),
    mark('slide', 100),
    mark('slide-end', 900),
    ...[310, 450, 480, 550, 600, 640, 680, 720, 760, 800, 840, 880].map(presented),
    scroll(490),
    scroll(640),
    { ...mark('Present', 306), ph: 'X', dur: 136000, tdur: 6400 },
    { ...mark('CompileShaderFXC', 420), ph: 'X', dur: 50000, cat: 'gpu.dawn' },
  ];
  const gap = inspectSheetGap(events, 'overlap');
  assert.equal(gap.clipped, false);
  assert.deepEqual([gap.startMs, gap.endMs, gap.waitMs, gap.waitFXCms], [210, 350, 140, 30]);
  const first = gap.tasks[0];
  assert.deepEqual([first.name, first.wallMs, first.cpuMs, first.overlapMs], ['Present', 136, 6.4, 132]);
  const input = inspectSheetGap(events, 'input');
  assert(input.clipped);
  assert.equal(input.startMs, -95);
  assert.equal(input.waitFXCms, 0);
  const active = inspectSheetGap(events, 'scroll');
  assert.equal(active.waitMs, 60);
  assert.equal(active.waitFXCms, 0);
  assert.throws(() => inspectSheetGap([mark('slide', 10), scroll(50)], 'scroll'), /Missing or empty/);
  assert.throws(() => inspectSheetGap(events, 'slide'), /Unknown/);
});

test('a shader crossing loading and scroll boundaries counts once per elapsed interval', () => {
  const compile = (tid, start, end, label) => {
    const task = { pid: 1, tid, ph: 'X', ts: start * 1000, dur: (end - start) * 1000 };
    const fx = { ...task, name: 'CompileShaderFXC' };
    if (!label) return [fx];
    return [fx, { ...task, name: 'CreatePipelineAsyncEvent::InitializeImpl', args: { label } }];
  };
  const events = [
    mark('warm-begin', 10),
    mark('warm-finish', 60),
    mark('sheet-down', 100),
    mark('slide', 150),
    scroll(200),
    scroll(240),
    ...compile(1, 120, 215, 'D16 LinearGradient8'),
    ...compile(2, 195, 270, 'D24 LinearGradient8'),
    ...compile(3, 0, 110, 'D16 LinearGradient8'),
    ...compile(4, 110, 180, 'D16 LinearGradient4'),
    ...compile(5, 110, 190),
  ];
  const report = inspectSheetShader(events, 'LinearGradient8');
  assert.deepEqual(
    [report.loadingFXCms, report.revealFXCms, report.beforeScrollFXCms, report.scrollFXCms],
    [50, 40, 90, 40]
  );
  assert.equal(report.unlabelledFXC, 1);
  assert.deepEqual(
    report.compiles.map((c) => c.startMs),
    [-150, -30, 45]
  );
  assert.deepEqual(
    report.compiles.map((c) => c.wallMs),
    [110, 95, 75]
  );
  assert.equal(report.compiles[2].label, 'D24 LinearGradient8');
  assert.equal(inspectSheetShader(events, 'Other').scrollFXCms, 0);
});

test('shader reports distinguish missing coverage from a measured zero', () => {
  const events = [mark('slide', 50), scroll(100)];
  assert.throws(() => inspectSheetShader(events, 'Blur'), /Missing Dawn/);
  events.push({ cat: 'gpu.dawn', name: 'Task' });
  const report = inspectSheetShader(events, 'Blur');
  assert.equal(report.input, 'slide');
  assert.equal(report.loadingFXCms, null);
  assert.equal(report.revealFXCms, null);
  assert.equal(report.beforeScrollFXCms, 0);
  assert.equal(report.scrollFXCms, null);
  assert.throws(() => inspectSheetShader([...events, mark('warm-begin', 2)], 'Blur'), /loading marks/);
});
