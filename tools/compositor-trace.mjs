// Chromium compositor timings use microseconds on the same clock as
// performance.mark. Do not substitute animation callbacks for display events.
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
  const { stream: handle } = await ready;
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
  return JSON.parse(json).traceEvents;
}

export function frameTimes(events, event, start, end) {
  return events
    .filter((e) => e.name === event && e.ts >= start && e.ts <= end && 'XIBb'.includes(e.ph))
    .map((e) => e.ts)
    .sort((a, b) => a - b);
}

// Retain silence at both boundaries: a shader compile can occupy most
// of a short window before the first two presentations even arrive.
// Only complete intervals belong in the distribution of frame times.
export function displayWindow(events, start, end, event = 'Display::FrameDisplayed') {
  const times = frameTimes(events, event, start, end).filter((t) => t < end);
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
