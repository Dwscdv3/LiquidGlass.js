// Chromium compositor timings use microseconds on the same clock as
// performance.mark. Do not substitute animation callbacks for display events.
export function startTrace(cdp, { raster = false } = {}) {
  return cdp.send('Tracing.start', {
    categories: 'viz,blink.user_timing' + (raster ? ',gpu,disabled-by-default-gpu.service' : ''),
    transferMode: 'ReturnAsStream',
  });
}
export async function finishTrace(cdp) {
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
  return JSON.parse(chunks.join('')).traceEvents;
}

export function frameTimes(events, event, start, end) {
  return events
    .filter((e) => e.name === event && e.ts >= start && e.ts <= end && 'XIBb'.includes(e.ph))
    .map((e) => e.ts)
    .sort((a, b) => a - b);
}
