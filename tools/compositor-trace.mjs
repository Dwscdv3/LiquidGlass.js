// Chromium compositor timings use microseconds on the same clock as
// performance.mark. Do not substitute animation callbacks for display events.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

export function startTrace(cdp, { raster = false, timeline = false, skia = false } = {}) {
  return cdp.send('Tracing.start', {
    categories:
      'viz,blink.user_timing' +
      (skia ? ',disabled-by-default-skia' : '') +
      (skia && raster ? ',disabled-by-default-skia.gpu' : '') +
      (raster ? ',gpu,gpu.dawn,disabled-by-default-gpu.service' : '') +
      (timeline ? ',cc,devtools.timeline,disabled-by-default-devtools.timeline' : ''),
    transferMode: 'ReturnAsStream',
  });
}
export async function finishTrace(cdp, file) {
  const ready = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
  await cdp.send('Tracing.end');
  const { stream: handle, dataLossOccurred } = await ready;
  const chunks = [];
  for (;;) {
    const { data, eof } = await cdp.send('IO.read', { handle });
    chunks.push(data);
    if (eof) break;
  }
  await cdp.send('IO.close', { handle });
  const json = chunks.join('');
  // Archive the original stream after tracing stops. Preserve metadata
  // for Perfetto and avoid serializing the parsed GPU events a second time.
  if (file) await writeFile(file, gzipSync(json, { level: 1 }));
  assert(!dataLossOccurred, 'Chromium dropped trace data');
  return JSON.parse(json).traceEvents;
}

const presentation = 'Display::FrameDisplayed';
function timestamps(events, event, start, end) {
  return events
    .filter((e) => e.name === event && e.ts >= start && e.ts <= end && 'XIBb'.includes(e.ph))
    .map((e) => e.ts)
    .sort((a, b) => a - b);
}

function distinctTimes(times, event) {
  // Multiple swaps can receive the same presentation timestamp. They
  // provide no evidence of an intervening visible frame. Keep draw calls,
  // user marks and even distinct microsecond-level timestamps intact.
  return event === presentation ? times.filter((t, i) => !i || t !== times[i - 1]) : times;
}

export function frameTimes(events, event, start, end) {
  return distinctTimes(timestamps(events, event, start, end), event);
}

export function median(rows, key) {
  const values = rows.map((p) => p[key]).sort((a, b) => a - b);
  if (!values.length || !values.every(Number.isFinite)) return null;
  const n = rows.length;
  return +((values[(n - 1) >> 1] + values[n >> 1]) / 2).toFixed(1);
}

// Retain silence at both boundaries: a shader compile can occupy most
// of a short window before the first two presentations even arrive.
// Only complete intervals belong in the distribution of frame times.
export function displayWindow(events, start, end, event = presentation) {
  const reports = timestamps(events, event, start, end).filter((t) => t < end);
  const times = distinctTimes(reports, event);
  const gaps = [];
  let gapStart = start,
    gapEnd = times[0] ?? end;
  for (let i = 0; i < times.length; i++) {
    const next = times[i + 1] ?? end;
    if (next - times[i] > gapEnd - gapStart) {
      gapStart = times[i];
      gapEnd = next;
    }
    if (i + 1 < times.length) gaps.push(next - times[i]);
  }
  gaps.sort((a, b) => a - b);
  return {
    frames: times.length,
    sameTime: reports.length - times.length,
    fps: (times.length * 1e6) / (end - start),
    p95ms: gaps.length ? gaps[Math.ceil(0.95 * gaps.length) - 1] / 1000 : null,
    maxMs: (gapEnd - gapStart) / 1000,
    gapStart,
    gapEnd,
  };
}

// Shader compiles often run on several workers in parallel. Intersect the
// union with the window once, never sum workers to explain a display gap.
export function coveredMs(sorted, start, end) {
  let total = 0,
    cursor = start;
  for (const e of sorted) {
    if (e.ts >= end) break;
    const finish = Math.min(end, e.ts + e.dur);
    total += Math.max(0, finish - Math.max(cursor, e.ts));
    cursor = Math.max(cursor, finish);
  }
  return +(total / 1000).toFixed(2);
}

const pipelines = new Map([
  ['CreatePipelineAsyncEvent::InitializeImpl', 'async'],
  ['DeviceBase::APICreateRenderPipeline', 'sync'],
]);
const moduleCompile = 'ShaderModuleD3D11::Compile';
const stages = new Map([
  ['RenderPipelineD3D11::CreateVertexShader', 'vertex'],
  ['RenderPipelineD3D11::CreatePixelShader', 'pixel'],
]);

// Dawn reuses async flow IDs. Use nesting on the actual compiler thread.
// Chromium's Graphite precompile path can also create pipelines synchronously.
// A render pipeline can compile two modules. The next D3D11 creation call
// identifies a module only inside that pipeline and before another module.
export function shaderCompiles(events, start, end) {
  const shader = events
    .filter(
      (e) =>
        e.name === 'CompileShaderFXC' &&
        e.ph === 'X' &&
        Number.isFinite(e.dur) &&
        e.ts + e.dur > start &&
        e.ts < end
    )
    .sort((a, b) => a.ts - b.ts);
  if (!shader.length) return [];
  const workers = new Map();
  for (const e of events) {
    if (e.ph !== 'X' || !Number.isFinite(e.dur)) continue;
    if (!pipelines.has(e.name) && e.name !== moduleCompile && !stages.has(e.name)) continue;
    const key = e.pid + '/' + e.tid;
    if (!workers.has(key)) workers.set(key, []);
    workers.get(key).push(e);
  }
  for (const list of workers.values()) list.sort((a, b) => a.ts - b.ts);
  return shader.map((fxc) => {
    const list = workers.get(fxc.pid + '/' + fxc.tid) ?? [];
    const contains = (parent, child) =>
      parent.ts <= child.ts && child.ts + child.dur <= parent.ts + parent.dur;
    const init = list.findLast((e) => pipelines.has(e.name) && contains(e, fxc));
    const module = list.findLast((e) => e.name === moduleCompile && contains(e, fxc));
    const next =
      init && module && contains(init, module)
        ? list.find((e) => e.ts >= module.ts + module.dur && contains(init, e))
        : null;
    return {
      ...fxc,
      creation: pipelines.get(init?.name) ?? null,
      label: init?.args?.label?.trim() ?? null,
      stage: stages.get(next?.name) ?? null,
    };
  });
}

// Report the largest overlap for each task name and thread, including
// work that began before input. Nested or concurrent tasks are never
// additive. An uninstrumented compiler is different from zero compiles.
export function inspectFrameGap(events, a, b, { origin, input }) {
  assert(Number.isFinite(input) && a < b, 'Missing time origin or empty gap');
  const ms = (t) => +(t / 1000).toFixed(2);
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
    origin,
    startMs: ms(a - input),
    endMs: ms(b - input),
    waitMs: ms(b - a),
    waitFXCms: dawn || peak ? coveredMs(shaders, a, b) : null,
    peakFXC: peak && { stage: peak.stage, label: peak.label, overlapMs: ms(overlapMs(peak)) },
    tasks,
  };
}

// A resolved warm-up means the poses have been submitted. FXC work can
// continue well past that point. Account for the tail inside the loader.
export function summarizeLoadingTrace(events, { timing = false } = {}) {
  const mark = (name) => events.find((e) => e.name === 'warm-' + name)?.ts;
  const start = mark('begin'),
    dispatch = mark('dispatch-end'),
    end = mark('finish');
  assert(start <= dispatch && dispatch <= end && start < end, 'Missing or inverted loading marks');
  const { frames, maxMs, gapStart, gapEnd } = displayWindow(events, start, end);
  const result = { frames, waitMs: +maxMs.toFixed(2) };
  const draws = displayWindow(events, start, end, 'Display::DrawAndSwap');
  if (draws.frames) {
    result.draws = draws.frames;
    result.drawWaitMs = +draws.maxMs.toFixed(2);
  }
  const aborted = mark('abort');
  if (aborted != null) {
    // The next display can still be a buffered frame of the loading UI.
    // This interval is a lower bound, not confirmation of visible content.
    const [next] = frameTimes(events, 'Display::FrameDisplayed', end, Infinity);
    result.abortToPresentMs = next == null ? null : +((next - aborted) / 1000).toFixed(2);
  }
  // An opaque modal may defer the actual application's first paint.
  // Isolate any compiles after removal was requested. This interval also
  // contains the harness's font, animation and input scheduling waits.
  const input =
    events.find((e) => e.name === 'cold-down' || e.name === 'sheet-down')?.ts ??
    events.find((e) => e.name === 'cold-open')?.ts;
  if (input != null) {
    assert(input >= end, 'Interaction began before the loader was dismissed');
    result.revealToInputMs = +((input - end) / 1000).toFixed(2);
    // Measure the entire wait per trial. The medians of loading, first
    // input and animation duration need not come from the same run.
    const rest = events.find((e) => e.name === 'cold-rest')?.ts;
    if (rest != null) {
      assert(rest >= input, 'Menu settled before the first input');
      result.prepThroughRestMs = +((rest - start) / 1000).toFixed(2);
    }
  }
  if (timing) return result;
  const all = shaderCompiles(events, start, input ?? end);
  const shaders = all.filter((e) => e.ts < end);
  if (input != null) result.revealFXCms = coveredMs(all, end, input);
  return {
    ...result,
    fxc: shaders.length,
    sync: shaders.filter((s) => s.creation === 'sync').length,
    async: shaders.filter((s) => s.creation === 'async').length,
    fxcMs: coveredMs(shaders, start, end),
    tailFXCms: coveredMs(shaders, dispatch, end),
    waitFXCms: coveredMs(shaders, gapStart, gapEnd),
  };
}
