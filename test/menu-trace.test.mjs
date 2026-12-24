import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { inspectMenuGap, summarizeMenuTrace, summarizeMenuRuns } from '../tools/menu-trace.mjs';
import {
  displayWindow,
  finishTrace,
  frameTimes,
  median,
  summarizeLoadingTrace,
} from '../tools/compositor-trace.mjs';

test('archived compositor traces keep the original metadata and all stream chunks', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'lg-trace-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'capture.json.gz');
  const events = [{ name: 'Display::FrameDisplayed', ts: 149, ph: 'I' }];
  const raw = JSON.stringify({ metadata: { test: '帧时' }, traceEvents: events });
  const chunks = [raw.slice(0, 22), raw.slice(22)];
  let ready;
  const cdp = {
    once(name, fn) {
      assert.equal(name, 'Tracing.tracingComplete');
      ready = fn;
    },
    send(name, options) {
      if (name === 'Tracing.end') return ready({ stream: 'capture' });
      assert.equal(options.handle, 'capture');
      if (name === 'IO.read') return { data: chunks.shift(), eof: !chunks.length };
      assert.equal(name, 'IO.close');
    },
  };
  assert.deepEqual(await finishTrace(cdp, file), events);
  assert.equal(gunzipSync(await readFile(file)).toString(), raw);
  chunks.push(raw);
  const dropped = {
    ...cdp,
    once: (name, fn) => cdp.once(name, (e) => fn({ ...e, dataLossOccurred: true })),
  };
  await assert.rejects(finishTrace(dropped), /dropped trace data/);
});

test('display rate and maximum gap include stalls at either edge of the sample', () => {
  const events = [600, 700, 620, 580, 560, 640, 0].map((t) => ({
    name: 'Display::FrameDisplayed',
    ts: t * 1000,
    ph: 'I',
  }));
  // [100, 700) ms has a 460 ms wait and then five presentations.
  const window = displayWindow(events, 100000, 700000);
  assert.equal(window.frames, 5);
  assert.equal(window.fps, 5 / 0.6);
  assert.equal(window.p95ms, 20);
  assert.deepEqual([window.gapStart, window.gapEnd, window.maxMs], [100000, 560000, 460]);
  const tail = displayWindow(events, 560000, 950000);
  assert.deepEqual([tail.gapStart, tail.gapEnd, tail.maxMs, tail.p95ms], [700000, 950000, 250, 60]);
  const empty = displayWindow(events, 100000, 500000);
  assert.deepEqual([empty.fps, empty.maxMs, empty.p95ms], [0, 400, null]);
  const draw = 'Display::DrawAndSwap';
  events.push(...[100, 200, 700].map((t) => ({ name: draw, ts: t * 1000, ph: 'X' })));
  const swaps = displayWindow(events, 100000, 700000, draw);
  assert.deepEqual([swaps.frames, swaps.p95ms, swaps.maxMs], [2, 100, 500]);
  assert.deepEqual(displayWindow(events, 100000, 700000), window);
});

test('coincident presentation reports collapse without rounding or dropping other events', () => {
  const display = 'Display::FrameDisplayed';
  const times = [200, 100, 200, 100, 101, 500];
  const events = [display, 'Display::DrawAndSwap', 'scrolled'].flatMap((name) =>
    times.map((ts) => ({ name, ts, ph: 'I' }))
  );
  assert.deepEqual(frameTimes(events, display, 100, 500), [100, 101, 200, 500]);
  assert.deepEqual(frameTimes(events, 'scrolled', 100, 500), [100, 100, 101, 200, 200, 500]);
  const view = displayWindow(events, 100, 500);
  assert.deepEqual([view.frames, view.sameTime, view.p95ms], [3, 2, 0.099]);
  const draws = displayWindow(events, 100, 500, 'Display::DrawAndSwap');
  assert.deepEqual([draws.frames, draws.sameTime], [5, 0]);
  const single = displayWindow(events, 150, 500);
  assert.deepEqual([single.frames, single.sameTime, single.p95ms], [1, 1, null]);
  assert.equal(median([view, single], 'p95ms'), null);
  assert.equal(median([view, single], 'frames'), 2);
});

test('loading traces split asynchronous compiler work at dispatch and clip concurrent tails', () => {
  const mark = (name, ms) => ({ name, ts: ms * 1000, ph: 'I' });
  const compile = (ms, dur, tid) => ({
    ...mark('CompileShaderFXC', ms),
    pid: 1,
    tid,
    dur: dur * 1000,
    ph: 'X',
  });
  const events = [
    mark('warm-begin', 20),
    mark('warm-dispatch-end', 50),
    mark('warm-finish', 140),
    ...[30, 45, 125].map((ms) => mark('Display::FrameDisplayed', ms)),
    compile(10, 60, 1),
    compile(42, 48, 2),
    compile(100, 60, 2),
    compile(140, 10, 3),
  ];
  assert.deepEqual(summarizeLoadingTrace(events), {
    frames: 3,
    waitMs: 80,
    fxc: 3,
    sync: 0,
    async: 0,
    fxcMs: 110,
    tailFXCms: 80,
    waitFXCms: 70,
  });
  assert.deepEqual(summarizeLoadingTrace(events, { timing: true }), { frames: 3, waitMs: 80 });
  for (const input of ['cold-down', 'sheet-down', 'cold-open']) {
    const shown = [...events, mark(input, 175), compile(171, 38, 5)];
    const frame = summarizeLoadingTrace(shown);
    assert.equal(frame.fxc, 3);
    assert.equal(frame.fxcMs, 110);
    assert.equal(frame.revealToInputMs, 35);
    assert.equal(frame.revealFXCms, 24);
    assert(!('revealFXCms' in summarizeLoadingTrace(shown, { timing: true })));
  }
  assert.throws(() => summarizeLoadingTrace([...events, mark('sheet-down', 120)]), /before/);
  const menu = [...events, mark('cold-down', 160)];
  assert.equal(summarizeLoadingTrace([...menu, mark('cold-rest', 211)]).prepThroughRestMs, 191);
  assert.throws(() => summarizeLoadingTrace([...menu, mark('cold-rest', 150)]), /settled before/);
  const aborted = [...events, mark('warm-abort', 48)];
  assert.equal(summarizeLoadingTrace(aborted).abortToPresentMs, null);
  const attempts = summarizeLoadingTrace([...events, mark('Display::DrawAndSwap', 80)]);
  assert.deepEqual([attempts.frames, attempts.draws, attempts.drawWaitMs], [3, 1, 60]);
  assert.equal(
    summarizeLoadingTrace([...aborted, mark('Display::FrameDisplayed', 150)]).abortToPresentMs,
    102
  );
  assert.throws(() => summarizeLoadingTrace(events.slice(1)), /loading marks/);
});

test('a raw menu wait distinguishes missing clocks and tracing from simultaneous thread stalls', () => {
  const mark = (name, t) => ({ name, ph: 'I', ts: t * 1000 });
  const task = (name, t, d, pid = 1) => ({
    ...mark(name, t),
    ph: 'X',
    dur: d * 1000,
    pid,
    tid: 1,
  });
  const events = [
    mark('cold-down', 20),
    mark('cold-open', 46),
    mark('Display::FrameDisplayed', 80),
    mark('Display::FrameDisplayed', 100),
    mark('cold-end', 300),
    task('Draw', 29, 8),
    { ...task('Draw', 40, 50), tdur: 2800 },
    task('Draw', 36, 36, 2),
    task('Too short', 5, 22),
    task('Outside', 80, 80),
    { name: 'thread_name', args: { name: 'Viz' }, pid: 1, tid: 1 },
  ];
  const gap = inspectMenuGap(events, 'cold');
  assert.deepEqual([gap.startMs, gap.endMs, gap.waitMs, gap.waitFXCms], [0, 60, 60, null]);
  const between = inspectMenuGap(events, 'cold', { presented: true });
  assert.deepEqual([between.origin, between.startMs, between.waitMs], ['cold-open', 34, 20]);
  assert.deepEqual(gap.tasks, [
    { thread: 'Viz', name: 'Draw', startMs: 20, wallMs: 50, cpuMs: 2.8, overlapMs: 40 },
    { thread: '2/1', name: 'Draw', startMs: 16, wallMs: 36, cpuMs: null, overlapMs: 36 },
  ]);
  const dawn = [...events, { ...task('CompileShaderFXC', 85, 10), cat: 'gpu.dawn' }];
  assert.equal(inspectMenuGap(dawn, 'cold').waitFXCms, 0);
  dawn.push(task('CompileShaderFXC', 10, 46), task('CompileShaderFXC', 42, 24, 2));
  assert.equal(inspectMenuGap(dawn, 'cold').waitFXCms, 46);
  assert.equal(inspectMenuGap(dawn, 'cold').peakFXC.overlapMs, 36);
  assert.equal(inspectMenuGap(dawn.slice(1), 'cold').waitMs, 34);
  assert.throws(() => inspectMenuGap(events, 'third'), /third marks/);
});

test('first-menu summaries separate versions, preserve missing clocks and count shader hits by process', () => {
  const sample = (source, waitMs) => ({
    source,
    file: source + '-' + waitMs,
    trace: 'full',
    input: 'click',
    passes: ['cold', 'second', 'third'].map((pass) => ({
      pass,
      waitMs,
      waitFXCms: 10,
      inputToRestMs: waitMs + 20,
      drawMs: 4,
      drawCpuMs: 1,
      intervals: { inputGap: [-10, waitMs - 10], compiles: [] },
    })),
  });
  const runs = [sample('base', 30), sample('working', 40), sample('base', 70)];
  const c = { stage: 'pixel', label: 'blur', startMs: -30, endMs: 0, wallMs: 30, overlapMs: 0 };
  runs[0].passes[0].intervals.compiles.push(c, { ...c, stage: 'vertex', label: 'other' });
  runs[0].passes[2].intervals.compiles.push({ ...c, endMs: -5, wallMs: 25 });
  runs[2].passes[0].drawCpuMs = null;
  const { timings, shaders } = summarizeMenuRuns(runs);
  assert.equal(timings.length, 6);
  assert.deepEqual(timings[0], {
    source: 'base',
    n: 2,
    pass: 'cold',
    inputToRestMs: 70,
    waitMs: 50,
    worstWaitMs: 70,
    waitFXCms: 10,
    drawMs: 4,
    drawCpuMs: null,
  });
  assert.equal(timings[3].waitMs, 40);
  const vertex = summarizeMenuRuns(runs, { stage: 'vertex' });
  assert.deepEqual(vertex.timings, timings);
  assert.deepEqual(
    vertex.shaders.map((row) => row.label),
    ['other']
  );
  assert.throws(() => summarizeMenuRuns(runs, { stage: 'compute' }), /shader stage/);
  assert.throws(() => summarizeMenuRuns([...runs, { ...runs[0], catalog: true }]), /Mixed recordings/);
  assert.deepEqual(shaders, [
    {
      source: 'base',
      n: 2,
      label: 'blur',
      count: 1,
      peak: { file: 'base-30', pass: 'cold', overlapMs: 10, wallMs: 30 },
    },
  ]);
  const display = { ...runs[0], trace: 'display' };
  assert.throws(() => summarizeMenuRuns([...runs, display]), /Mixed recordings/);
  const light = summarizeMenuRuns([display]);
  assert(!('waitFXCms' in light.timings[0]));
  assert.deepEqual(light.shaders, []);
  assert.deepEqual(light.loading, []);
  const warmed = {
    ...display,
    loading: {
      budgetMs: 1200,
      readyMs: 1250,
      prewarmed: true,
      prewarmMs: 530,
      waitMs: 240,
      abortLagMs: null,
    },
  };
  assert.deepEqual(summarizeMenuRuns([warmed]).loading, [
    {
      source: 'base',
      n: 1,
      completed: 1,
      budgetMs: 1200,
      readyMs: 1250,
      prewarmMs: 530,
      waitMs: 240,
      abortLagMs: null,
    },
  ]);
  const complete = [1470, 2900, 1900].map((prepThroughRestMs) => ({
    ...warmed,
    loading: { ...warmed.loading, prepThroughRestMs },
  }));
  assert.equal(summarizeMenuRuns(complete).loading[0].prepThroughRestMs, 1900);
  assert.throws(() => summarizeMenuRuns([warmed, display]), /budgetMs/);
  assert.throws(() => summarizeMenuRuns([warmed, { ...warmed, colorScheme: 'dark' }]), /colorScheme/);
});

test('menu trace separates presentation from callbacks and merges parallel shader intervals', () => {
  const mark = (name, t) => ({ name, pid: 10, tid: 1, ts: t * 1000, ph: 'I' });
  const task = (name, t, d, tid) => ({ ...mark(name, t), ph: 'X', dur: d * 1000, tid });
  const events = [
    { name: 'thread_name', args: { name: 'CrGpuMain' }, pid: 10, tid: 2 },
    mark('cold-open', 100),
    mark('cold-setup', 110),
    mark('glass-draw-begin', 114),
    mark('glass-draw-end', 116),
    mark('glass-callback', 118),
    mark('glass-callback', 170),
    mark('cold-rest', 171),
    mark('cold-end', 200),
    mark('Display::FrameDisplayed', 120),
    mark('Display::FrameDisplayed', 180),
    mark('Display::FrameDisplayed', 191),
    task('RunTask', 99, 12, 1),
    task('RunTask', 98, 66, 2),
    task('RunTask', 100, 90, 3),
    { ...task('RasterDecoderImpl::DoEndRasterCHROMIUM::Flush', 99, 63, 2), tdur: 3200 },
    // Out of order, concurrent and crossing the measurement boundaries.
    task('CompileShaderFXC', 153, 34, 3),
    task('CompileShaderFXC', 95, 15, 4),
    task('CompileShaderFXC', 114, 22, 4),
    task('CompileShaderFXC', 116, 16, 5),
    task('CompileShaderFXC', 210, 10, 5),
  ];
  const row = summarizeMenuTrace(events, 'cold');
  assert.deepEqual([row.firstMs, row.gapMs, row.rAFms, row.drawMs], [20, 60, 52, 2]);
  assert.deepEqual([row.inputToRestMs, row.waitMs, row.waitFXCms], [71, 60, 43]);
  assert.equal(row.drawCpuMs, null);
  assert.equal(row.drawFXCms, 2);
  const cpu = summarizeMenuTrace(
    [
      ...events,
      { ...mark('glass-draw-end', 150), tts: 18290 },
      { ...mark('glass-draw-begin', 122), tts: 17000 },
    ],
    'cold'
  );
  assert.deepEqual(cpu.intervals.slowestDraw, [22, 50]);
  assert.deepEqual([cpu.drawMs, cpu.drawCpuMs, cpu.drawFXCms], [28, 1.29, 14]);
  assert.deepEqual([row.mainMs, row.gpuMs, row.flushMs, row.renderMs], [12, 66, 63, null]);
  assert.deepEqual([row.fxc, row.firstFXCms, row.gapFXCms], [4, 16, 43]);
  assert.deepEqual(row.intervals.displayGap, [20, 80]);
  assert.equal(row.intervals.raster.cpuMs, 3.2);
  assert.equal(row.intervals.main.cpuMs, null);
  assert.equal(row.intervals.raster.overlapMs, 42);
  assert.equal(row.intervals.longSubmissions.length, 1);
  assert.equal(row.intervals.longestCompile.stage, null);
  const light = summarizeMenuTrace(events, 'cold', { timing: true });
  assert.equal(light.waitMs, row.waitMs);
  assert.deepEqual(light.intervals.displayGap, row.intervals.displayGap);
  assert(!('fxc' in light) && !('compiles' in light.intervals));
  const idle = events.map((e) => (e.name === 'cold-end' ? mark('cold-end', 400) : e));
  assert.equal(summarizeMenuTrace(idle, 'cold').waitMs, 60);
  const init = (tid, label) => ({
    ...task('CreatePipelineAsyncEvent::InitializeImpl', 145, 53, tid),
    args: { label },
  });
  const tagged = summarizeMenuTrace(
    [
      ...events,
      task('RenderPipelineD3D11::CreatePixelShader', 188, 1, 3),
      task('ShaderModuleD3D11::Compile', 152, 36, 3),
      task('RenderPipelineD3D11::CreateVertexShader', 151, 1, 3),
      task('CompileShaderFXC', 148, 2, 3),
      task('ShaderModuleD3D11::Compile', 147, 4, 3),
      init(3, 'Some blur '),
      { ...init(3, 'Different process'), pid: 90 },
      init(2, 'Other worker'),
      // The following compilation has no creation event of its own.
      task('CompileShaderFXC', 145, 1, 3),
      task('ShaderModuleD3D11::Compile', 145, 2, 3),
    ],
    'cold'
  );
  assert.equal(tagged.intervals.longestCompile.label, 'Some blur');
  assert.equal(tagged.intervals.longestCompile.creation, 'async');
  const precompiled = summarizeMenuTrace(
    [
      ...events,
      { ...init(3, 'Prepared'), name: 'DeviceBase::APICreateRenderPipeline' },
      task('ShaderModuleD3D11::Compile', 152, 36, 3),
      task('RenderPipelineD3D11::CreatePixelShader', 188, 1, 3),
    ],
    'cold'
  );
  const cached = precompiled.intervals.longestCompile;
  assert.deepEqual([cached.creation, cached.label, cached.stage], ['sync', 'Prepared', 'pixel']);
  assert.deepEqual(
    tagged.intervals.compiles.filter((c) => c.tid === 3).map((c) => c.stage),
    [null, 'vertex', 'pixel']
  );
  const click = summarizeMenuTrace(
    [...events, mark('cold-down', 60), task('CompileShaderFXC', 45, 30, 5)],
    'cold'
  );
  assert.deepEqual([click.pressMs, click.pressFXCms, click.fxc, click.firstFXCms], [40, 20, 4, 16]);
  assert.deepEqual([click.inputToRestMs, click.waitMs, click.waitFXCms], [111, 60, 36]);
  assert.deepEqual(click.intervals.inputGap, [-40, 20]);
  assert.throws(
    () =>
      summarizeMenuTrace(
        events.filter((e) => e.name !== 'Display::FrameDisplayed'),
        'cold'
      ),
    /Too few/
  );
});
