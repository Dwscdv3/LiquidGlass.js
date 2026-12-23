import assert from 'node:assert/strict';
import { frameTimes, coveredMs, shaderCompiles } from './compositor-trace.mjs';

const ms = (t) => +(t / 1000).toFixed(2);
function longestGap(times) {
  assert(times.length >= 2, 'Too few samples to measure an interval');
  let a = times[0],
    b = times[1];
  for (let i = 2; i < times.length; i++) {
    if (times[i] - times[i - 1] > b - a) [a, b] = [times[i - 1], times[i]];
  }
  return [a, b];
}

// Measure from input even if a compile straddles open(). The last five
// callbacks allow presentation to catch up. After the last presentation
// the display can be idle by design, so don't count the trailing silence.
function inputGap(events, input, end) {
  return longestGap([input, ...frameTimes(events, 'Display::FrameDisplayed', input, end)]);
}

// Inspect raw traces offline. Report the largest overlap for each task
// name and thread, including work that began before the press. Nested and
// concurrent tasks are observations, never additive causes of the wait.
export function inspectMenuGap(events, pass, { presented = false } = {}) {
  const mark = (name) => events.find((e) => e.name === pass + '-' + name)?.ts;
  const origin = !presented && mark('down') != null ? 'down' : 'open';
  const input = mark(origin);
  const end = mark('end');
  assert(input < end, 'Missing or inverted ' + pass + ' marks');
  const [a, b] = presented
    ? longestGap(frameTimes(events, 'Display::FrameDisplayed', input, end))
    : inputGap(events, input, end);
  const overlapMs = (e) => Math.min(b, e.ts + e.dur) - Math.max(a, e.ts);
  const threads = new Map();
  const peaks = new Map();
  let dawn = false;
  for (const e of events) {
    if (e.cat?.includes('gpu.dawn')) dawn = true;
    if (e.name === 'thread_name') threads.set(e.pid + '/' + e.tid, e.args.name);
    if (e.ph !== 'X' || !Number.isFinite(e.dur)) continue;
    const overlap = overlapMs(e);
    if (overlap < 8000) continue;
    const id = e.pid + '/' + e.tid;
    const key = id + '/' + e.name;
    if (!peaks.has(key) || overlap > peaks.get(key).overlap) peaks.set(key, { e, id, overlap });
  }
  const tasks = [...peaks.values()]
    .sort((x, y) => y.overlap - x.overlap)
    .map(({ e, id, overlap }) => ({
      thread: threads.get(id) ?? id,
      startMs: ms(e.ts - input),
      wallMs: ms(e.dur),
      cpuMs: Number.isFinite(e.tdur) ? ms(e.tdur) : null,
      overlapMs: ms(overlap),
      name: e.name,
    }));
  const shaders = shaderCompiles(events, a, b);
  const peak = shaders.reduce((best, e) => (!best || overlapMs(e) > overlapMs(best) ? e : best), null);
  return {
    origin: pass + '-' + origin,
    startMs: ms(a - input),
    endMs: ms(b - input),
    waitMs: ms(b - a),
    waitFXCms: dawn || peak ? coveredMs(shaders, a, b) : null,
    peakFXC: peak && { stage: peak.stage, label: peak.label, overlapMs: ms(overlapMs(peak)) },
    tasks,
  };
}

function median(rows, key) {
  const values = rows.map((p) => p[key]).sort((a, b) => a - b);
  if (!values.every(Number.isFinite)) return null;
  const n = rows.length;
  return +((values[(n - 1) >> 1] + values[n >> 1]) / 2).toFixed(1);
}

// Each recording is one fresh process. A pipeline may be compiled during
// any of the three opens. Count processes once and retain a specific
// example, without attributing a complete wait to a single worker.
export function summarizeMenuRuns(runs, { stage = 'pixel' } = {}) {
  assert(runs?.length, 'Expected a first-menu trace summary');
  assert(['pixel', 'vertex'].includes(stage), 'Expected a pixel or vertex shader stage');
  const { trace } = runs[0];
  assert(['full', 'display'].includes(trace), 'Run with GLASS_BENCH_TRACE=1 or display');
  const passes = ['cold', 'second', 'third'];
  const sources = new Map();
  for (const run of runs) {
    for (const key of [
      'input',
      'trace',
      'skia',
      'native',
      'deviceScaleFactor',
      'device',
      'backend',
      'colorScheme',
      'catalog',
    ])
      assert.equal(run[key], runs[0][key], 'Mixed recordings: ' + key);
    for (const key of ['budgetMs', 'abortMs'])
      assert.equal(run.loading?.[key], runs[0].loading?.[key], 'Mixed recordings: ' + key);
    assert.deepEqual(
      run.passes.map((p) => p.pass),
      passes
    );
    if (!sources.has(run.source)) sources.set(run.source, []);
    sources.get(run.source).push(run);
  }
  const timings = [],
    loading = [],
    shaders = [];
  for (const [source, samples] of sources) {
    const n = samples.length;
    if (samples[0].loading) {
      const rows = samples.map((r) => r.loading);
      const fields = ['readyMs', 'prewarmMs', 'waitMs', 'abortLagMs'];
      if (rows.some((r) => r.draws != null)) fields.push('frames', 'draws', 'drawWaitMs');
      if (rows.some((r) => r.abortToPresentMs != null)) fields.push('abortToPresentMs');
      if (rows.some((r) => r.revealToInputMs != null)) {
        fields.push('revealToInputMs');
        if (trace === 'full') fields.push('revealFXCms');
      }
      if (trace === 'full') fields.push('fxc', 'sync', 'async', 'fxcMs', 'tailFXCms', 'waitFXCms');
      loading.push({
        source,
        n,
        completed: rows.filter((r) => r.prewarmed).length,
        budgetMs: rows[0].budgetMs,
        ...Object.fromEntries(fields.map((key) => [key, median(rows, key)])),
      });
    }
    for (const [i, pass] of passes.entries()) {
      const rows = samples.map((r) => r.passes[i]);
      assert(rows.every((p) => Number.isFinite(p.waitMs) && Number.isFinite(p.inputToRestMs)));
      timings.push({
        source,
        n,
        pass,
        inputToRestMs: median(rows, 'inputToRestMs'),
        waitMs: median(rows, 'waitMs'),
        worstWaitMs: Math.max(...rows.map((p) => p.waitMs)),
        ...(trace === 'full' && { waitFXCms: median(rows, 'waitFXCms') }),
        drawMs: median(rows, 'drawMs'),
        drawCpuMs: median(rows, 'drawCpuMs'),
      });
    }
    if (trace !== 'full') continue;
    const byLabel = new Map();
    for (const run of samples) {
      const seen = new Set();
      for (const { pass, intervals } of run.passes) {
        const {
          compiles,
          inputGap: [a, b],
        } = intervals;
        for (const c of compiles) {
          if (c.stage !== stage || !c.label) continue;
          const label = c.label;
          if (!byLabel.has(label)) byLabel.set(label, { source, n, label, count: 0 });
          const row = byLabel.get(label);
          if (!seen.has(label)) row.count++;
          seen.add(label);
          // The stored overlapMs uses the post-open display gap. Use
          // the input gap here so a compile spanning open() is included.
          // Endpoints and durations are each rounded to 0.01 ms.
          const overlap = Math.min(c.wallMs, Math.max(0, Math.min(b, c.endMs) - Math.max(a, c.startMs)));
          if (!row.peak || overlap > row.peak.overlapMs)
            row.peak = { file: run.file, pass, overlapMs: +overlap.toFixed(2), wallMs: c.wallMs };
        }
      }
    }
    shaders.push(...[...byLabel.values()].sort((a, b) => b.peak.overlapMs - a.peak.overlapMs));
  }
  return { timings, shaders, loading };
}

// Trace timestamps and task durations are in microseconds. GPU-process CPU
// time (tdur) is optional and is not the execution time of GPU commands.
export function summarizeMenuTrace(events, pass, { timing = false } = {}) {
  const mark = (name) => {
    const e = events.find((e) => e.name === pass + '-' + name);
    assert(e, 'Missing ' + pass + '-' + name);
    return e;
  };
  const { ts: start, pid, tid } = mark('open');
  const down = events.find((e) => e.name === pass + '-down')?.ts;
  const rest = mark('rest').ts,
    end = mark('end').ts;
  const offset = (t) => ms(t - start);
  const displays = frameTimes(events, 'Display::FrameDisplayed', start, end);
  const [a, b] = longestGap(displays);
  const input = down ?? start;
  const [gapStart, gapEnd] = inputGap(events, input, end);
  const raf = [start, ...frameTimes(events, 'glass-callback', start, rest)];
  const [c, d] = longestGap(raf);
  const draws = frameTimes(events, 'glass-draw-begin', start, rest);
  const ends = frameTimes(events, 'glass-draw-end', start, rest);
  assert(draws.length && ends.length === draws.length, 'Missing draw marks');
  const durations = draws.map((t, i) => ends[i] - t);
  const draw = durations.indexOf(Math.max(...durations));
  // tts is the CPU clock of the emitting thread. A draw that spans a
  // compiler burst can have a large wall time but very little CPU time.
  const threadTime = (name, ts) =>
    events.find((e) => e.ts === ts && e.pid === pid && e.tid === tid && e.name === name)?.tts;
  const beginCPU = threadTime('glass-draw-begin', draws[draw]);
  const endCPU = threadTime('glass-draw-end', ends[draw]);
  const stats = {
    pass,
    ...(down != null && { pressMs: ms(start - down) }),
    setupMs: offset(mark('setup').ts),
    restMs: offset(rest),
    inputToRestMs: ms(rest - input),
    waitMs: ms(gapEnd - gapStart),
    firstMs: offset(displays[0]),
    gapMs: ms(b - a),
    rAFms: ms(d - c),
    drawMs: ms(durations[draw]),
    drawCpuMs: Number.isFinite(beginCPU) && endCPU >= beginCPU ? ms(endCPU - beginCPU) : null,
  };
  const intervals = {
    presented: displays.map(offset),
    callbacks: raf.map(offset),
    displayGap: [offset(a), offset(b)],
    inputGap: [offset(gapStart), offset(gapEnd)],
    callbackGap: [offset(c), offset(d)],
    slowestDraw: [offset(draws[draw]), offset(ends[draw])],
  };
  if (timing) return { ...stats, intervals };
  const threads = new Map(
    events.filter((e) => e.name === 'thread_name').map((e) => [e.pid + '/' + e.tid, e.args.name])
  );
  const thread = (e) => threads.get(e.pid + '/' + e.tid);
  const primary = (e) => e.pid === pid && e.tid === tid;
  const tasks = events.filter(
    (e) => e.ph === 'X' && Number.isFinite(e.dur) && e.ts < end && e.ts + e.dur > start
  );
  const shader = shaderCompiles(events, input, end);
  const overlap = (e) => Math.max(0, Math.min(b, e.ts + e.dur) - Math.max(a, e.ts));
  const detail = (e) => ({
    name: e.name,
    thread: thread(e) ?? e.tid,
    startMs: offset(e.ts),
    endMs: offset(e.ts + e.dur),
    wallMs: ms(e.dur),
    cpuMs: Number.isFinite(e.tdur) ? ms(e.tdur) : null,
    overlapMs: ms(overlap(e)),
    compileMs: coveredMs(shader, e.ts, e.ts + e.dur),
  });
  const peak = (condition) => {
    let max;
    for (const e of tasks) if (condition(e) && (!max || e.dur > max.dur)) max = e;
    return max ? detail(max) : null;
  };
  const main = peak((e) => primary(e) && e.name === 'RunTask');
  const flush = (e) => e.name.endsWith('DoEndRasterCHROMIUM::Flush');
  const raster = peak(flush);
  const gpu = peak((e) => thread(e) === 'CrGpuMain' && e.name === 'RunTask');
  const render = (e) => e.name === 'SkiaOutputSurfaceImplOnGpu::FinishPaintRenderPass';
  const passEnd = peak(render);
  const compiles = shader.map((e) => ({
    ...detail(e),
    pid: e.pid,
    tid: e.tid,
    creation: e.creation,
    label: e.label,
    stage: e.stage,
  }));
  const longest = shader.reduce(
    (best, e, i) => (e.ts + e.dur > start && (best < 0 || e.dur > shader[best].dur) ? i : best),
    -1
  );
  const peaks = Object.fromEntries(
    ['UpdateLayoutTree', 'Layout', 'Paint', 'RasterTask', 'Display::DrawAndSwap'].map((name) => [
      name,
      peak((e) => e.name === name),
    ])
  );
  // A long submit may start before open. Keep both boundaries. The trace
  // won't identify a dependency between a worker and a particular submit.
  return {
    ...stats,
    ...(down != null && { pressFXCms: coveredMs(shader, down, start) }),
    waitFXCms: coveredMs(shader, gapStart, gapEnd),
    drawFXCms: coveredMs(shader, draws[draw], ends[draw]),
    mainMs: main?.wallMs ?? null,
    gpuMs: gpu?.wallMs ?? null,
    flushMs: raster?.wallMs ?? null,
    renderMs: passEnd?.wallMs ?? null,
    fxc: shader.filter((e) => e.ts + e.dur > start).length,
    firstFXCms: coveredMs(shader, start, displays[0]),
    gapFXCms: coveredMs(shader, a, b),
    intervals: {
      ...intervals,
      main,
      gpu,
      raster,
      render: passEnd,
      ...peaks,
      longestCompile: compiles[longest] ?? null,
      compiles,
      longSubmissions: tasks
        .filter((e) => (flush(e) || render(e)) && e.dur > 16000)
        .sort((x, y) => x.ts - y.ts)
        .map(detail),
    },
  };
}
