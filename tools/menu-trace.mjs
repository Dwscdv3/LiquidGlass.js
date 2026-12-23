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
  // A cold press can block the display before open(), or a single
  // compile can straddle it. Retain the longest silence from input too.
  const input = down ?? start;
  // The last five rAF callbacks allow presentation to catch up. The
  // display can then be idle by design, so don't count that tail as jank.
  const [gapStart, gapEnd] = longestGap([
    input,
    ...(down == null ? displays : frameTimes(events, 'Display::FrameDisplayed', down, end)),
  ]);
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
